"""Pure bottle return rules. No Frappe imports so the arithmetic is testable anywhere.

Money is integer LKR cents and bottle counts are whole units, as everywhere in Field Sales.
"""

import re

MAX_LINES = 20
MAX_QTY = 100_000
# LKR 100,000 per bottle. A typo guard, not a price rule.
MAX_VALUE = 10_000_000
REASON_LIMIT = 140
CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,139}")
# Stock Entry purposes that consume or issue packaging material.
ISSUE_PURPOSES = frozenset(
    {
        "Material Issue",
        "Material Transfer",
        "Material Transfer for Manufacture",
        "Material Consumption for Manufacture",
        "Manufacture",
        "Repack",
        "Send to Subcontractor",
        "Disassemble",
    }
)


class BottleRuleError(ValueError):
    """A request that breaks a bottle return rule. Callers translate it to a Frappe error."""


def _check(condition, message):
    if not condition:
        raise BottleRuleError(message)


def _whole(value, minimum, maximum, message):
    _check(type(value) is int and minimum <= value <= maximum, message)
    return value


def _code(value):
    _check(isinstance(value, str) and CODE.fullmatch(value), "Check the bottle type")
    return value


def parse_returns(raw, types, invoice_total):
    """Validate bottle return rows from a sale and compute the credit.

    ``types`` maps an enabled bottle item code to its master record with an integer
    ``baseValue`` in cents. The device sends the base value it displayed. The master
    value at posting is recorded beside it so an offline override stays auditable even
    if the master changed meanwhile. An edited value never writes back to the master.
    """
    _check(isinstance(raw, list) and 1 <= len(raw) <= MAX_LINES, "Enter 1 to 20 bottle sizes")
    _check(type(invoice_total) is int and invoice_total >= 0, "Invalid invoice total")
    seen = set()
    lines = []
    total = 0
    for row in raw:
        _check(isinstance(row, dict), "Check the bottle return rows")
        _check(set(row) <= {"sku", "qty", "baseValue", "value", "reason"}, "Check the bottle return rows")
        sku = _code(row.get("sku"))
        _check(sku in types, "Bottle type is not enabled for returns")
        _check(sku not in seen, "Enter each bottle size once")
        seen.add(sku)
        qty = _whole(row.get("qty"), 1, MAX_QTY, "Enter a whole number of bottles")
        base = _whole(row.get("baseValue"), 0, MAX_VALUE, "Check the base return value")
        value = _whole(row.get("value"), 0, MAX_VALUE, "Check the return value")
        reason = row.get("reason", "")
        _check(
            isinstance(reason, str) and len(reason) <= REASON_LIMIT and "\x00" not in reason,
            "Keep the override reason within 140 characters",
        )
        master = types[sku]["baseValue"]
        credit = qty * value
        total += credit
        lines.append(
            dict(
                sku=sku,
                qty=qty,
                baseValue=base,
                masterValue=master,
                value=value,
                difference=value - base,
                credit=credit,
                reason=reason.strip(),
            )
        )
    _check(total <= invoice_total, "Bottle return credit cannot exceed the invoice total")
    return lines, total


def summary(gross, credit):
    """Invoice gross, bottle credit and net amount payable, all in cents."""
    _check(type(gross) is int and type(credit) is int and 0 <= credit <= gross, "Invalid bottle credit")
    return dict(gross=gross, bottleCredit=credit, net=gross - credit)


def dispatch_lines(raw, types, available):
    """Lines a representative sends from the vehicle to the factory Bottle Store."""
    _check(isinstance(raw, list) and 1 <= len(raw) <= MAX_LINES, "Select 1 to 20 bottle sizes")
    counts = {}
    for row in raw:
        _check(isinstance(row, dict) and set(row) == {"sku", "qty"}, "Check the transfer rows")
        sku = _code(row["sku"])
        _check(sku in types, "Bottle type is not enabled for returns")
        _check(sku not in counts, "Enter each bottle size once")
        qty = _whole(row["qty"], 1, MAX_QTY, "Enter a whole number of bottles")
        _check(qty <= available.get(sku, 0), "Not enough empty bottles in the vehicle")
        counts[sku] = qty
    return counts


def receipt(sent, received, allowed):
    """Compare the storekeeper's physical count with the quantities sent.

    Only the accepted quantity (the smaller of the two) enters the store from transit.
    A shortage is what was sent but not found. An excess is what was found but not sent.
    """
    _check(isinstance(received, dict) and received, "Enter the counted quantities")
    _check(all(sku in allowed for sku in received), "Bottle type is not enabled for returns")
    _check(all(sku in received for sku in sent), "Count every bottle size on the transfer")
    rows = {}
    for sku in sorted(set(sent) | set(received)):
        got = _whole(received.get(sku, 0), 0, MAX_QTY, "Enter whole counted quantities")
        out = sent.get(sku, 0)
        rows[sku] = dict(
            sent=out,
            received=got,
            accepted=min(out, got),
            shortage=max(0, out - got),
            excess=max(0, got - out),
        )
    _check(any(r["received"] or r["sent"] for r in rows.values()), "Enter the counted quantities")
    return rows


def inspection(available, decisions, allowed):
    """Split bottles awaiting inspection into approved and rejected quantities."""
    _check(isinstance(decisions, dict) and decisions, "Enter the inspected quantities")
    rows = {}
    for sku, decision in sorted(decisions.items()):
        _check(sku in allowed, "Bottle type is not enabled for returns")
        _check(isinstance(decision, dict) and set(decision) <= {"approved", "rejected"}, "Check the inspection rows")
        approved = _whole(decision.get("approved", 0), 0, MAX_QTY, "Enter whole approved quantities")
        rejected = _whole(decision.get("rejected", 0), 0, MAX_QTY, "Enter whole rejected quantities")
        _check(approved + rejected > 0, "Enter an approved or rejected quantity")
        _check(
            approved + rejected <= available.get(sku, 0),
            "Inspected quantity exceeds bottles awaiting inspection",
        )
        rows[sku] = dict(approved=approved, rejected=rejected)
    return rows


def blocked_issues(purpose, rows, bottle_codes, controlled):
    """Rows that would move bottle stock out of a controlled location.

    Controlled locations are the vehicle empties, transit and awaiting-inspection
    warehouses. Only the bottle workflow itself may move stock out of them, so an
    uninspected bottle can never reach manufacturing or another warehouse.
    """
    if purpose not in ISSUE_PURPOSES:
        return []
    return [
        (code, source)
        for code, source in rows
        if code in bottle_codes and source and source in controlled
    ]


def reversal_allowed(state):
    _check(state in ("Posted", "Reversed"), "Unknown bottle return state")
    return state == "Posted"
