"""Bounded, read-only posting totals for the already authorised mobile bootstrap."""

import json
from collections import defaultdict
from datetime import date, timedelta

import frappe
from frappe.query_builder.functions import Count, Sum
from frappe.utils import today

from .access import cents, require
from .policy import config


def download(ctx, result):
    """Return only daily aggregates, never payment references or evidence."""
    require(
        not result.get("readOnly")
        and ctx.user == frappe.session.user == result["user"]
        and ctx.route == result["route"]
        and ctx.warehouse == result["warehouse"]
    )
    end = date.fromisoformat(today())
    start = (end.replace(day=1) - timedelta(days=1)).replace(day=1)
    period = dict(start=str(start), end=str(end), days=[])
    # Explicit reporting choices only. Never pass a raw policy dictionary.
    settings = config()
    if settings.get("productiveCall") in ("invoice", "outlet-day"):
        period["productiveCall"] = settings["productiveCall"]
    if settings.get("coverage") in ("visited", "productive"):
        period["coverage"] = settings["coverage"]
    customers = [c["id"] for c in result["customers"]]
    if not customers:
        return period

    tx = frappe.qb.DocType("Mobile Sync Transaction")
    shift = frappe.qb.DocType("Field Sales Session")
    invoice = frappe.qb.DocType("Sales Invoice")
    payment = frappe.qb.DocType("Payment Entry")
    receipt = frappe.qb.DocType("Cheque Register")
    allocation = frappe.qb.DocType("Payment Entry Reference")

    # Reps cannot list the internal ledger or Payment Entries directly. Every
    # query starts at their own acknowledged events on this assigned route.
    scoped = (
        frappe.qb.from_(tx)
        .join(shift)
        .on(shift.name == tx.session_id)
        .where(
            (tx.agent == ctx.user)
            & (tx.state == "Synced")
            & (tx.warehouse == ctx.warehouse)
            & tx.customer.isin(customers)
            & (shift.agent == ctx.user)
            & (shift.warehouse == ctx.warehouse)
            & (shift.route == ctx.route)
        )
    )
    # Only the originating device needs follow-up status. Never return account,
    # banking, attachment, or terminal details, even to another approved device.
    own = scoped.where(tx.device == ctx.device)
    order = frappe.qb.DocType("Sales Order")
    period["orders"] = {
        row.name: row.status
        for row in (
            own.join(order)
            .on((order.name == tx.reference) & (order.customer == tx.customer))
            .where((tx.kind == "order") & (order.company == ctx.settings.company))
            .select(tx.name, order.status)
            .run(as_dict=True)
        )
    }
    period["receipts"] = {}
    for row in (
        own.join(receipt)
        .on(receipt.collection_id == tx.name)
        .left_join(payment)
        .on(
            (payment.name == receipt.payment_entry)
            & (payment.docstatus == 1)
            & (payment.company == ctx.settings.company)
            & (payment.party == tx.customer)
        )
        .where(
            (tx.kind == "payment")
            & (receipt.agent == ctx.user)
            & (receipt.customer == tx.customer)
        )
        .select(
            tx.name,
            tx.details,
            receipt.method,
            receipt.state,
            payment.name.as_("entry"),
        )
        .run(as_dict=True)
    ):
        parent = json.loads(row.details or "{}").get("parent", row.name)
        state = row.state
        if state == "Cleared" and not row.entry:
            state = "Review required"
        period["receipts"].setdefault(parent, {})[row.method] = state
    days = defaultdict(lambda: dict(sales=0, collections=0, invoices=0, cancelled=0))
    invoices = (
        scoped.join(invoice)
        .on((invoice.name == tx.reference) & (invoice.customer == tx.customer))
        .where(
            (invoice.company == ctx.settings.company)
            & (invoice.currency == "LKR")
            & (
                ((tx.kind == "sale") & (invoice.is_return == 0))
                | ((tx.kind == "return") & (invoice.is_return == 1))
            )
        )
    )
    groups = (invoice.posting_date, invoice.docstatus, invoice.is_return)
    rows = (
        invoices.where(invoice.posting_date[start:end] & invoice.docstatus.isin([1, 2]))
        .select(
            *groups,
            Sum(invoice.grand_total).as_("total"),
            Count(invoice.name).as_("quantity"),
        )
        .groupby(*groups)
        .run(as_dict=True)
    )
    for row in rows:
        day = days[str(row.posting_date)]
        if row.docstatus == 1:
            day["sales"] += cents(row.total)  # Submitted credit notes are negative.
        if not row.is_return:
            day["invoices" if row.docstatus == 1 else "cancelled"] = row.quantity

    # Standalone receipts include advances and may clear in a later month.
    registered = (
        scoped.join(receipt)
        .on(receipt.collection_id == tx.name)
        .join(payment)
        .on(payment.name == receipt.payment_entry)
        .where(
            (tx.kind == "payment")
            & (receipt.agent == ctx.user)
            & (receipt.customer == tx.customer)
            & (receipt.state == "Cleared")
        )
    )
    # Till cash is posted alongside the invoice without a Cheque Register
    # record. Match its actual posted allocation, excluding later collections.
    immediate = (
        invoices.join(allocation)
        .on(
            (allocation.reference_doctype == "Sales Invoice")
            & (allocation.reference_name == invoice.name)
        )
        .join(payment)
        .on(
            (payment.name == allocation.parent)
            & (allocation.parenttype == "Payment Entry")
        )
        .left_join(receipt)
        .on(receipt.payment_entry == payment.name)
        .where(
            (tx.kind == "sale")
            & (tx.cash > 0)
            & (invoice.docstatus == 1)
            & (payment.owner == ctx.user)
            & (payment.mode_of_payment == "Cash")
            & (payment.received_amount == tx.cash)
            & (allocation.allocated_amount == tx.cash)
            & receipt.name.isnull()
        )
    )
    posted = (
        (payment.docstatus == 1)
        & (payment.company == ctx.settings.company)
        & (payment.payment_type == "Receive")
        & (payment.party_type == "Customer")
        & (payment.party == tx.customer)
        & (payment.paid_to_account_currency == "LKR")
        & payment.posting_date[start:end]
    )
    for source in (registered, immediate):
        totals = (
            source.where(posted)
            .select(payment.posting_date, Sum(payment.received_amount).as_("total"))
            .groupby(payment.posting_date)
            .run(as_dict=True)
        )
        for row in totals:
            days[str(row.posting_date)]["collections"] += cents(row.total)

    period["days"] = [dict(date=key, **days[key]) for key in sorted(days)]
    return period
