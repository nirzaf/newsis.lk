"""Narrow command permissions. Operators have no direct write grants on ledgers or ERP documents."""

import base64
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import io
import math
import re
from uuid import UUID

import frappe
from frappe import _
from PIL import Image

from .customer_scope import require_field_customer
from .install import ACCOUNTS, MANAGER, REP, STOCK


def require(condition, message="Invalid field sales request"):
    if not condition:
        raise frappe.ValidationError(_(message))


class FieldConflict(frappe.ValidationError):
    """Retry the same event only after a supervisor reviews the stale snapshot."""

    http_status_code = 409


def consistent(condition, message):
    if not condition:
        raise FieldConflict(_(message))


def authorized(*roles, restricted=False):
    user = frappe.session.user
    if not user or user == "Guest" or not frappe.db.get_value("User", user, "enabled"):
        raise frappe.PermissionError(_("Field sales access denied"))
    assigned = set(frappe.get_roles(user))
    if frappe.conf.field_sales_pilot:
        allowed = assigned.intersection((*roles, "System Manager"))
    elif user == "Administrator":
        allowed = {MANAGER, ACCOUNTS, STOCK}.intersection(roles)
    elif assigned.intersection({MANAGER, "Sales Manager"}):
        allowed = MANAGER in roles and not restricted and REP not in assigned
    elif assigned.intersection({ACCOUNTS, STOCK}):
        # Live finance and warehouse desks are separate, dedicated officer identities.
        office = assigned.intersection({ACCOUNTS, STOCK})
        allowed = (
            len(office) == 1
            and REP not in assigned
            and bool(office.intersection(roles))
        )
    else:
        # Live sales identities must never inherit approval or finance privileges.
        allowed = (
            REP in roles
            and REP in assigned
            and assigned.isdisjoint({MANAGER, STOCK, ACCOUNTS, "System Manager"})
        )
    if not allowed:
        raise frappe.PermissionError(_("Field sales access denied"))
    return user


def text(value, limit=140, optional=False):
    if optional and not value:
        return ""
    require(
        isinstance(value, str)
        and 0 < len(value.strip()) <= limit
        and "\x00" not in value
    )
    return value.strip()


def integer(value, minimum=0, maximum=99999999999):
    require(type(value) is int and minimum <= value <= maximum)
    return value


def identity(value):
    raw = text(value, 36)
    try:
        require(str(UUID(raw)) == raw)
    except ValueError:
        raise frappe.ValidationError(_("Invalid transaction ID")) from None
    return raw


def timestamp(value):
    raw = text(value, 40)
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        raise frappe.ValidationError(_("Invalid transaction date")) from None
    require(
        parsed.tzinfo
        and parsed.timestamp() <= datetime.now(timezone.utc).timestamp() + 300
    )
    return parsed


def cents(value):
    return int(
        (Decimal(str(value or 0)) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    )


def money(value):
    return integer(value) / 100


def gps(payload):
    lat, lng, accuracy = [
        payload.get(key) for key in ("latitude", "longitude", "accuracy")
    ]
    require(
        all(type(n) in (int, float) and math.isfinite(n) for n in (lat, lng, accuracy))
    )
    require(abs(lat) <= 90 and abs(lng) <= 180 and 0 <= accuracy <= 10000)
    return lat, lng


def photo(data, record, label):
    prefix = "data:image/jpeg;base64,"
    require(
        isinstance(data, str) and data.startswith(prefix) and len(data) < 2800000,
        "A JPEG photograph is required",
    )
    try:
        raw = base64.b64decode(data[len(prefix) :], validate=True)
        with Image.open(io.BytesIO(raw), formats=["JPEG"]) as img:
            require(0 < img.width * img.height <= 16000000)
            clean = io.BytesIO()
            img.convert("RGB").save(clean, format="JPEG", quality=85)
    except (ValueError, OSError, Image.DecompressionBombError):
        raise frappe.ValidationError(_("Invalid JPEG image")) from None
    return insert(
        "File",
        file_name=f"{label}-{record.name}.jpg",
        is_private=1,
        attached_to_doctype=record.doctype,
        attached_to_name=record.name,
        content=clean.getvalue(),
    )


def insert(dt, **fields):
    # Only internal, server-constructed documents reach this helper. Do not expose it as RPC.
    doc = frappe.get_doc(doctype=dt, **fields)
    if dt in ("Customer", "Sales Order", "Sales Invoice", "Payment Entry", "Delivery Note"):
        doc.flags.newsis_field_sale = True
    doc.insert(ignore_permissions=True)
    return doc


def submit(dt, **fields):
    require(
        dt in ("Sales Invoice", "Payment Entry", "Stock Entry", "Stock Reconciliation")
    )
    doc = insert(dt, **fields)
    # The warehouse service has already checked the load or approved transfer.
    # Identify only this in-memory voucher, never a caller-provided document flag.
    if dt == "Stock Entry" and fields.get("stock_entry_type") == "Material Transfer":
        previous = frappe.flags.get("newsis_vehicle_transfer")
        frappe.flags.newsis_vehicle_transfer = doc
        try:
            doc.submit()
        finally:
            frappe.flags.newsis_vehicle_transfer = previous
    else:
        doc.submit()
    return doc


def device_id(value):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{8,100}", value))
    return value


def configuration():
    settings = frappe.get_single("Field Sales Settings")
    require(
        settings.enabled and settings.company and settings.price_list,
        "Field sales setup is incomplete",
    )
    require(
        frappe.db.get_value("Company", settings.company, "default_currency") == "LKR"
    )
    return settings


def check_vehicle(settings, warehouse):
    require(
        warehouse
        and warehouse in (settings.vehicle_one, settings.vehicle_two)
        and warehouse
        not in (settings.finished, settings.damaged, "FINISHED GOODS STORES - NCH")
        and frappe.db.exists(
            "Warehouse",
            dict(name=warehouse, disabled=0, is_group=0, company=settings.company),
        ),
        "Vehicle is not eligible for sales",
    )


def assigned_routes(doc):
    import json

    extra = json.loads(doc.get("additional_routes") or "[]")
    require(isinstance(extra, list) and all(isinstance(r, str) for r in extra))
    return [doc.route, *extra]


def scope(device, lock=False, selected=None, *, preview=False):
    user = authorized(REP)
    device = device_id(device)
    if not frappe.db.exists("Registered Mobile Device", device):
        raise frappe.PermissionError(_("Unknown device"))
    mobile = frappe.get_doc("Registered Mobile Device", device, for_update=lock)
    if mobile.name != device or mobile.agent != user or mobile.state != "Active":
        raise frappe.PermissionError(_("Device must be approved"))
    settings = configuration()
    route = frappe.get_doc("Route Assignment", user, for_update=lock)
    vehicle = frappe.get_doc("Vehicle Assignment", user, for_update=lock)
    require(
        route.enabled
        and vehicle.enabled
        and frappe.db.get_value("Field Sales Route", route.route, "enabled"),
        "Route unavailable",
    )
    require(
        frappe.db.exists(
            "Employee",
            dict(
                name=route.employee,
                user_id=user,
                status="Active",
                company=settings.company,
            ),
        )
        and frappe.db.exists(
            "Sales Person",
            dict(
                name=route.sales_person, employee=route.employee, enabled=1, is_group=0
            ),
        ),
        "Incorrect employee or salesperson mapping",
    )
    routes = frappe.get_all(
        "Field Sales Route",
        filters={"enabled": 1, "name": ["in", assigned_routes(route)]},
        pluck="name",
        order_by="name asc",
    )
    day = frappe.db.get_value(
        "Field Sales Session",
        {"active_agent": user},
        ["route", "pending_route", "device", "warehouse", "state"],
        as_dict=True,
        for_update=lock,
    )
    # A download may offer the approved destination. Uploads continue under
    # the original route until the device acknowledges it with a new event.
    offered = (
        day.pending_route
        if preview
        and day
        and day.device == device
        and day.warehouse == vehicle.warehouse
        and day.state == "Open"
        and day.route in routes
        and day.pending_route in routes
        else None
    )
    chosen = selected or offered or (day.route if day else route.route)
    require(chosen in routes, "Route not assigned. Refresh your routes.")
    require(
        not day or chosen in (day.route, offered),
        "Close the current shift before changing route.",
    )
    check_vehicle(settings, vehicle.warehouse)
    return frappe._dict(
        user=user,
        settings=settings,
        route=chosen,
        routes=routes,
        salesperson=route.sales_person,
        warehouse=vehicle.warehouse,
        device=device,
    )


def customer_id(ctx, value):
    key = text(value)
    mapped = frappe.db.get_value(
        "Mobile Sync Transaction",
        dict(name=key, agent=ctx.user, kind="customer", state="Synced"),
        "reference",
    )
    customer = mapped or key
    if not frappe.db.exists(
        "Field Route Stop", dict(customer=customer, route=ctx.route)
    ) or not frappe.db.exists("Customer", dict(name=customer, disabled=0)):
        raise frappe.PermissionError(_("Customer is not assigned to your route"))
    require_field_customer(customer)
    return customer


def invoice(ctx, value, customer=None):
    key = text(value)
    mapped = frappe.db.get_value(
        "Mobile Sync Transaction",
        dict(name=key, agent=ctx.user, kind="sale", state="Synced"),
        "reference",
    )
    doc = frappe.get_doc("Sales Invoice", mapped or key, for_update=True)
    require(
        doc.docstatus == 1
        and doc.company == ctx.settings.company
        and not doc.is_return
        and doc.currency == "LKR"
    )
    if customer is not None:
        require(doc.customer == customer, "Incorrect invoice customer")
    customer_id(ctx, doc.customer)
    return doc
