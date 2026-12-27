"""Authorised sales decisions, one-use exceptions and representative-scoped progress."""

import json
from collections import defaultdict

import frappe
from frappe.utils import today

from . import approvals
from .access import (
    authorized,
    cents,
    configuration,
    consistent,
    customer_id,
    identity,
    require,
    text,
)
from .catalog import locked_credit
from .customer_scope import field_only
from .install import MANAGER
from .policy import config

TX = "Mobile Sync Transaction"
CANCEL = {
    "cancel_order": ("order", "Sales Order"),
    "cancel_invoice": ("sale", "Sales Invoice"),
}
_AUTHORISED = object()


class FieldCredit:
    """ERPNext v16 mixin. Only this app's checked submission can carry the in-memory token."""

    def check_credit_limit(self):
        if self.flags.get("field_credit") is not _AUTHORISED:
            return super().check_credit_limit()

    def check_overdue_billing_threshold(self):
        if self.flags.get("field_credit") is not _AUTHORISED:
            return super().check_overdue_billing_threshold()

    def before_submit(self):
        if (
            self.doctype == "Sales Order"
            and self.flags.get("field_credit") is not _AUTHORISED
        ):
            require(
                not frappe.db.exists(
                    "Field Approval", dict(kind="special_order", subject=self.name)
                ),
                "Use the Field Sales approval centre to submit this special order",
            )
        hook = getattr(super(), "before_submit", None)
        if hook:
            return hook()


def submit_checked(doc):
    """Apply the field credit decision during submit only. Stock and ledger validation stay native."""
    doc.flags.field_credit = _AUTHORISED
    try:
        doc.submit()
    finally:
        doc.flags.pop("field_credit", None)


def audit(record, **fields):
    if fields.get("negativeStock") or fields.get("credit", {}).get("excess"):
        record.reason = "Sales exposure"
    record.details = frappe.as_json({**json.loads(record.details or "{}"), **fields})


def _quote(lines):
    return [
        {
            k: line[k]
            for k in (
                "sku",
                "qty",
                "price",
                "discountBps",
                "taxBps",
                "caseSize",
                "discountAmount",
                "freeIssue",
                "batch",
            )
            if k in line
        }
        for line in lines
    ]


def _claim(ctx, p, customer, record, kind):
    """Lock the approved original before marking use. A failed posting rolls both changes back."""
    key = identity(
        p.get("discountApproval" if kind == "discount" else "creditApproval")
    )
    row = frappe.get_doc("Field Approval", key, for_update=True)
    require(
        row.state == "Approved"
        and row.kind == kind
        and row.subject == customer
        and row.requester == ctx.user
        and row.reviewer != row.requester,
        "Request approval for this customer",
    )
    grant = frappe.get_doc(TX, key, for_update=True)
    details = json.loads(grant.details)
    consistent(
        grant.agent == ctx.user
        and grant.state == "Synced"
        and grant.kind == "order"
        and grant.customer == customer
        and grant.warehouse == ctx.warehouse
        and details.get("review") == kind
        and not details.get("consumedBy")
        and _quote(details["lines"]) == _quote(p["lines"])
        and details["total"] == p["total"],
        "Approval was used or the basket changed. Request a new review.",
    )
    audit(grant, consumedBy=record.name)
    grant.save(ignore_permissions=True)
    audit(record, **{kind + "Approval": key})


def _check_credit(company, customer, exposure, offline):
    """Caller holds Customer through submission. Recheck at special-order approval too."""
    from .payments import credit_blocked

    limit, outstanding, overdue = locked_credit(company, customer)
    require(limit > 0, "Credit needs an approved individual limit. Collect cash.")
    consistent(
        not credit_blocked(customer),
        "Bounced cheque. Finance must release this customer's credit hold.",
    )
    if offline:
        consistent(
            exposure <= config().get("offlineCreditLimit", 0)
            and outstanding + exposure <= limit,
            "Offline credit exceeded. Ask a supervisor to review the queued transaction.",
        )
    return limit, outstanding, overdue


def check_terms(ctx, p, customer, record, exposure, *, exceptional=False):
    """Assess actual credit, excluding immediate cash and reconciled credit notes."""
    if exceptional:
        consistent(p.get("discountApproval"), "Discount exceeds the item limit. Review the price.")
    if exceptional or p.get("discountApproval"):
        _claim(ctx, p, customer, record, "discount")
    offline = p.get("offline", False)
    require(type(offline) is bool, "Invalid connection status")
    if not exposure:
        return
    limit, outstanding, overdue = _check_credit(
        ctx.settings.company, customer, exposure, offline
    )
    projected = outstanding + exposure
    if overdue:
        consistent(
            p.get("creditApproval"),
            "Overdue invoices. Request approval or collect cash.",
        )
        _claim(ctx, p, customer, record, "overdue")
    audit(
        record,
        offline=offline,
        credit=dict(
            outstanding=outstanding,
            limit=limit,
            total=p["total"],
            exposure=exposure,
            projected=projected,
            excess=max(0, projected - limit),
        ),
    )


def request_exception(ctx, p, record, customer, exceptional):
    kind = p["review"]
    if kind == "discount":
        # An older offline app may already have queued just a quote. Keep
        # it recoverable without creating an approval, order or invoice.
        if not exceptional:
            lines = _quote(p["lines"])
            require(any(line.get("discountAmount") or line["discountBps"] for line in lines))
            audit(record, review=kind, lines=lines, discountReady=True)
            record.customer = customer
            return record.name
    else:
        require(
            kind == "overdue" and locked_credit(ctx.settings.company, customer)[2],
            "No overdue exception required",
        )
    lines = _quote(p["lines"])
    audit(record, review=kind, lines=lines)
    record.customer = customer
    description = ", ".join(
        f"{line['sku']} × {line['qty']} ({line.get('discountAmount', 0) / 100:.2f} LKR, {line['discountBps'] / 100:g}%)"
        for line in lines
    )
    reason = text(p.get("reason"), 500)
    return approvals.request(
        kind,
        customer,
        f"{reason} · LKR {p['total'] / 100:.2f} · {description}"[:1000],
        dict(lines=lines, total=p["total"], warehouse=ctx.warehouse),
        key=record.name,
    )


def _original(key, agent, customer, warehouse, kind):
    tx = frappe.get_doc(TX, identity(key), for_update=True)
    require(
        tx.kind == kind
        and tx.agent == agent
        and tx.warehouse == warehouse
        and tx.customer == customer
        and tx.state == "Synced"
        and not json.loads(tx.details).get("review"),
        "Select your submitted document",
    )
    return tx


def request_cancel(ctx, p, record):
    kind = p["review"]
    event, dt = CANCEL[kind]
    customer = customer_id(ctx, p.get("customerId"))
    tx = _original(p.get("targetId"), ctx.user, customer, ctx.warehouse, event)
    require(
        frappe.db.exists(
            dt,
            dict(
                name=tx.reference,
                docstatus=1,
                company=ctx.settings.company,
                customer=customer,
            ),
        ),
        "Document is not submitted",
    )
    require(
        not frappe.db.exists(
            "Field Approval", dict(kind=kind, subject=tx.reference, state="Pending")
        ),
        "Cancellation already pending",
    )
    record.customer = customer
    audit(record, review=kind, targetId=tx.name, lines=[])
    return approvals.request(
        kind,
        tx.reference,
        text(p.get("reason"), 500),
        dict(targetId=tx.name, customer=customer),
        key=record.name,
    )


def request_special(ctx, p, record, doc):
    data = dict(
        revision=str(doc.modified),
        customer=doc.customer,
        total=p["total"],
        warehouse=ctx.warehouse,
        delivery=p["delivery"],
        lines=_quote(p["lines"]),
    )
    replaces = p.get("replaces")
    if replaces:
        original = _original(replaces, ctx.user, doc.customer, ctx.warehouse, "order")
        require(
            frappe.db.exists(
                "Field Approval",
                dict(
                    name=original.name,
                    kind="special_order",
                    subject=original.reference,
                    requester=ctx.user,
                    state="Rejected",
                ),
            )
            and not json.loads(original.details).get("replacedBy"),
            "Select a rejected order",
        )
        audit(original, replacedBy=record.name)
        original.save(ignore_permissions=True)
        data["replaces"] = original.name
    detail = f"{doc.customer} · LKR {p['total'] / 100:.2f} · {p['delivery']} · {p['reason'].strip()}"
    approvals.request("special_order", doc.name, detail, data, key=record.name)


def decide(row, approved: bool, reason: str) -> str:
    """Invoked by the role-checked approval centre while holding the approval row lock."""
    from .api.v1 import _posting_ready

    require(row.requester != frappe.session.user and row.state == "Pending")
    if not approved:
        text(reason, 1000)
        return ""
    if row.kind in ("discount", "overdue"):
        return row.name
    settings = configuration()
    _posting_ready(settings)
    data = json.loads(row.data)
    tx = frappe.get_doc(TX, identity(row.name), for_update=True)
    require(
        tx.state == "Synced"
        and tx.kind == "order"
        and tx.agent == row.requester
        and tx.customer == data["customer"]
    )
    if row.kind in CANCEL:
        event, dt = CANCEL[row.kind]
        source = _original(data["targetId"], tx.agent, tx.customer, tx.warehouse, event)
        require(source.reference == row.subject)
        if event == "sale":
            from .payments import reservations

            # Unsettled allocations have no Payment Entry link for ERPNext to inspect.
            # Lock in the same order as collection and clearance to close the race.
            frappe.get_doc("Customer", tx.customer, for_update=True)
            require(
                not reservations(tx.customer).get(row.subject),
                "Finance must resolve the pending cheque or transfer before invoice cancellation.",
            )
        doc = frappe.get_doc(dt, row.subject, for_update=True)
        require(
            doc.docstatus == 1
            and doc.customer == tx.customer
            and doc.company == settings.company
            and doc.currency == "LKR"
        )
        doc.flags.ignore_permissions = True
        doc.cancel()  # Native linked-payment, fulfilment and accounting restrictions still apply.
        return doc.name
    require(
        row.kind == "special_order"
        and tx.reference == row.subject
        and config()["orders"]
        and config()["specialOrders"]
    )
    doc = frappe.get_doc("Sales Order", row.subject, for_update=True)
    require(
        doc.docstatus == 0
        and doc.customer == tx.customer
        and doc.company == settings.company
        and doc.currency == "LKR"
        and doc.selling_price_list == settings.price_list
        and str(doc.modified) == data["revision"]
        and cents(doc.grand_total) == data["total"]
        and str(doc.delivery_date) >= today(),
        "Draft changed or delivery expired. Reject for resubmission.",
    )
    # The decision covers the original draft only. Recheck holds before turning it into a live order.
    buyer = frappe.get_doc("Customer", tx.customer, for_update=True)
    require(not buyer.disabled, "Customer is disabled")
    details = json.loads(tx.details)
    _, _, overdue = _check_credit(
        settings.company, tx.customer, data["total"], details.get("offline", False)
    )
    if overdue:
        require(details.get("overdueApproval"), "Overdue credit needs approval")
    doc.flags.ignore_permissions = True
    submit_checked(doc)
    require(
        doc.docstatus == 1 and cents(doc.grand_total) == data["total"],
        "ERP order changed",
    )
    return doc.name


def progress(ctx, customers):
    """Expose only the authenticated rep's decisions and fulfilment on this assigned route."""
    result = defaultdict(list)
    if not customers:
        return result
    tx = frappe.qb.DocType(TX)
    shift = frappe.qb.DocType("Field Sales Session")
    approval = frappe.qb.DocType("Field Approval")
    order = frappe.qb.DocType("Sales Order")
    rows = (
        frappe.qb.from_(tx)
        .join(shift)
        .on(shift.name == tx.session_id)
        .left_join(approval)
        .on((approval.name == tx.name) & (approval.requester == ctx.user))
        .left_join(order)
        .on(
            (order.name == tx.reference)
            & (order.customer == tx.customer)
            & (order.company == ctx.settings.company)
        )
        .where(
            (tx.kind == "order")
            & (tx.agent == ctx.user)
            & (tx.state == "Synced")
            & (tx.warehouse == ctx.warehouse)
            & (shift.agent == ctx.user)
            & (shift.route == ctx.route)
            & tx.customer.isin(customers)
        )
        .select(
            tx.name,
            tx.customer,
            tx.reference,
            tx.details,
            approval.kind,
            approval.state,
            approval.resolution,
            order.status,
            order.per_delivered,
            order.per_billed,
            order.delivery_date,
        )
        .orderby(tx.creation, order=frappe.qb.desc)
        .run(as_dict=True)
    )
    for r in rows:
        details = json.loads(r.details or "{}")
        if not r.kind and not r.status:
            if details.get("discountReady"):
                result[r.customer].append(dict(id=r.name, kind="discount", status="Ready"))
            continue
        entry = dict(
            id=r.name,
            kind=r.kind or "order",
            status=r.state or r.status,
            resolution=r.resolution or "",
            reference=r.reference,
            consumed=bool(details.get("consumedBy") or details.get("replacedBy")),
        )
        if (
            r.kind in ("discount", "overdue")
            and r.state == "Approved"
            and not entry["consumed"]
        ):
            entry["lines"] = _quote(details["lines"])
        if r.status:
            entry.update(
                delivered=min(10000, max(0, cents(r.per_delivered))),
                billed=min(10000, max(0, cents(r.per_billed))),
                delivery=str(r.delivery_date),
            )
            if r.state == "Approved":
                entry["status"] = "Approved · " + r.status
        result[r.customer].append(entry)
    return result


@frappe.whitelist(methods=["GET"])
def sales_exposure():
    """Management-only reconciliation of negative balances and excess credit at posting."""
    authorized(MANAGER)
    settings = configuration()
    tx = frappe.qb.DocType(TX)
    invoice = frappe.qb.DocType("Sales Invoice")
    # Only server-created exceptions have a flag on the event. Preserve historical
    # visibility after a vehicle reassignment, but never include cancelled invoices.
    events = (
        frappe.qb.from_(tx)
        .join(invoice)
        .on((invoice.name == tx.reference) & (invoice.customer == tx.customer))
        .where(
            (tx.kind == "sale")
            & (tx.state == "Synced")
            & (invoice.docstatus == 1)
            & (invoice.company == settings.company)
            & (invoice.is_return == 0)
            & (tx.reason == "Sales exposure")
            & field_only(tx.customer)
        )
        .select(
            tx.name, tx.customer, tx.reference, tx.warehouse, tx.occurred, tx.details
        )
        .orderby(tx.creation, order=frappe.qb.desc)
        .limit(100)
        .run(as_dict=True)
    )
    rows = []
    for event in events:
        details = json.loads(event.details)
        rows.append(
            dict(
                id=event.name,
                customer=event.customer,
                invoice=event.reference,
                warehouse=event.warehouse,
                occurred=event.occurred,
                credit=details.get("credit", {}),
                negativeStock=details.get("negativeStock", []),
            )
        )
    return rows
