"""Manual website reconciliation. Only the private review journal is writable."""

import json
import re
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

import frappe
from frappe import _
from frappe.utils import getdate

from newsis_sidebar.retail import access_level, settings

SYNC = "QTS Sync Record"
LOG = "NEWSIS Retail Finance Event"
METHODS = {
    "COD": "allow_cod",
    "Cash": "allow_cash",
    "Card": "allow_card",
    "PayHere": "allow_card",
}
REASONS = (
    "Change of mind",
    "Wrong item",
    "Damaged",
    "Defective",
    "Missing item",
    "Company error",
)
ACTIONS = (
    "Pending",
    "Collect",
    "Fee",
    "Courier settlement",
    "Gateway settlement",
    "Approve return",
    "Decline return",
    "Initiate refund",
    "Refund",
    "Match",
)
ZERO = Decimal("0")


def _authorize():
    if access_level() not in ("admin", "accounts"):
        frappe.throw(_("Website finance access required"), frappe.PermissionError)


def install():
    """Called only from the controlled app setup. No direct write grants."""
    if access_level() != "admin":
        frappe.throw(_("Administrator access required"), frappe.PermissionError)
    if frappe.db.exists("DocType", LOG):
        doc = frappe.get_doc("DocType", LOG)
        fields = {f.fieldname: f for f in doc.fields}
        if not (
            doc.custom
            and doc.module == "Newsis Sidebar"
            and doc.autoname == "field:reference"
            and "order_id" in fields
            and "event_data" in fields
            and fields.get("reference")
            and fields["reference"].unique
            and all(
                p.role == "System Manager"
                and not (p.write or p.delete or p.create or p.share)
                for p in doc.permissions
            )
        ):
            frappe.throw(_("Unexpected website finance journal schema or permissions"))
        return
    doc = dict(
        doctype="DocType",
        name=LOG,
        module="Newsis Sidebar",
        custom=1,
        autoname="field:reference",
        allow_rename=0,
        track_changes=1,
        permissions=[
            dict(
                role="System Manager",
                read=1,
                write=0,
                create=0,
                delete=0,
                share=0,
                export=0,
                print=0,
                email=0,
                report=0,
            )
        ],
        fields=[
            dict(
                fieldname="reference",
                label="Reference",
                fieldtype="Data",
                reqd=1,
                unique=1,
            ),
            dict(
                fieldname="order_id",
                label="Medusa Order",
                fieldtype="Data",
                reqd=1,
                search_index=1,
            ),
            dict(
                fieldname="event_data",
                label="Review",
                fieldtype="Long Text",
                reqd=1,
            ),
        ],
    )
    frappe.get_doc(doc).insert()


def _check(ok, message):
    if not ok:
        frappe.throw(message)


def _money(value):
    try:
        amount = Decimal(str(value))
        if (
            amount.is_finite()
            and 0 <= amount < 10**12
            and amount == amount.quantize(Decimal(".01"))
        ):
            return amount
    except InvalidOperation:
        pass
    frappe.throw(_("Invalid LKR amount. Use at most two decimals."))


def _order_id(value):
    _check(
        isinstance(value, str) and re.fullmatch(r"order_[a-zA-Z0-9_-]{1,120}", value),
        _("Invalid Medusa order ID"),
    )
    return value


def _reference(value):
    _check(
        isinstance(value, str)
        and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9./_-]{2,95}", value.strip())
        and not re.fullmatch(r"[0-9 -]{13,19}", value.strip()),
        _("Use a unique transaction or case reference, never a card number."),
    )
    return value.strip().upper()


def _rows(doctype, ids, columns, lock):
    # Locking reads also see the previous writer's commit under REPEATABLE READ.
    table = frappe.qb.DocType(doctype)
    query = frappe.qb.from_(table).select(*(table[c] for c in columns))
    key = (
        table.name
        if doctype in ("Sales Order", "Payment Entry", "Customer")
        else table.order_id
    )
    query = query.where(key.isin(ids)).orderby(table.creation).orderby(table.name)
    if doctype == SYNC:
        query = query.where(
            table.kind.isin(["Order", "Capture", "Refund", "Invoice", "Delivery"])
        )
    if lock:
        query = query.for_update()
    return query.run(as_dict=True)


def _load(ids, lock=False):
    if not ids:
        return {}
    if lock:
        # Serialize all actions for one order before reading its evidence or journal.
        _check(
            frappe.db.get_value(SYNC, "order-" + ids[0], "name", for_update=True),
            _("Unknown website order"),
        )
    sync = _rows(
        SYNC,
        ids,
        [
            "name",
            "sync_key",
            "kind",
            "order_id",
            "source_id",
            "state",
            "amount",
            "currency",
            "target_type",
            "target",
            "details",
        ],
        lock,
    )
    links = [
        r
        for r in sync
        if r.kind == "Order" and r.target_type == "Sales Order" and r.target
    ]
    if not links:
        return {}
    sales = {
        s.name: s
        for s in _rows(
            "Sales Order",
            [r.target for r in links],
            [
                "name",
                "po_no",
                "customer",
                "company",
                "docstatus",
                "currency",
                "grand_total",
                "net_total",
                "transaction_date",
                "custom_newsis_channel",
            ],
            lock,
        )
    }
    customers = (
        {
            c.name
            for c in _rows(
                "Customer",
                list({s.customer for s in sales.values()}),
                ["name", "customer_group", "custom_newsis_channel"],
                lock,
            )
            if c.customer_group == "Website Retail"
            and c.custom_newsis_channel == "Website"
        }
        if sales
        else set()
    )
    orders = {}
    for row in links:
        oid = row.order_id
        so = sales.get(row.target)
        if not (
            oid in ids
            and oid == row.source_id
            and row.name == row.sync_key == "order-" + oid
            and so
            and so.customer in customers
            and so.po_no == oid
            and so.docstatus in (1, 2)
            and so.currency == "LKR"
            and so.custom_newsis_channel in (None, "", "Website")
        ):
            continue
        canceled = so.docstatus == 2 or row.state.lower() == "canceled"
        total = _money(so.grand_total)
        if not canceled and (row.currency != "LKR" or _money(row.amount) != total):
            continue
        details = json.loads(row.details or "{}")
        orders[oid] = dict(
            total=total,
            items=_money(so.net_total),
            placed=str(so.transaction_date),
            canceled=canceled,
            sales_order=so.name,
            evidence={},
            history=[],
            documents=[],
            display_id=details.get("display_id"),
            payment_status=details.get("payment_status"),
            fulfillment_status=details.get("fulfillment_status"),
        )
    posted = [
        r.target
        for r in sync
        if r.kind == "Capture" and r.state == "Posted" and r.target
    ]
    receipts = (
        {
            r.name: r
            for r in _rows(
                "Payment Entry",
                posted,
                [
                    "name",
                    "docstatus",
                    "company",
                    "party",
                    "party_type",
                    "payment_type",
                    "paid_amount",
                    "paid_from_account_currency",
                    "reference_no",
                    "mode_of_payment",
                    "custom_newsis_channel",
                ],
                lock,
            )
        }
        if posted
        else {}
    )
    for row in sync:
        order = orders.get(row.order_id)
        if not order or row.kind == "Order":
            continue
        _check(
            row.source_id
            and re.fullmatch(r"[A-Za-z0-9_-]{1,120}", row.source_id)
            and row.name == row.sync_key == row.kind.lower() + "-" + row.source_id,
            _("Inconsistent QTS evidence"),
        )
        if row.kind in ("Capture", "Refund"):
            info = json.loads(row.details or "{}")
            _check(
                row.currency == "LKR"
                and row.state in ("Pending review", "Posted")
                and info.get("payment")
                and _money(row.amount) > 0,
                _("Check QTS payment evidence before reconciling"),
            )
            if row.state == "Posted":
                receipt = receipts.get(row.target)
                sale = sales[order["sales_order"]]
                _check(
                    row.kind == "Capture"
                    and row.target_type == "Payment Entry"
                    and receipt
                    and receipt.docstatus == 1
                    and receipt.payment_type == "Receive"
                    and receipt.party_type == "Customer"
                    and receipt.party == sale.customer
                    and receipt.company == sale.company
                    and receipt.reference_no == row.source_id
                    and receipt.custom_newsis_channel in (None, "", "Website")
                    and receipt.mode_of_payment == "Cash"
                    and receipt.paid_from_account_currency == "LKR"
                    and _money(receipt.paid_amount) == _money(row.amount),
                    _("Check the submitted QTS payment reference."),
                )
            order["evidence"][row.name] = dict(
                kind=row.kind,
                amount=_money(row.amount),
                provider=info.get("provider"),
                state=row.state,
            )
        if row.target and row.target_type in (
            "Sales Invoice",
            "Delivery Note",
            "Payment Entry",
        ):
            order["documents"].append(
                dict(
                    doctype=row.target_type,
                    name=row.target,
                    source=row.name,
                    state=row.state,
                )
            )
    if orders:
        for row in _rows(
            LOG,
            list(orders),
            ["order_id", "reference", "creation", "owner", "event_data"],
            lock,
        ):
            event = json.loads(row.event_data)
            event.update(reference=row.reference, at=str(row.creation), actor=row.owner)
            orders[row.order_id]["history"].append(event)
    return orders


def _balance(order):
    history = order["history"]
    totals = dict.fromkeys(ACTIONS, ZERO)
    matched = set()
    cases = {}
    method = ""
    for event in history:
        kind = event["action"]
        totals[kind] += _money(event["amount"])
        if event.get("method"):
            method = event["method"]
        if event.get("source"):
            matched.add(event["source"])
        if kind == "Approve return":
            cases[event["reference"]] = dict(amount=event["amount"], due=event["due"])
    for event in history:
        if event["action"] in ("Initiate refund", "Refund"):
            cases[event["related"]]["stage"] = event["action"]
    for case in cases.values():
        case["overdue"] = not case.get("stage") and case["due"] < str(getdate())
    unmatched = {
        key: value for key, value in order["evidence"].items() if key not in matched
    }
    # Existing QTS cash receipts are proof of collection. A late posting
    # against an earlier manual collection must be matched, never added twice.
    posted = {
        key: value for key, value in unmatched.items() if value["state"] == "Posted"
    }
    linked = {e["related"] for e in history if e["action"] == "Match"}
    manual = any(
        e["action"] == "Collect" and not e["source"] and e["reference"] not in linked
        for e in history
    )
    if posted and method in ("", "Cash") and not manual:
        method = "Cash"
        totals["Collect"] += sum(v["amount"] for v in posted.values())
        for key in posted:
            del unmatched[key]
    pending = sum(
        (e["amount"] for e in unmatched.values() if e["kind"] == "Refund"), ZERO
    )
    collected, refunded, fee = totals["Collect"], totals["Refund"], totals["Fee"]
    settled = totals["Courier settlement"] + totals["Gateway settlement"]
    _check(collected <= order["total"], _("Check duplicate payment evidence."))
    due = max(ZERO, collected - fee - settled - refunded)
    approved = totals["Approve return"]
    # Unmatched sync refunds may be the very same returns awaiting confirmation.
    pending = max(pending, approved - refunded)
    if pending:
        status = "Refund pending"
    elif unmatched:
        status = "Review QTS"
    elif refunded:
        status = "Refunded" if collected == refunded else "Partially refunded"
    elif order["canceled"]:
        status = "Canceled"
    elif collected < order["total"]:
        status = "Partially collected" if collected else "Pending"
    elif method != "Cash" and not due:
        status = "Settled"
    else:
        status = "Collected"
    return dict(
        method=method,
        status=status,
        collected=collected,
        fee=fee,
        settled=settled,
        refund_pending=pending,
        courier_due=due if method == "COD" else ZERO,
        gateway_due=due if method in ("Card", "PayHere") else ZERO,
        refunded=refunded,
        pending=max(ZERO, order["total"] - collected)
        if not order["canceled"]
        else ZERO,
        cases=cases,
        unmatched=unmatched,
        approved=approved,
    )


def summary(order_ids):
    """Batch read for the restricted Desk page, in LKR."""
    _authorize()
    keys = (
        "method",
        "status",
        "collected",
        "fee",
        "settled",
        "refund_pending",
        "courier_due",
        "gateway_due",
        "pending",
        "refunded",
    )
    result = {}
    for oid, order in _load(
        list(dict.fromkeys(_order_id(oid) for oid in order_ids))
    ).items():
        state = _balance(order)
        result[oid] = {
            k: float(state[k]) if isinstance(state[k], Decimal) else state[k]
            for k in keys
        }
    return result


def _business_deadline(start, days):
    while days > 0:
        start += timedelta(days=1)
        if start.weekday() < 5:
            days -= 1
    return str(start)


def _review(order, event, policy, today):
    reason = event["reason"]
    _check(
        reason in REASONS and event["note"],
        _("Select a reason and describe items, quantities and evidence."),
    )
    if event["action"] == "Decline return":
        return
    try:
        delivered = date.fromisoformat(event["delivered"])
        requested = date.fromisoformat(event["requested"])
    except ValueError:
        frappe.throw(_("Enter valid dates of receipt and request."))
    _check(
        order["placed"] <= str(delivered) and delivered <= requested <= today,
        _("Check the order, receipt and request dates."),
    )
    if reason == "Change of mind":
        _check(
            order.get("fulfillment_status") not in ("not_fulfilled", "canceled"),
            _("Verify delivery before approval."),
        )
        _check(
            event["unopened"]
            and (requested - delivered).days <= int(policy["return_days"]),
            _(
                "Change of mind requires an in-window request and unopened, unused, sealed goods."
            ),
        )
        prior = sum(
            _money(e["amount"])
            for e in order["history"]
            if e["action"] == "Approve return"
        )
        _check(
            prior + _money(event["amount"]) <= order["items"],
            _("Exclude original delivery charges."),
        )
    event["due"] = _business_deadline(today, int(policy["refund_days"]))


def _validate(order, event, policy, today):
    state = _balance(order)
    kind = event["action"]
    amount = _money(event["amount"])
    _check(
        kind in ACTIONS
        and (
            amount == 0
            if kind in ("Pending", "Decline return", "Match")
            else amount > 0
        ),
        _("Check the action and amount."),
    )
    method = state["method"]
    if kind in ("Pending", "Collect"):
        selected = event["method"]
        _check(
            selected in METHODS
            and int(policy[METHODS[selected]]) == 1
            and not order["canceled"]
            and (not method or (method == selected and kind == "Collect")),
            _("Payment method disabled, already assigned or order canceled."),
        )
        _check(amount <= state["pending"], _("Amount exceeds uncollected balance."))
    if kind in ("Fee", "Courier settlement", "Gateway settlement"):
        due = (
            state["courier_due"]
            if kind == "Courier settlement" or (kind == "Fee" and method == "COD")
            else state["gateway_due"]
        )
        _check(amount <= due, _("Check method and outstanding settlement balance."))
    if kind in ("Approve return", "Decline return"):
        _review(order, event, policy, today)
        _check(
            amount <= state["collected"] - state["approved"],
            _("Refund exceeds available collection."),
        )
    if kind in ("Initiate refund", "Refund"):
        case = state["cases"].get(event["related"])
        expected = None if kind == "Initiate refund" else "Initiate refund"
        _check(
            case and case.get("stage") == expected and _money(case["amount"]) == amount,
            _(
                "Use an approved case for initiation and an initiated case for completion, with the exact amount."
            ),
        )
    source = event["source"]
    if event["action"] == "Collect" and any(
        item["state"] == "Posted" and key not in state["unmatched"]
        for key, item in order["evidence"].items()
    ):
        _check(source, _("Additional cash must match a distinct QTS capture."))
    if kind == "Match":
        prior = next(
            (e for e in order["history"] if e["reference"] == event["related"]), None
        )
        _check(
            prior
            and prior["action"] in ("Collect", "Refund")
            and not prior["source"]
            and not any(
                e["action"] == "Match" and e["related"] == event["related"]
                for e in order["history"]
            ),
            _("Choose an unmatched collection or refund."),
        )
        kind, amount = prior["action"], _money(prior["amount"])
    if kind in ("Collect", "Refund"):
        target = "Capture" if kind == "Collect" else "Refund"
        available = {k: v for k, v in state["unmatched"].items() if v["kind"] == target}
        if kind == "Collect" and any(
            v["state"] == "Posted" for v in available.values()
        ):
            _check(
                event["action"] == "Match" and method == "Cash",
                _("Match the existing cash receipt before adding collections."),
            )
        if source or available or event["action"] == "Match":
            _check(
                source in available and available[source]["amount"] == amount,
                _("Match the exact outstanding QTS amount once."),
            )
            provider = available[source]["provider"] or ""
            if kind == "Collect" and "payhere" in provider.lower():
                _check(
                    (event["method"] or method) == "PayHere",
                    _("Select PayHere for this capture."),
                )


def _one(order_id, lock=False):
    order = _load([_order_id(order_id)], lock).get(order_id)
    _check(order, _("Verified website order required"))
    return order


@frappe.whitelist(methods=["GET"])
def details(order_id: str):
    _authorize()
    order = _one(order_id)
    policy = settings()
    return dict(
        **order,
        balance=_balance(order),
        reasons=REASONS,
        actions=ACTIONS,
        methods=[m for m, flag in METHODS.items() if int(policy[flag]) == 1],
        return_days=policy["return_days"],
        refund_days=policy["refund_days"],
    )


@frappe.whitelist(methods=["POST"])
def record(
    order_id: str,
    action: str,
    reference: str,
    amount: str = "0",
    method: str = "",
    source: str = "",
    related: str = "",
    reason: str = "",
    delivered: str = "",
    requested: str = "",
    unopened: int = 0,
    note: str = "",
):
    """Append evidence only. The order lock and unique reference protect concurrent requests."""
    _authorize()
    ref = _reference(reference)
    _check(
        all(
            isinstance(v, str) and len(v) <= 140
            for v in (
                action,
                method,
                source,
                related,
                reason,
                delivered,
                requested,
                amount,
            )
        )
        and isinstance(note, str)
        and len(note) <= 500
        and unopened in (0, 1),
        _("Invalid review details"),
    )
    order = _one(order_id, lock=True)
    review = action in ("Approve return", "Decline return")
    event = dict(
        action=action,
        amount=str(_money(amount).quantize(Decimal(".01"))),
        method=method if action in ("Pending", "Collect") else "",
        source=source if action in ("Collect", "Refund", "Match") else "",
        related=_reference(related)
        if action in ("Match", "Initiate refund", "Refund")
        else "",
        reason=reason if review else "",
        delivered=delivered if review else "",
        requested=requested if review else "",
        unopened=unopened if review else 0,
        note=note.strip(),
    )
    for existing in order["history"]:
        if existing["reference"] == ref:
            _check(
                all(existing.get(k) == v for k, v in event.items()),
                _("Conflicting reference"),
            )
            return ref
    _validate(order, event, settings(), getdate())
    _check(not frappe.db.exists(LOG, ref), _("Reference already used"))
    doc = dict(
        doctype=LOG,
        reference=ref,
        order_id=order_id,
        event_data=json.dumps(event, sort_keys=True),
    )
    frappe.get_doc(doc).insert(ignore_permissions=True)
    return ref
