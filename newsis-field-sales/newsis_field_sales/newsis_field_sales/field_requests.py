"""Outlet identity and approval-only commands for a validated, active route."""

import hmac
import json
import re

import frappe
from frappe.utils.password import get_encryption_key

from . import locations
from .access import (
    assigned_routes,
    authorized,
    consistent,
    customer_id,
    insert,
    require,
    text,
)
from .customer_scope import field_only, require_field_customer
from .install import MANAGER

IDENTITY = "Field Outlet Identity"


def identity_fields(p: dict, enabled: bool) -> dict:
    """No identifier or reusable unkeyed digest enters approval or sync details."""
    values = {}
    for key, field in (("nic", "nic"), ("brNumber", "br")):
        if key not in p:
            continue
        require(enabled, "Identification collection is disabled")
        value = text(p[key], 40).upper()
        if field == "nic":
            require(
                re.fullmatch(r"[0-9]{9}[VX]|[0-9]{12}", value), "Check the NIC format"
            )
            offset = 4 if len(value) == 12 else 2
            day = int(value[offset : offset + 3])
            require(1 <= day <= 366 or 501 <= day <= 866, "Check the NIC date")
        else:
            require(
                re.fullmatch(r"(?=.*[0-9])[A-Z0-9][A-Z0-9 /-]{2,38}[A-Z0-9]", value),
                "Check the business registration format",
            )
        values[field] = value
        canonical = re.sub(r"[- /]", "", value)
        values[field + "_tag"] = hmac.digest(
            get_encryption_key().encode(),
            f"field-outlet:{field}:{canonical}".encode(),
            "sha256",
        ).hex()
    return values


def matched_identity(values: dict) -> bool:
    # Call under the registration company lock. A locking read sees concurrent inserts.
    identity = frappe.qb.DocType(IDENTITY)
    keys = [identity[field] == values[field] for field in ("nic_tag", "br_tag") if field in values]
    return bool(
        keys and frappe.qb.from_(identity)
        .select(identity.name)
        .where(frappe.qb.terms.Criterion.any(keys) & field_only(identity.customer))
        .limit(1)
        .for_update()
        .run()
    )


@frappe.whitelist(methods=["GET"])
def outlet_identity(customer: str):
    """Managers see only suffixes, never matching keys or unmasked identifiers."""
    authorized(MANAGER)
    customer = text(customer)
    require_field_customer(customer)
    return masked_identity(customer)


def masked_identity(customer):
    name = frappe.db.get_value(IDENTITY, {"customer": customer})
    if not name:
        return {}
    doc = frappe.get_doc(IDENTITY, name)
    return {
        field: "••••" + doc.get_password(field)[-3:]
        for field in ("nic", "br")
        if doc.get(field + "_tag")
    }


def _changes(values: dict):
    from .operations import _phone

    require(isinstance(values, dict) and bool(values))
    require(
        values.keys() <= {"name", "contactName", "phone", "address", "mobile", "email", "district", "town"}
    )
    cleaned = {key: text(value) for key, value in values.items()}
    if cleaned.keys() & {"town", "district"}:
        from .policy import choices

        require("address" in cleaned, "Include the street address")
        locations.validate(cleaned.get("district"), cleaned.get("town"), choices("towns"))
    for key in ("phone", "mobile"):
        if key in cleaned:
            cleaned[key] = _phone(cleaned[key], mobile=key == "mobile")
    if "email" in cleaned:
        email = cleaned["email"]
        require(
            "," not in email and frappe.utils.validate_email_address(email) == email,
            "Check the outlet email",
        )
    return cleaned


def revision(shop):
    """Reject stale approval when the linked master or contact changed."""
    return {
        "customer": str(shop.modified),
        "address": str(
            frappe.db.get_value("Address", shop.customer_primary_address, "modified")
        )
        if shop.customer_primary_address
        else "",
        "contact": str(
            frappe.db.get_value("Contact", shop.customer_primary_contact, "modified")
        )
        if shop.customer_primary_contact
        else "",
    }


def submit(ctx, p: dict, record) -> str:
    from .approvals import request

    require(p.keys() <= {"id", "request", "target", "reason", "changes"})
    target = text(p.get("target"))
    reason = text(p.get("reason"), 500)
    kind = text(p["request"])
    data = dict(route=ctx.route, session=record.session_id)
    require("changes" not in p or kind == "customer_change")
    if kind == "customer_change":
        target = customer_id(ctx, target)
        shop = frappe.get_doc("Customer", target)
        updates = _changes(p.get("changes"))
        data.update(changes=updates, revision=revision(shop))
        summary = ", ".join(
            f"{k} → {v if k in ('name', 'address', 'district', 'town') else '•••' + v[-3:]}"
            for k, v in updates.items()
        )
        reason = f"{summary[:450]} · {reason}"
    elif kind == "route_change":
        require(
            target in ctx.routes and target != ctx.route,
            "Choose another assigned route",
        )
        reason = f"From {ctx.route} · {reason}"
    else:
        require(kind in ("shared_customer", "out_of_route"))
        require_field_customer(target)
        # An exact reference is needed. Do not provide a cross-route customer search.
        require(
            not frappe.db.exists(
                "Field Route Stop", dict(customer=target, route=ctx.route)
            ),
            "This customer is already assigned",
        )
        reason = f"Route {ctx.route} · {reason}"
    record.details = frappe.as_json(dict(request=kind))
    return request(kind, target, reason, data, key=record.name)


def _contact(shop, updates):
    """Never change a shared ERP contact belonging to another party."""
    if not updates.keys() & {"phone", "contactName", "mobile", "email"}:
        return
    if shop.customer_primary_contact:
        person = _linked("Contact", shop.customer_primary_contact, shop.name)
    else:
        person = frappe.new_doc("Contact")
        person.append("links", dict(link_doctype="Customer", link_name=shop.name))
    if "contactName" in updates:
        person.first_name = updates["contactName"]
        person.middle_name = person.last_name = ""
    elif not person.first_name:
        person.first_name = shop.customer_name
    for key, table, field, flag in (
        ("phone", "phone_nos", "phone", "is_primary_phone"),
        ("mobile", "phone_nos", "phone", "is_primary_mobile_no"),
        ("email", "email_ids", "email_id", "is_primary"),
    ):
        if key not in updates:
            continue
        value = updates[key]
        selected = None
        for line in person.get(table):
            line.set(flag, 0)
            if line.get(field) == value:
                selected = line
        if not selected:
            selected = person.append(table, {field: value})
        selected.set(flag, 1)
    person.save(ignore_permissions=True)
    shop.customer_primary_contact = person.name


def _linked(dt, name, customer):
    doc = frappe.get_doc(dt, name, for_update=True)
    require(
        doc.links
        and all(
            row.link_doctype == "Customer" and row.link_name == customer
            for row in doc.links
        ),
        "Review this shared ERP record in the office before changing it",
    )
    return doc


def _apply_customer_fields(shop, **fields):
    """Validate the locked master without rewriting unrelated primary contacts.

    ERPNext Customer.on_update also saves the linked Contact and Address under
    the reviewer's account. A manager has no general write grant on those
    documents. Keep the approved update confined to the fields below.
    """
    require(fields.keys() <= {"disabled", "customer_name", "customer_primary_contact", "customer_primary_address"})
    if all(shop.get(key) == value for key, value in fields.items()):
        return
    shop.load_doc_before_save()
    shop.update(fields)
    shop.run_method("validate")
    shop.validate_name_with_customer_group()
    shop.db_set(fields)


def _apply_changes(shop, data):
    consistent(
        revision(shop) == data["revision"], "Outlet changed. Request a fresh review."
    )
    updates = _changes(data["changes"])
    _contact(shop, updates)
    primary_address = shop.customer_primary_address
    if "address" in updates and primary_address:
        address = _linked("Address", shop.customer_primary_address, shop.name)
        address.address_line1 = updates["address"]
        if "district" in updates:
            require(address.country == "Sri Lanka", "Review the country in ERPNext")
            if address.city != updates["town"] or address.county != updates["district"]:
                address.pincode = ""
            address.city = updates["town"]
            address.county = updates["district"]
            address.state = locations.directory()[address.county]["province"]
        address.save(ignore_permissions=True)
    elif "district" in updates:
        address = insert(
            "Address",
            address_title=shop.customer_name,
            address_type="Billing",
            address_line1=updates["address"],
            city=updates["town"],
            county=updates["district"],
            state=locations.directory()[updates["district"]]["province"],
            country="Sri Lanka",
            is_primary_address=1,
            links=[dict(link_doctype="Customer", link_name=shop.name)],
        )
        primary_address = address.name
    primary = shop.customer_primary_contact
    # Contact and Address controllers may have refreshed the customer.
    shop.reload()
    _apply_customer_fields(
        shop,
        customer_primary_contact=primary,
        customer_primary_address=primary_address,
        customer_name=updates.get("name", shop.customer_name),
    )
    for name in frappe.get_all(
        "Field Route Stop", filters=dict(customer=shop.name), pluck="name"
    ):
        stop = frappe.get_doc("Field Route Stop", name, for_update=True)
        for key, field in (
            ("phone", "phone"),
            ("name", "shop_name"),
            ("address", "address"),
        ):
            if key in updates:
                stop.set(field, updates[key])
        if "district" in updates:
            stop.address = ", ".join(v for v in (address.address_line1, address.address_line2, address.city) if v)
        stop.save(ignore_permissions=True)


def decide(row, approved: bool, reason: str) -> str:
    """Only the central permission-checked, locked decision handler calls this function."""
    from .access import configuration

    if not approved:
        return ""
    data = json.loads(row.data)
    route = data["route"]
    frappe.get_doc("Company", configuration().company, for_update=True)
    assignment = frappe.get_doc("Route Assignment", row.requester, for_update=True)
    require(
        assignment.enabled
        and route in assigned_routes(assignment)
        and frappe.db.get_value("Field Sales Route", route, "enabled"),
        "Refresh the route assignment",
    )
    if row.kind in ("route_change", "out_of_route"):
        day = frappe.get_doc("Field Sales Session", data["session"], for_update=True)
        require(
            day.state == "Open" and day.agent == row.requester and day.route == route,
            "This tour is no longer active",
        )
        if row.kind == "route_change":
            require(
                row.subject != route
                and row.subject in assigned_routes(assignment)
                and frappe.db.get_value("Field Sales Route", row.subject, "enabled")
            )
            require(
                not day.pending_route,
                "The previous route change is awaiting device sync.",
            )
            day.pending_route = row.subject
            day.save(ignore_permissions=True)
            return row.subject
    shop = frappe.get_doc("Customer", row.subject, for_update=True)
    assigned = frappe.db.exists(
        "Field Route Stop", dict(route=route, customer=shop.name)
    )
    if row.kind == "duplicate_customer":
        require(assigned == data["stop"] and shop.disabled)
        consistent(
            revision(shop) == data["revision"],
            "Outlet changed. Request a fresh review.",
        )
        _apply_customer_fields(shop, disabled=0)
    else:
        require(not shop.disabled, "This outlet is unavailable")
        if row.kind == "customer_change":
            require(assigned)
            _apply_changes(shop, data)
        elif row.kind == "shared_customer":
            require(not assigned, "This outlet is already assigned")
            source = frappe.db.get_value(
                "Field Route Stop",
                dict(customer=shop.name),
                ["shop_name", "address", "phone", "lat", "lng"],
                as_dict=True,
            )
            insert(
                "Field Route Stop",
                route=route,
                customer=shop.name,
                **(source or dict(shop_name=shop.customer_name)),
            )
        else:
            require(row.kind == "out_of_route" and not assigned)
    return shop.name
