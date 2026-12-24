"""Validated collection lines. Nothing in a device payload selects a ledger account."""

from datetime import date
import re
from uuid import UUID, uuid5

import frappe

from .access import insert, integer, money, photo, require, text
from .policy import card_mapping, choices, config


def destination(settings, method):
    if method == "Card":
        mapping = card_mapping(settings.company)
        require(mapping, "Card collection mode or company account not approved")
        return mapping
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


def terminal_reference(value):
    require(
        isinstance(value, str)
        and re.fullmatch(r"[A-Za-z0-9_-]{1,12}", value)
        and re.search(r"[A-Za-z0-9]", value)
        and not (len(value) == 12 and value.isdigit()),
        "Use only the terminal transaction reference",
    )
    return value


def _details(settings, line, legacy):
    method = line["method"]
    fields = set(line) - {"amount", "method"}
    if method == "Cash":
        require(not fields)
        return {}
    mode, _ = destination(settings, method)
    if method == "Card":
        require(fields == {"referenceNo"}, "Only a terminal reference is permitted")
        number = terminal_reference(line["referenceNo"])
        # Serialize two devices presenting the same terminal reference.
        require(frappe.db.get_value("Mode of Payment", mode, "name", for_update=True))
        duplicate = dict(method="Card", cheque_no=number)
        details = dict(cheque_no=number)
    else:
        if legacy:
            # Pre-master outbox records have only a bank label. They still need office review.
            require(
                fields
                <= {"bank", "branch", "chequeDate", "chequeNo", "photo", "backPhoto"}
            )
            bank = text(line.get("bank"))
            if frappe.db.exists("Bank", {}):
                require(
                    frappe.db.get_value("Bank", {"name": bank}, "name", for_update=True)
                    == bank,
                    "Review the recorded bank against the master list",
                )
        else:
            bank = text(line.get("bankId"))
            require(
                frappe.db.get_value("Bank", {"name": bank}, "name", for_update=True)
                == bank,
                "Choose a bank from the current master list",
            )
        details = dict(bank=bank)
        if method == "Bank":
            if legacy:
                return details
            require(fields == {"bankId", "photo", "referenceNo"})
            details["cheque_no"] = text(line["referenceNo"], 40)
            duplicate = dict(method="Bank", bank=bank, cheque_no=details["cheque_no"])
        else:
            if not legacy:
                require(
                    fields
                    == {
                        "bankId",
                        "branch",
                        "chequeDate",
                        "chequeNo",
                        "photo",
                        "backPhoto",
                    }
                )
            raw = text(line.get("chequeDate"), 10)
            try:
                issued = date.fromisoformat(raw)
            except ValueError:
                require(False, "Invalid cheque date")
            require(issued.isoformat() == raw, "Invalid cheque date")
            details.update(
                branch=text(line.get("branch")),
                cheque_no=text(line.get("chequeNo")),
                cheque_date=issued,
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


def prepare(settings, payload, *, checkout=False):
    """Validate every line before posting. Never extend credit against uncleared evidence."""
    cash = payload["cash"] if checkout else 0
    split = not checkout and payload.get("method") == "Split"
    if checkout and "payments" not in payload:
        return []
    legacy = False
    if checkout or split:
        if split:
            require(
                set(payload)
                == {"customerId", "amount", "method", "payments", "allocations"}
            )
        lines = payload.get("payments")
        require(isinstance(lines, list) and (1 if checkout else 2) <= len(lines) <= 4)
    else:
        require("payments" not in payload)
        line = {
            k: v for k, v in payload.items() if k not in ("customerId", "allocations")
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
            method in ("Cash", "Bank", "Cheque", "Card") and method not in seen,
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
        result.append((line, value, _details(settings, line, legacy)))
    amount = sum(part for _, part, _ in result)
    if checkout:
        require(cash + amount <= payload["total"], "Payments exceed invoice total")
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
