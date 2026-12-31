"""Authenticated Frappe RPC. GET for reads, one implicit database transaction per POST."""

import base64
import hashlib
import json

import frappe
from .. import item_codes
from frappe.sessions import get_csrf_token

from ..access import (
    authorized,
    configuration,
    device_id,
    identity,
    insert,
    require,
    scope,
    timestamp,
    text,
    cents,
    consistent,
)
from ..customer_scope import field_only, route_stops
from ..install import REP, MANAGER, ACCOUNTS, STOCK
from .. import bottles, catalog, operations, finance, notifications, policy, reporting, tour

from ..stock import vehicle_load
from ..stock import request_transfer as request_transfer
from ..settings import (
    business_settings as business_settings,
    save_business_settings as save_business_settings,
)
from ..approvals import (
    approval_evidence as approval_evidence,
    approval_inbox as approval_inbox,
    decide_request as decide_request,
)
from ..payments import (
    collection_desk as collection_desk,
    allocate_advance as allocate_advance,
    collection_proof as collection_proof,
)
from ..recovery import (
    backup_pending as backup_pending,
    restore_pending as restore_pending,
)
from ..reporting import (
    management_reports as management_reports,
    export_reports as export_reports,
)
from ..sales_approval import sales_exposure as sales_exposure
from ..field_requests import outlet_identity as outlet_identity

HANDLERS = {
    "load": vehicle_load,
    "transfer": operations.vehicle_transfer,
    "checkin": operations.checkin,
    "checkout": operations.checkout,
    "visit": operations.visit,
    "customer": operations.customer,
    "sale": finance.sale,
    "order": finance.order,
    "return": finance.credit_note,
    "payment": finance.payment,
    "bottle_transfer": bottles.dispatch,
}


@frappe.whitelist(methods=["GET"])
def session():
    user = authorized(REP, MANAGER, ACCOUNTS, STOCK)
    roles = frappe.get_roles(user)
    if not frappe.conf.field_sales_pilot:
        if user == "Administrator":
            roles = [MANAGER, ACCOUNTS, STOCK]
        else:
            office = set(roles).intersection({MANAGER, ACCOUNTS, STOCK})
            if office.intersection({MANAGER}) or "Sales Manager" in roles:
                office = {MANAGER}
            roles = sorted(office) or [REP]
    return dict(user=user, roles=roles, csrfToken=get_csrf_token())


@frappe.whitelist(methods=["POST"])
def register(deviceId: str):
    from ..recovery import registered

    user = authorized(REP)
    key = device_id(deviceId)
    if frappe.db.get_value("Registered Mobile Device", key, for_update=True):
        doc = frappe.get_doc("Registered Mobile Device", key, for_update=True)
        if doc.name != key or doc.agent != user:
            raise frappe.PermissionError
    else:
        doc = insert(
            "Registered Mobile Device", agent=user, device_id=key, state="Pending"
        )
    settings = configuration() if doc.state == "Active" else None
    result = {
        "status": doc.state,
        "readOnly": not settings or not _can_post(settings),
        **registered(doc, settings),
    }
    if not result["readOnly"]:
        rules = policy.config()
        result["invoiceChanges"] = True
        result["bankDirectory"] = dict(bankRevision=rules["version"], **policy.bank_options(rules))
    return result


@frappe.whitelist(methods=["POST"])
def device_status(deviceId: str, status: str, reapproveRevision: str = ""):
    from ..recovery import approve_device

    manager = authorized(MANAGER)
    doc = frappe.get_doc(
        "Registered Mobile Device", device_id(deviceId), for_update=True
    )
    require(doc.name == deviceId and status in ("Active", "Revoked") and manager != doc.agent)
    if doc.state != status:
        if status == "Active":
            frappe.get_doc("Route Assignment", doc.agent, for_update=True)
            require(
                (
                    (doc.state == "Pending" and not reapproveRevision)
                    or (
                        doc.state == "Revoked"
                        and reapproveRevision == str(doc.modified)
                    )
                )
                and not frappe.db.get_value(
                    "Registered Mobile Device",
                    dict(agent=doc.agent, state="Active"),
                    for_update=True,
                ),
                "Review existing device",
            )
            approve_device(doc)
        else:
            doc.state = status
            doc.save(ignore_permissions=True)
    return {"status": status}


def _can_post(settings):
    from ..setup_sales import FIELDS

    return bool(
        frappe.conf.field_sales_pilot
        or (
            frappe.conf.field_sales_posting == 1
            and all(settings.get(k) for k in FIELDS)
        )
    )


def _posting_ready(settings):
    if not _can_post(settings):
        raise frappe.PermissionError(
            "Live field setup or posting approval is incomplete"
        )


@frappe.whitelist(methods=["GET"])
def bootstrap(
    deviceId: str,
    pricingVersion: str = "1",
    revisions: str = "",
    route: str = "",
    browse: str = "0",
    invoiceChanges: str = "0",
):
    require(pricingVersion in ("1", "2"))
    ctx = scope(deviceId, selected=route, preview=pricingVersion == "2")
    if browse != "1" or pricingVersion != "2" or invoiceChanges == "1":
        _posting_ready(ctx.settings)
    if invoiceChanges == "1":
        return catalog.invoice_cancellations(ctx)
    read_only = not _can_post(ctx.settings)
    result = catalog.download(ctx, pricingVersion == "2", read_only=read_only)
    result["readOnly"] = read_only
    result["routes"] = ctx.routes
    if pricingVersion == "2" and not read_only:
        result["customers"] = tour.ordered_customers(ctx, result["customers"])
        from .. import payments, returns

        payments.enrich(ctx, result)
        result["policy"] = policy.options(ctx)
        depot = catalog.load_depot(ctx, result["products"])
        if depot:
            result["policy"]["depot"] = depot
        result["policy"].update(
            returns.snapshot(ctx, [c["id"] for c in result["customers"]])
        )
        result["policy"].update(bottles.snapshot(ctx))
        movements = returns.vehicle_movements(ctx)
        if movements is not None:
            result["policy"]["returnStock"] = movements
        result["report"] = reporting.download(ctx, result)
    item_codes.bootstrap(ctx, result)
    if revisions:
        require(pricingVersion == "2" and len(revisions) <= 194)
        previous = revisions.split(".")
        require(len(previous) == 3 or revisions == "full")
        versions = []
        for index, key in enumerate(("products", "customers", "invoices")):
            content = frappe.as_json([ctx.user, ctx.route, ctx.warehouse, result[key]])
            version = hashlib.sha256(content.encode()).hexdigest()
            versions.append(version)
            if len(previous) == 3 and version == previous[index]:
                del result[key]
        result["revisions"] = ".".join(versions)
    return result


@frappe.whitelist(methods=["POST"])
def push(event: dict):
    require(isinstance(event, dict) and isinstance(event.get("payload"), dict))
    ctx = scope(event.get("deviceId"), lock=True)
    _posting_ready(ctx.settings)
    key = identity(event.get("id"))
    session_id = identity(event.get("sessionId"))
    kind = event.get("type")
    require(isinstance(kind, str) and kind in HANDLERS)
    timestamp(event.get("createdAt"))
    try:
        from .. import recovery

        result = recovery.deliver(
            ctx, event, lambda: _apply_event(ctx, event, key, session_id, kind)
        )
        # Bind both new and replayed HTTP receipts to the exact outbox event.
        # Keep the return shape of direct Python callers and conflicts intact.
        if getattr(frappe.local, "request", None) and result.get("reference"):
            return {**result, "eventId": key}
        return result
    except frappe.ValidationError:
        # Keep only a short-lived incident pointer outside the rolled-back ledger.
        frappe.cache.set_value(
            f"field-sales:blocked:{ctx.device}",
            dict(
                event=key,
                user=ctx.user,
                type=kind,
                observed=catalog.iso(frappe.utils.now_datetime()),
            ),
            expires_in_sec=7 * 86400,
        )
        raise


def _apply_event(ctx, event, key, session_id, kind):
    from ..recovery import event_digest

    digest = event_digest(event)
    # Replay legacy receipts before enforcing new evidence requirements. An unsent
    # legacy transaction stays in the queue for review, never invent a GPS fix.
    # Keep the original check-in count as opening evidence. The check-in
    # handler resolves it against live stock inside the warehouse lock.
    payload = event["payload"] if kind == "checkin" else item_codes.normalize(event["payload"])
    if kind in ("checkin", "checkout"):
        consistent(payload.get("photo"), "Attendance requires a selfie")
    point = None
    if kind in ("sale", "return", "payment", "order", "transfer", "load", "bottle_transfer"):
        from ..access import gps

        point = event.get("location")
        consistent(
            isinstance(point, dict),
            "Missing transaction GPS. Preserve the original and contact your supervisor.",
        )
        lat, lng = gps(point)
    if kind == "checkin":
        chosen = payload.get("route")
        if chosen is not None or len(ctx.routes) > 1:
            require(
                chosen in ctx.routes,
                "Choose one of your assigned routes before check-in.",
            )
            ctx.route = chosen
        require(
            not frappe.db.exists("Field Sales Session", {"active_agent": ctx.user}),
            "Close the open shift first.",
        )
    source_route = event.get("route", ctx.route)
    require(
        source_route == ctx.route or (kind != "checkin" and source_route in ctx.routes),
        "Route is not assigned to this shift.",
    )
    details = {
        k: v
        for k, v in payload.items()
        if k
        in (
            "latitude",
            "longitude",
            "accuracy",
            "lines",
            "cash",
            "total",
            "stock",
            "allocations",
            "method",
            "sku",
            "qty",
            "damaged",
            "special",
            "delivery",
        )
    }
    if kind == "load":
        details.update(source=payload.get("source"), destination=payload.get("destination"))
    record = insert(
        "Mobile Sync Transaction",
        event_id=key,
        session_id=session_id,
        agent=ctx.user,
        device=ctx.device,
        warehouse=ctx.warehouse,
        source_route=source_route,
        occurred=event["createdAt"],
        digest=digest,
        kind=kind,
        state="Syncing",
        details=frappe.as_json(details),
    )
    if source_route != ctx.route:
        day = operations.active_session(ctx, record)
        tour.activate_route(ctx, day, source_route)
    elif kind not in ("checkin", "checkout"):
        operations.active_session(ctx, record)
    stop_id = event.get("stopId")
    if kind == "visit" and stop_id:
        record.reference = operations.visit(ctx, payload, record, stop_id)
    else:
        record.reference = HANDLERS[kind](ctx, payload, record)
    if stop_id and (kind in ("sale", "payment") or (kind == "order" and "review" not in payload)):
        operations.automatic_visit(ctx, record, payload, stop_id, point)
    if point is not None:
        details = json.loads(record.details or "{}")
        details.update(latitude=lat, longitude=lng, accuracy=point["accuracy"])
        record.details = frappe.as_json(details)
    require(isinstance(record.reference, str) and record.reference.strip(), "Missing ERPNext receipt")
    record.state = "Synced"
    record.save(ignore_permissions=True)
    if kind == "sale":
        notifications.queue(key, record.customer, "invoice")
    elif kind == "payment" and payload["method"] == "Cash":
        notifications.queue(key, record.customer, "payment")
    return {"reference": record.reference}


@frappe.whitelist(methods=["POST"])
def verify_collection(
    id: str, status: str, reference: str = "", prior: str = "", reason: str = ""
):
    from ..payments import verify

    officer = (
        authorized(MANAGER, ACCOUNTS)
        if status == "Request review"
        else authorized(ACCOUNTS)
    )
    settings = configuration()
    _posting_ready(settings)
    return verify(
        settings,
        officer,
        identity(id),
        status,
        reference=reference,
        prior=prior,
        reason=reason,
    )


@frappe.whitelist(methods=["POST"])
def attendance(sessionId: str):
    """Return only private shift evidence, never a public file path."""
    authorized(MANAGER)
    configuration()
    day = frappe.get_doc("Field Sales Session", identity(sessionId))
    files = frappe.get_all(
        "File",
        filters={
            "attached_to_doctype": day.doctype,
            "attached_to_name": day.name,
            "is_private": 1,
        },
        fields=["name", "file_name"],
    )
    locations = {}
    for event in frappe.get_all(
        "Mobile Sync Transaction",
        filters=dict(
            session_id=day.name,
            agent=day.agent,
            state="Synced",
            kind=["in", ["checkin", "checkout"]],
        ),
        fields=["kind", "details"],
    ):
        data = json.loads(event.details or "{}")
        if "latitude" in data and "longitude" in data:
            locations[event.kind] = [data["latitude"], data["longitude"]]
    result = {}
    for kind in ("checkin", "checkout"):
        entry = {"location": locations.get(kind), "photo": None}
        for file in files:
            if file.file_name == f"{kind}-{day.name}.jpg":
                content = frappe.get_doc("File", file.name).get_content()
                entry["photo"] = (
                    "data:image/jpeg;base64," + base64.b64encode(content).decode()
                )
                break
        result[kind] = entry
    return result


def _dashboard_rows(doctype, fields):
    table = frappe.qb.DocType(doctype)
    return frappe.qb.from_(table).select(*fields).where(field_only(table.customer)).run(as_dict=True)


def _order_flag(raw):
    if not raw:
        return {}
    try:
        details = json.loads(raw)
    except ValueError:
        return {}  # Unreadable history has no verified transaction type.
    if isinstance(details, dict) and "review" not in details and type(details.get("special")) is bool:
        return {"special": details["special"]}
    return {}


@frappe.whitelist(methods=["GET"])
def dashboard():
    authorized(MANAGER, ACCOUNTS, STOCK)
    roles = set(session()["roles"])
    manager = bool(roles.intersection({MANAGER, "System Manager", "Sales Manager"}))
    finance_access = manager or ACCOUNTS in roles
    warehouse_access = manager or STOCK in roles
    settings = configuration()
    vehicles = [w for w in [settings.vehicle_one, settings.vehicle_two] if w]
    result = dict(
        asOf=catalog.iso(frappe.utils.now_datetime()),
        postingEnabled=_can_post(settings),
        expenseAvailable=bool(finance_access and all(frappe.db.exists('DocType', name) for name in ('Field Expense Settings', 'Field Expense Category', 'Field Expense', 'Field Expense Revision'))),
        transactions=[],
        devices=[],
        incidents=[],
        sessions=[],
        visits=[],
        settlements=[],
        collections=[],
        stock=[],
        routes=[],
        receivables=[],
    )
    stops = route_stops() if finance_access else []
    if manager:
        for d in frappe.get_all(
            "Registered Mobile Device", fields=["name", "agent", "state", "modified"]
        ):
            blocked = frappe.cache.get_value(f"field-sales:blocked:{d.name}")
            if (
                blocked
                and blocked["user"] == d.agent
                and not frappe.db.exists(
                    "Mobile Sync Transaction",
                    dict(
                        name=blocked["event"],
                        device=d.name,
                        agent=d.agent,
                        state="Synced",
                    ),
                )
            ):
                result["incidents"].append(blocked)
            result["devices"].append(
                dict(
                    deviceId=d.name,
                    user=d.agent,
                    status=d.state,
                    revision=str(d.modified),
                )
            )
        for d in frappe.get_all(
            "Field Sales Session",
            fields=[
                "name",
                "agent",
                "route",
                "warehouse",
                "started_at",
                "ended_at",
                "hr_sync",
                "attendance_reference",
                "state",
            ],
        ):
            result["sessions"].append(
                dict(
                    id=d.name,
                    user=d.agent,
                    route=d.route,
                    warehouse=d.warehouse,
                    startedAt=d.started_at,
                    endedAt=d.ended_at,
                    hrSync=d.hr_sync or "",
                    attendanceReference=d.attendance_reference or "",
                    status=d.state,
                )
            )
        for d in _dashboard_rows(
            "Customer Visit",
            fields=[
                "agent",
                "customer",
                "outcome",
                "arrival",
                "lat",
                "lng",
                "distance",
                "exception",
            ],
        ):
            result["visits"].append(
                dict(
                    user=d.agent,
                    customerId=d.customer,
                    outcome=d.outcome,
                    arrival=d.arrival,
                    latitude=d.lat,
                    longitude=d.lng,
                    distance=d.distance,
                    exception=bool(d.exception),
                )
            )
        mappings = {
            d.agent: d.warehouse
            for d in frappe.get_all(
                "Vehicle Assignment",
                filters={"enabled": 1},
                fields=["agent", "warehouse"],
            )
        }
        from collections import Counter

        from ..access import assigned_routes

        active_routes = {
            a.active_agent: a.route
            for a in frappe.get_all(
                "Field Sales Session",
                filters={"active_agent": ["is", "set"]},
                fields=["active_agent", "route"],
            )
        }
        counts = Counter(stop.route for stop in stops)
        for d in frappe.get_all(
            "Route Assignment",
            filters={"enabled": 1},
            fields=["agent", "route", "target", "additional_routes"],
        ):
            result["routes"].append(
                dict(
                    user=d.agent,
                    route=active_routes.get(d.agent, d.route),
                    assignedRoutes=", ".join(assigned_routes(d)),
                    warehouse=mappings.get(d.agent),
                    target=cents(d.target),
                    customerCount=counts[active_routes.get(d.agent, d.route)],
                )
            )
    if finance_access:
        tx = frappe.qb.DocType("Mobile Sync Transaction")
        # Reviews share the order event kind but reference their own request ID.
        order_details = (
            frappe.qb.terms.Case()
            .when(
                (tx.kind == "order") & (tx.reference != tx.name) & (tx.reference != ""),
                tx.details,
            )
            .as_("order_details")
        )
        for d in _dashboard_rows(
            "Mobile Sync Transaction",
            fields=[
                "name",
                "agent",
                "warehouse",
                "session_id",
                "kind",
                "occurred",
                "amount",
                "customer",
                "reference",
                "state",
                order_details,
            ],
        ):
            result["transactions"].append(
                dict(
                    id=d.name,
                    user=d.agent,
                    warehouse=d.warehouse,
                    sessionId=d.session_id,
                    type=d.kind,
                    createdAt=d.occurred,
                    amount=cents(d.amount),
                    customerId=d.customer,
                    reference=d.reference,
                    status=d.state,
                    **_order_flag(d.order_details),
                )
            )
        for d in frappe.get_all(
            "Field Sales Settlement",
            fields=[
                "agent",
                "workday",
                "declared",
                "expected",
                "difference",
                "variance",
                "creation",
                "state",
                "reconciliation",
                "reason",
            ],
        ):
            result["settlements"].append(
                dict(
                    user=d.agent,
                    sessionId=d.workday,
                    cash=cents(d.declared),
                    expected=cents(d.expected),
                    difference=cents(d.difference),
                    variance=json.loads(d.variance),
                    adjustment=d.reconciliation,
                    reason=d.reason,
                    createdAt=catalog.iso(d.creation),
                    status=d.state,
                )
            )
        for d in _dashboard_rows(
            "Cheque Register",
            fields=["name", "agent", "method", "amount", "payment_entry", "state"],
        ):
            result["collections"].append(
                dict(
                    id=d.name,
                    user=d.agent,
                    method=d.method,
                    amount=cents(d.amount),
                    reference=d.payment_entry or d.name,
                    status=d.state,
                )
            )
        balances = catalog.balances(
            settings.company, [stop.customer for stop in stops]
        )
        result["receivables"] = [
            dict(customerId=k, outstanding=v) for k, v in balances.items()
        ]
    if warehouse_access:
        for warehouse in vehicles:
            result["stock"].extend(
                dict(warehouse=warehouse, sku=k, stock=v)
                for k, v in catalog.inventory(warehouse, physical=True).items()
            )
    return result


@frappe.whitelist(methods=["POST"])
def transfer(transferId: str, warehouse: str, direction: str, quantities: dict):
    from ..stock import transfer as transfer_goods

    officer = authorized(STOCK)
    _posting_ready(configuration())
    return {
        "reference": transfer_goods(
            officer, transferId, warehouse, direction, quantities
        )
    }


@frappe.whitelist(methods=["POST"])
def approve_adjustment(sessionId: str, reason: str):
    from ..stock import correct

    manager = authorized(MANAGER, restricted=True)
    _posting_ready(configuration())
    # New closing variances use one decision lock, including requests from older clients.
    for row in frappe.get_all(
        "Field Approval",
        filters=dict(kind="stock_discrepancy", subject=identity(sessionId)),
        fields=["name", "data"],
    ):
        if not json.loads(row.data).get("opening"):
            return {
                "reference": decide_request(row.name, "Approved", text(reason, 500))[
                    "result"
                ]
            }
    return {"reference": correct(manager, sessionId, reason)}


@frappe.whitelist(methods=["POST"])
def issue_invoice(invoiceId: str, days: int):
    from ..invoices import issue

    authorized(MANAGER, ACCOUNTS, restricted=True)
    return issue(invoiceId, days)


@frappe.whitelist(methods=["POST"])
def revoke_invoice(linkId: str):
    from ..invoices import revoke

    authorized(MANAGER, ACCOUNTS, restricted=True)
    return revoke(linkId)


@frappe.whitelist(methods=["POST"])
def invoice_pdf(token: str):
    from ..invoices import download

    authorized(MANAGER, ACCOUNTS, restricted=True)
    download(token)


@frappe.whitelist(methods=["GET"])
def setup_options():
    from ..setup_sales import options

    return options()


@frappe.whitelist(methods=["POST"])
def save_setup(values: dict, revision: str, discount: int, free: int):
    from ..setup_sales import save

    return save(values, revision, discount, free)


@frappe.whitelist(methods=["POST"])
def assign_route(
    seller: str,
    vehicle: str,
    route: str,
    customers: list,
    create: int,
    additional: list | None = None,
    revision: str = "",
):
    from ..setup_sales import assign

    return assign(seller, vehicle, route, customers, create, additional, revision)


@frappe.whitelist(methods=["GET"])
def bottle_desk():
    return bottles.desk()


@frappe.whitelist(methods=["POST"])
def bottle_accept(transferId: str, received: dict, remark: str = ""):
    _posting_ready(configuration())
    return bottles.accept(transferId, received, remark)


@frappe.whitelist(methods=["POST"])
def bottle_reject(transferId: str, reason: str):
    _posting_ready(configuration())
    return bottles.reject(transferId, reason)


@frappe.whitelist(methods=["POST"])
def bottle_inspect(inspectionId: str, decisions: dict, remark: str = ""):
    _posting_ready(configuration())
    return bottles.inspect(inspectionId, decisions, remark)


@frappe.whitelist(methods=["POST"])
def bottle_reverse(returnId: str, reason: str):
    _posting_ready(configuration())
    return bottles.reverse(returnId, reason)


@frappe.whitelist(methods=["POST"])
def bottle_value(sku: str, baseValue: int):
    return bottles.set_value(sku, baseValue)


@frappe.whitelist(methods=["GET"])
def bottle_report(report: str, fromDate: str = "", toDate: str = ""):
    return bottles.report(report, fromDate, toDate)

# Expense management is a separate ledger, not an event type in HANDLERS.
from ..expenses import (
    expense_snapshot as expense_snapshot,
    expense_submit as expense_submit,
    expense_admin as expense_admin,
    expense_decide as expense_decide,
    expense_receipt as expense_receipt,
    expense_report as expense_report,
    expense_export as expense_export,
)
