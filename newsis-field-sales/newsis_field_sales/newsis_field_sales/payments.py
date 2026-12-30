"""Validated collection lines. Nothing in a device payload selects a ledger account."""

import base64
from collections import defaultdict
from datetime import date, datetime, timedelta
import json
from zoneinfo import ZoneInfo
from uuid import UUID, uuid5

import frappe

from .access import (
    authorized,
    cents,
    configuration,
    consistent,
    identity,
    insert,
    integer,
    money,
    photo,
    require,
    text,
)
from .customer_scope import field_only, require_field_customer
from .install import ACCOUNTS, MANAGER
from .policy import approved_cheque_banks, choices, config

PENDING = ("Received", "Pending deposit", "Deposited")
COLOMBO = ZoneInfo("Asia/Colombo")
ACTION = "Field Collection Action"


def collection_day(occurred=None):
    if occurred is None:
        return datetime.now(COLOMBO).date()
    try:
        value = datetime.fromisoformat(text(occurred, 40))
    except ValueError:
        require(False, "Invalid collection date")
    require(value.tzinfo is not None, "Missing collection time zone")
    return value.astimezone(COLOMBO).date()


def check_cheque_day(raw, occurred):
    try:
        issued = date.fromisoformat(text(raw, 10))
    except ValueError:
        require(False, "Invalid cheque date")
    require(issued.isoformat() == raw, "Invalid cheque date")
    limit = integer(config().get("chequeDays", 120), 0, 120)
    require(
        (issued - collection_day(occurred)).days <= limit,
        "Cheque date exceeds the permitted period",
    )
    return issued


def destination(settings, method):
    modes = {"Cash": "Cash", "Bank": "Wire Transfer", "Cheque": "Cheque"}
    require(isinstance(method, str) and method in modes, "Unknown payment method")
    mode = modes[method]
    require(
        frappe.db.exists("Mode of Payment", dict(name=mode, enabled=1)),
        "Payment mode disabled or missing",
    )
    account = settings.cash_account if method == "Cash" else settings.bank_account
    mapped = frappe.db.get_value(
        "Mode of Payment Account",
        dict(
            parent=mode,
            parenttype="Mode of Payment",
            parentfield="accounts",
            company=settings.company,
        ),
        "default_account",
    )
    require(
        not mapped or mapped == account,
        "Payment mode conflicts with field sales account",
    )
    return mode, account


def _bank_reference(settings, bank, reference, *, receipt=None):
    """Serialize both intake and legacy clearance on the same master and current register rows."""
    number = text(reference, 40)
    require(
        not receipt or number.casefold() != receipt.casefold(),
        "Enter the bank transfer reference",
    )
    master = frappe.db.get_value("Bank", {"name": bank}, "name", for_update=True)
    if master:
        require(master == bank, "Choose a bank from the current master list")
    else:
        # Pre-master sites have no Bank document to lock. Lock the configured
        # deposit ledger and compare across labels rather than trusting free text.
        require(
            receipt
            and not frappe.db.exists("Bank", {})
            and settings.bank_account
            and frappe.db.get_value(
                "Account",
                {
                    "name": settings.bank_account,
                    "company": settings.company,
                    "account_type": "Bank",
                    "disabled": 0,
                },
                "name",
                for_update=True,
            ),
            "Review the remitting bank against the current master list",
        )
    filters = dict(method="Bank", cheque_no=number, state=["!=", "Cancelled"])
    if master:
        filters["bank"] = bank
    if receipt:
        filters["name"] = ["!=", receipt]
    require(
        not frappe.db.get_value("Cheque Register", filters, "name", for_update=True),
        "Duplicate payment reference",
    )
    return number


def _details(settings, line, legacy, occurred):
    method = line["method"]
    fields = set(line) - {"amount", "method"}
    if method == "Cash":
        require(not fields)
        return {}
    destination(settings, method)
    bank = text(line.get("bank" if legacy else "bankId"))
    details = dict(bank=bank)
    if legacy:
        require(
            fields <= {"bank", "branch", "chequeDate", "chequeNo", "photo", "backPhoto"}
        )
    require(line.get("photo"), "Payment evidence required")
    if method == "Bank":
        # Keep historical evidence pending even when a master or a reference
        # was unavailable on the device. Finance must verify both to post.
        if not legacy:
            require(fields == {"bankId", "photo", "referenceNo"})
            details["cheque_no"] = _bank_reference(settings, bank, line["referenceNo"])
        return details
    # Legacy payloads must not bypass revocation by using bank instead of bankId.
    require(
        approved_cheque_banks(config(), [bank])
        and frappe.db.get_value("Bank", {"name": bank}, "name", for_update=True) == bank,
        "Cheque bank no longer approved. Refresh master data and contact accounts.",
    )
    if not legacy:
        require(
            fields
            == {"bankId", "branch", "chequeDate", "chequeNo", "photo", "backPhoto"}
        )
    require(line.get("backPhoto"), "Photograph both sides of the cheque")
    details.update(
        branch=text(line.get("branch")),
        cheque_no=text(line.get("chequeNo")),
        cheque_date=check_cheque_day(line.get("chequeDate"), occurred),
    )
    duplicate = dict(
        method="Cheque",
        bank=bank,
        branch=details["branch"],
        cheque_no=details["cheque_no"],
    )
    require(
        not frappe.db.get_value(
            "Cheque Register",
            {**duplicate, "state": ["!=", "Cancelled"]},
            "name",
            for_update=True,
        ),
        "Duplicate payment reference",
    )
    return details


def prepare(settings, payload, *, checkout=False, occurred=None):
    """Validate every line before posting. Never extend credit against uncleared evidence."""
    cash = payload["cash"] if checkout else 0
    split = not checkout and payload.get("method") == "Split"
    if checkout and "payments" not in payload:
        return []
    legacy = False
    if checkout or split:
        if split:
            require(
                (set(payload) - {"advance"})
                == {"customerId", "amount", "method", "payments", "allocations"}
            )
        lines = payload.get("payments")
        require(isinstance(lines, list) and (1 if checkout else 2) <= len(lines) <= 3)
    else:
        require("payments" not in payload)
        line = {
            k: v
            for k, v in payload.items()
            if k not in ("customerId", "allocations", "advance")
        }
        legacy = (
            line.get("method") in ("Bank", "Cheque")
            and "bankId" not in line
            and "referenceNo" not in line
        )
        lines = [line]
    require(
        len(lines) + bool(cash) == 1 or config().get("splitPayments") is True,
        "Split payments not authorised",
    )
    seen = set()
    result = []
    for index, line in enumerate(lines):
        require(isinstance(line, dict))
        method = line.get("method")
        require(
            method in ("Cash", "Bank", "Cheque") and method not in seen,
            "Invalid or repeated payment method",
        )
        seen.add(method)
        if checkout:
            require(
                method != "Cash" and method in choices("checkoutMethods"),
                "Checkout method not authorised",
            )
        require(method != "Cash" or index == 0, "Allocate cash first")
        value = integer(line.get("amount"), 1)
        result.append((line, value, _details(settings, line, legacy, occurred)))
    amount = sum(part for _, part, _ in result)
    if checkout:
        credit = payload.get("returnCredit", {})
        require(isinstance(credit, dict))
        require(
            cash + amount + integer(credit.get("amount", 0)) <= payload["total"],
            "Payments exceed invoice total",
        )
    else:
        require(amount == payload["amount"], "Payment lines do not match total")
    return result


def allocate(remaining, amount):
    """Consume the selected invoice amounts in display order, cash first."""
    parts = {}
    for invoice, due in remaining.items():
        if due and amount:
            part = min(due, amount)
            parts[invoice] = part
            remaining[invoice] -= part
            amount -= part
    return parts


def register(ctx, record, customer, line, allocations, details, *, child=False):
    """Give each receipt its own transaction and notification key in the same request."""
    method = line["method"]
    amount = money(line["amount"])
    key = str(uuid5(UUID(record.name), method)) if child else record.name
    receipt = insert(
        "Cheque Register",
        collection_id=key,
        agent=ctx.user,
        customer=customer,
        method=method,
        amount=amount,
        allocations=frappe.as_json(allocations),
        state="Cleared" if method == "Cash" else "Received",
        **details,
    )
    if method in ("Bank", "Cheque"):
        photo(line.get("photo"), receipt, "proof")
        if method == "Cheque":
            photo(line.get("backPhoto"), receipt, "reverse")
    if child:
        # verify_collection and the SMS worker resolve each register UUID independently.
        insert(
            "Mobile Sync Transaction",
            event_id=key,
            session_id=record.session_id,
            source_route=record.source_route,
            agent=ctx.user,
            device=ctx.device,
            warehouse=ctx.warehouse,
            occurred=record.occurred,
            digest=record.digest,
            kind="payment",
            state="Synced",
            reference=receipt.name,
            customer=customer,
            amount=amount,
            cash=0,
            details=frappe.as_json(
                dict(parent=record.name, method=method, allocations=allocations)
            ),
        )
    return receipt.payment_entry or receipt.name


def reservations(customer):
    """The caller holds the customer lock. Read current reservations even on repeatable read."""
    register = frappe.qb.DocType("Cheque Register")
    rows = (
        frappe.qb.from_(register)
        .select(register.allocations)
        .where((register.customer == customer) & register.state.isin(PENDING))
        .for_update()
        .run()
    )
    held = defaultdict(int)
    for (raw,) in rows:
        for invoice, part in json.loads(raw).items():
            held[invoice] += part
    return held


def _blocked(customers, *, lock=False):
    if not customers:
        return set()
    register = frappe.qb.DocType("Cheque Register")
    release = frappe.qb.DocType(ACTION)
    query = (
        frappe.qb.from_(register)
        .left_join(release)
        .on((release.receipt == register.name) & (release.action == "Credit released"))
        .where(
            register.customer.isin(customers)
            & (register.method == "Cheque")
            & (register.state == "Bounced")
            & release.name.isnull()
        )
        .select(register.customer)
    )
    if lock:
        query = query.for_update()
    return {customer for (customer,) in query.run()}


def credit_blocked(customer):
    """A new bounce creates an independent hold, including after a prior approval."""
    return bool(_blocked([text(customer)], lock=True))


def _advances(company, customers=None):
    receipt = frappe.qb.DocType("Cheque Register")
    payment = frappe.qb.DocType("Payment Entry")
    query = (
        frappe.qb.from_(receipt)
        .join(payment)
        .on(
            (receipt.payment_entry == payment.name)
            & (receipt.customer == payment.party)
        )
        .where(
            (receipt.state == "Cleared")
            & (payment.company == company)
            & (payment.payment_type == "Receive")
            & (payment.party_type == "Customer")
            & (payment.docstatus == 1)
            & (payment.paid_from_account_currency == "LKR")
            & (payment.unallocated_amount > 0)
        )
        .select(
            receipt.name, receipt.agent, receipt.customer, payment.unallocated_amount
        )
        .orderby(receipt.creation)
    )
    if customers is not None:
        query = query.where(receipt.customer.isin(customers))
    else:
        query = query.where(field_only(receipt.customer))
    return query.run(as_dict=True)


def enrich(ctx, result):
    """Aggregate only the assigned customers' balances. Never serialize proof or bank data."""
    if result.get("readOnly"):
        return
    require(
        ctx.user == frappe.session.user == result["user"]
        and ctx.route == result["route"]
    )
    customers = {row["id"]: row for row in result["customers"]}
    if not customers:
        return
    invoices = {row["id"]: row for row in result["invoices"]}
    ids = list(customers)
    for customer in _blocked(ids):
        customers[customer]["bouncedCheque"] = True
    for row in _advances(ctx.settings.company, ids):
        shop = customers[row.customer]
        shop["advanceBalance"] = shop.get("advanceBalance", 0) + cents(
            row.unallocated_amount
        )
    for row in frappe.get_all(
        "Cheque Register",
        filters={
            "customer": ["in", ids],
            "state": ["in", PENDING],
            "method": ["in", ["Cheque", "Bank"]],
        },
        fields=["customer", "method", "amount", "allocations"],
        order_by="creation asc, name asc",
    ):
        shop = customers[row.customer]
        key = "pendingCheque" if row.method == "Cheque" else "pendingBank"
        allocations = json.loads(row.allocations)
        for name, part in allocations.items():
            invoice = invoices.get(name)
            if invoice is not None and invoice["customerId"] == row.customer:
                # A back-office collection may have settled some or all of
                # this bill since intake. Keep the full evidence for Finance,
                # but never apply the excess to a different invoice.
                if "outstanding" in invoice:
                    held = invoice.get("pendingCheque", 0) + invoice.get("pendingBank", 0)
                    part = min(part, invoice["outstanding"] - held)
                    if part <= 0:
                        continue
                invoice[key] = invoice.get(key, 0) + part
                # A cancelled invoice cannot reserve payment against another bill.
                shop[key] = shop.get(key, 0) + part
        advance = cents(row.amount) - sum(allocations.values())
        if advance > 0:
            shop["pendingAdvance"] = shop.get("pendingAdvance", 0) + advance


def _audit(row, action, *, key=None, **fields):
    insert(
        ACTION,
        action_id=key or str(uuid5(UUID(row.name), action)),
        receipt=row.name,
        action=action,
        officer=frappe.session.user,
        **fields,
    )


def _lock_receipt(key):
    customer = frappe.db.get_value("Cheque Register", identity(key), "customer")
    require(customer, "Unknown collection")
    require_field_customer(customer)
    frappe.get_doc("Customer", customer, for_update=True)
    row = frappe.get_doc("Cheque Register", key, for_update=True)
    require(row.customer == customer)
    return row


def _entry(settings, row):
    require(row.payment_entry and row.state == "Cleared")
    doc = frappe.get_doc("Payment Entry", row.payment_entry, for_update=True)
    require(
        doc.docstatus == 1
        and doc.payment_type == "Receive"
        and doc.party_type == "Customer"
        and doc.party == row.customer
        and doc.company == settings.company
        and doc.paid_from_account_currency == doc.paid_to_account_currency == "LKR"
        and cents(doc.paid_amount) == cents(row.amount),
        "Review the original receipt in ERPNext",
    )
    return doc


def _active_hold(receipt):
    require(
        receipt.method == "Cheque"
        and receipt.state == "Bounced"
        and not frappe.db.get_value(
            ACTION,
            {"receipt": receipt.name, "action": "Credit released"},
            "name",
            for_update=True,
        ),
        "This cheque has no active credit hold",
    )


def _review_id(receipt, prior):
    return str(uuid5(UUID(receipt), "Credit hold" + (":" + prior if prior else "")))


def _request_review(key, officer, prior, reason):
    """One immutable application per rejection. The receipt, never an approval, imposes the hold."""
    from . import approvals

    reason = text(reason, 500)
    prior = identity(prior) if prior else ""
    # Use the same approval -> customer -> receipt lock order as decide_request.
    if prior:
        previous = frappe.get_doc(approvals.DT, prior, for_update=True)
        require(
            previous.subject == key
            and previous.kind == "bounced_cheque"
            and previous.state == "Rejected",
            "Choose the last rejected request for this cheque",
        )
    request_id = _review_id(key, prior)
    receipt = _lock_receipt(key)
    require(officer != receipt.agent)
    _active_hold(receipt)
    data = {
        "customer": receipt.customer,
        "amount": cents(receipt.amount),
        "prior": prior,
    }
    if prior:
        require(json.loads(previous.data)["customer"] == receipt.customer)
    # Stable references make retries idempotent; approvals.request verifies
    # the original requester, reason and payload if the key already exists.
    request_id = approvals.request(
        "bounced_cheque",
        receipt.name,
        f"Review the credit hold for {receipt.customer}. {reason}",
        data,
        key=request_id,
    )
    return {"status": receipt.state, "reference": request_id}


def verify(settings, officer, key, status, *, reference="", prior="", reason=""):
    """Only the voucher changes the financial balance. Outstanding holds are derived from state."""
    from . import finance, notifications

    if status == "Request review":
        require(not reference and officer == authorized(MANAGER, ACCOUNTS))
        return _request_review(identity(key), officer, prior, reason)
    require(not prior and not reason and officer == authorized(ACCOUNTS))
    row = _lock_receipt(key)
    require(row.method in ("Bank", "Cheque") and officer != row.agent)
    if reference:
        require(row.method == "Bank" and status == "Cleared")
        reference = text(reference, 40)
        require(
            not row.cheque_no or reference == row.cheque_no,
            "Transfer reference cannot change",
        )
    if status == row.state == "Cleared":
        # A lost acknowledgement can arrive after a native cancellation.
        # Do not confirm a cancelled voucher or post another one.
        _entry(settings, row)
    if status != row.state:
        allowed = {
            "Received": ["Pending deposit", "Cancelled"],
            "Pending deposit": ["Deposited", "Cancelled"],
            "Deposited": ["Cleared", "Bounced"],
            "Cleared": ["Bounced"],
        }
        if row.method == "Bank":
            allowed = {"Received": ["Cleared", "Cancelled"]}
        require(status in allowed.get(row.state, []), "Invalid collection transition")
        if status == "Deposited":
            require(
                frappe.utils.getdate(row.cheque_date) <= collection_day(),
                "The cheque is not yet due",
            )
        if status == "Cleared":
            require(not row.payment_entry)
            if row.method == "Bank":
                row.cheque_no = _bank_reference(
                    settings,
                    text(row.bank),
                    row.cheque_no or reference,
                    receipt=row.name,
                )
            pe = finance.receive(
                settings,
                row.customer,
                cents(row.amount),
                json.loads(row.allocations),
                row.method,
                text(row.cheque_no),
                row.cheque_date or collection_day(),
            )
            row.payment_entry = pe.name
            notifications.queue(row.collection_id, row.customer, "payment")
        if status == "Bounced":
            if row.state == "Cleared":
                # Cancel exactly the receipt's own submitted voucher. ERPNext handles
                # all dependent links, allocation reversals and immutable GL entries.
                pe = _entry(settings, row)
                require(
                    pe.mode_of_payment == "Cheque" and pe.reference_no == row.cheque_no
                )
                pe.flags.ignore_permissions = True
                pe.cancel()
                require(pe.docstatus == 2, "Cheque reversal requires ERPNext review")
            else:
                require(not row.payment_entry)
            # The hold applies immediately. A distinct, deliberate request to
            # lift it lets the supervisor sponsor a review by the sole officer.
            frappe.publish_realtime(
                "field_credit_hold",
                {"state": "Bounced"},
                room=f"role:{MANAGER}",
                after_commit=True,
            )
        if status == "Pending deposit" or (
            status == "Cleared" and row.method == "Bank"
        ):
            _audit(row, "Verified")
        row.state = status
        row.reviewed_by = officer
        row.save(ignore_permissions=True)
        _audit(row, status)
    return {"status": row.state, "reference": row.payment_entry or row.name}


def decide(row, approved, reason):
    """Invoked only by the approval router under its lock and no-self approval checks."""
    officer = authorized(ACCOUNTS)
    require(row.kind == "bounced_cheque" and officer != row.requester)
    receipt = _lock_receipt(row.subject)
    _active_hold(receipt)
    data = json.loads(row.data)
    require(
        row.name == _review_id(receipt.name, data.get("prior", ""))
        and receipt.customer == data["customer"]
        and cents(receipt.amount) == data["amount"]
        and receipt.agent != officer,
        "Review the bounced cheque before deciding",
    )
    if approved:
        _audit(receipt, "Credit released", approval=row.name)
    else:
        _audit(
            receipt,
            "Credit held",
            approval=row.name,
            key=str(uuid5(UUID(row.name), "Held")),
        )
    return receipt.name


def deposit_reminders():
    """Issue one durable in-app reminder per cheque for the finance desk."""
    days = integer(config().get("chequeReminderDays", 3), 0, 30)
    if not days or not frappe.db.get_single_value("Field Sales Settings", "enabled"):
        return
    cutoff = collection_day() + timedelta(days=days)
    receipt = frappe.qb.DocType("Cheque Register")
    action = frappe.qb.DocType(ACTION)
    candidates = (
        frappe.qb.from_(receipt)
        .left_join(action)
        .on((action.receipt == receipt.name) & (action.action == "Deposit reminder"))
        .where(
            receipt.state.isin(PENDING[:2])
            & (receipt.method == "Cheque")
            & (receipt.cheque_date <= cutoff)
            & field_only(receipt.customer)
            & action.name.isnull()
        )
        .select(receipt.name)
        .orderby(receipt.cheque_date)
        .limit(500)
        .for_update()
        .run(as_dict=True)
    )
    for row in candidates:
        _audit(row, "Deposit reminder")


def _holds(start):
    """Managers may sponsor reviews without gaining access to proof or other collections."""
    receipt = frappe.qb.DocType("Cheque Register")
    action = frappe.qb.DocType(ACTION)
    rows = (
        frappe.qb.from_(receipt)
        .left_join(action)
        .on((action.receipt == receipt.name) & (action.action == "Credit released"))
        .where(
            (receipt.method == "Cheque")
            & (receipt.state == "Bounced")
            & field_only(receipt.customer)
            & action.name.isnull()
        )
        .select(receipt.name, receipt.customer, receipt.amount)
        .orderby(receipt.creation, receipt.name)
        .offset(start)
        .limit(31)
        .run(as_dict=True)
    )
    latest = {}
    if rows:
        for request in frappe.get_all(
            "Field Approval",
            filters={
                "kind": "bounced_cheque",
                "subject": ["in", [r.name for r in rows[:30]]],
            },
            fields=["name", "subject", "state", "resolution"],
            order_by="creation desc, name desc",
        ):
            latest.setdefault(request.subject, request)
    holds = []
    for row in rows[:30]:
        request = latest.get(row.name)
        holds.append(
            dict(
                id=row.name,
                customer=row.customer,
                amount=cents(row.amount),
                prior=request.name if request else "",
                status=request.state if request else "",
                reason=request.resolution
                if request and request.state == "Rejected"
                else "",
            )
        )
    return dict(holds=holds, more=len(rows) > 30)


@frappe.whitelist(methods=["GET"])
def collection_desk(id: str = "", start: int = 0, holds: int = 0):
    """Only accounts users may access the full register and receipt details."""
    integer(holds, 0, 1)
    if holds:
        authorized(MANAGER, ACCOUNTS)
        configuration()
        require(not id)
        return _holds(integer(start, 0, 1_000_000))
    officer = authorized(ACCOUNTS)
    settings = configuration()
    integer(start, 0, 1_000_000)
    if id:
        receipt = frappe.get_doc("Cheque Register", identity(id))
        require_field_customer(receipt.customer)
        history = frappe.get_all(
            ACTION,
            filters={"receipt": receipt.name},
            fields=[
                "action",
                "officer",
                "creation",
                "invoice",
                "amount_cents",
                "balance_cents",
            ],
            order_by="creation asc",
        )
        invoices = []
        credit = 0
        if receipt.state == "Cleared" and receipt.payment_entry:
            pe = frappe.get_doc("Payment Entry", receipt.payment_entry)
            if (
                pe.docstatus == 1
                and pe.party == receipt.customer
                and pe.company == settings.company
            ):
                credit = cents(pe.unallocated_amount)
                if credit > 0:
                    invoices = [
                        dict(
                            invoice=inv.name,
                            due=cents(inv.outstanding_amount),
                            date=str(inv.posting_date),
                        )
                        for inv in frappe.get_all(
                            "Sales Invoice",
                            filters=dict(
                                company=settings.company,
                                customer=receipt.customer,
                                currency="LKR",
                                docstatus=1,
                                is_return=0,
                                debit_to=pe.paid_from,
                                outstanding_amount=[">", 0],
                            ),
                            fields=["name", "posting_date", "outstanding_amount"],
                            order_by="posting_date asc, creation asc",
                        )
                    ]
        return dict(
            method=receipt.method,
            status=receipt.state,
            customer=receipt.customer,
            amount=cents(receipt.amount),
            reference=receipt.cheque_no,
            bank=receipt.bank,
            due=str(receipt.cheque_date or ""),
            recorded=str(receipt.creation),
            credit=credit,
            canReview=receipt.agent != officer,
            invoices=invoices,
            history=history,
            allocations=json.loads(receipt.allocations),
            voucher=receipt.payment_entry,
        )
    register = frappe.qb.DocType("Cheque Register")
    rows = (
        frappe.qb.from_(register)
        .select("name", "state", "customer", "amount", "method", "cheque_date")
        .where(register.method.isin(["Cash", "Cheque", "Bank"]) & field_only(register.customer))
        .orderby(register.creation, order=frappe.qb.desc)
        .orderby(register.name)
        .offset(start)
        .limit(31)
        .run(as_dict=True)
    )
    action = frappe.qb.DocType(ACTION)
    reminders = (
        frappe.qb.from_(register)
        .join(action)
        .on((action.receipt == register.name) & (action.action == "Deposit reminder"))
        .where(register.state.isin(PENDING[:2]) & (register.method == "Cheque"))
        .where(field_only(register.customer))
        .select(register.name, register.customer, register.cheque_date)
        .orderby(register.cheque_date)
        .run(as_dict=True)
    )
    return dict(
        rows=[
            dict(
                id=r.name,
                customer=r.customer,
                amount=cents(r.amount),
                method=r.method,
                status=r.state,
                due=str(r.cheque_date or ""),
            )
            for r in rows[:30]
        ],
        more=len(rows) > 30,
        reminders=[
            dict(id=r.name, customer=r.customer, due=str(r.cheque_date))
            for r in reminders
        ],
        advances=[
            dict(id=r.name, customer=r.customer, balance=cents(r.unallocated_amount))
            for r in _advances(settings.company)
        ],
    )


@frappe.whitelist(methods=["POST"])
def collection_proof(id: str):
    """A narrowly scoped proof viewer. No private file names or URLs leave the server."""
    authorized(ACCOUNTS)
    receipt = frappe.get_doc("Cheque Register", identity(id))
    require_field_customer(receipt.customer)
    require(receipt.method in ("Bank", "Cheque"))
    files = frappe.get_all(
        "File",
        filters=dict(
            attached_to_doctype="Cheque Register",
            attached_to_name=receipt.name,
            is_private=1,
        ),
        fields=["name", "file_name"],
        order_by="creation asc",
        limit=2,
    )
    images = []
    for file in files:
        require(file.file_name.startswith(("proof-", "reverse-")))
        image = frappe.get_doc("File", file.name)
        require(
            image.is_private
            and image.attached_to_doctype == "Cheque Register"
            and image.attached_to_name == receipt.name
        )
        raw = image.get_content()
        require(
            isinstance(raw, bytes)
            and raw.startswith(b"\xff\xd8")
            and len(raw) <= 6_000_000
        )
        images.append("data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii"))
    require(
        len(images) == (2 if receipt.method == "Cheque" else 1),
        "Review the original evidence",
    )
    return images


@frappe.whitelist(methods=["POST"])
def allocate_advance(id: str, invoice: str, amount: int, expected: int, requestId: str):
    """Apply a receipt's unallocated balance through ERPNext v16 Payment Reconciliation."""
    from erpnext.accounts.utils import reconcile_against_document
    from .api.v1 import _posting_ready

    officer = authorized(ACCOUNTS)
    settings = configuration()
    _posting_ready(settings)
    key = identity(requestId)
    row = _lock_receipt(identity(id))
    require(
        row.agent != officer,
        "An independent accounts officer must reconcile this advance",
    )
    cash = integer(amount, 1, 1_000_000_000)
    expected = integer(expected, cash, 1_000_000_000)
    invoice = text(invoice)
    prior = frappe.db.get_value(
        ACTION,
        key,
        ["receipt", "action", "invoice", "officer", "amount_cents", "balance_cents"],
        as_dict=True,
        for_update=True,
    )
    if prior:
        consistent(
            (
                prior.receipt,
                prior.action,
                prior.invoice,
                prior.officer,
                prior.amount_cents,
                prior.balance_cents,
            )
            == (row.name, "Allocated", invoice, officer, cash, expected - cash),
            "Allocation reference is already in use",
        )
        return {"balance": prior.balance_cents, "reference": row.payment_entry}
    pe = _entry(settings, row)
    remaining = cents(pe.unallocated_amount)
    consistent(expected == remaining, "Advance balance changed. Refresh the register.")
    reserved = reservations(row.customer)
    doc = frappe.get_doc("Sales Invoice", invoice, for_update=True)
    require(
        doc.company == settings.company
        and doc.customer == row.customer
        and doc.docstatus == 1
        and doc.currency == "LKR"
        and not doc.is_return
        and doc.debit_to == pe.paid_from,
        "Select a submitted invoice for the same customer and receivable account",
    )
    due = cents(doc.outstanding_amount)
    consistent(
        cash <= due - reserved.get(doc.name, 0),
        "Invoice balance changed or pending finance review",
    )
    # Same-currency receipts only. All fields other than the validated allocation
    # come directly from locked ERP vouchers, never the browser.
    old_flag = frappe.flags.get("ignore_party_validation")
    try:
        reconcile_against_document(
            [
                frappe._dict(
                    voucher_type="Payment Entry",
                    voucher_no=pe.name,
                    against_voucher_type="Sales Invoice",
                    against_voucher=doc.name,
                    account=pe.paid_from,
                    exchange_rate=1,
                    party_type="Customer",
                    party=row.customer,
                    dr_or_cr="credit_in_account_currency",
                    unreconciled_amount=money(remaining),
                    unadjusted_amount=money(remaining),
                    allocated_amount=money(cash),
                    difference_amount=0,
                    precision=2,
                )
            ]
        )
    finally:
        frappe.flags.ignore_party_validation = old_flag
    balance = cents(
        frappe.db.get_value(
            "Payment Entry", pe.name, "unallocated_amount", for_update=True
        )
    )
    require(
        balance == remaining - cash
        and cents(
            frappe.db.get_value(
                "Sales Invoice", doc.name, "outstanding_amount", for_update=True
            )
        )
        == due - cash,
        "ERPNext allocation differs from the requested amount",
    )
    _audit(
        row,
        "Allocated",
        key=key,
        invoice=doc.name,
        amount_cents=cash,
        balance_cents=balance,
    )
    return {"balance": balance, "reference": pe.name}
