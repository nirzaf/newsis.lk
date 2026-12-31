"""Independent, deterministic expense policy and integer money validation."""
from datetime import date, datetime
from zoneinfo import ZoneInfo
import re

# Technical bounds (15 digits exactly representable in Excel and JS), not a spending cap.
MAX_CENTS = 999_999_999_999_999
MAX_DESCRIPTION = 1000
MAX_RECEIPT = 2_800_000
STATUSES = ("Pending", "Approved", "Rejected")


class ExpenseRuleError(ValueError):
    pass


def require(condition, reason):
    if not condition:
        raise ExpenseRuleError(reason)


def amount(value, optional=False):
    if optional and value in (None, ""):
        return None
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,15}", value):
        value = int(value)
    require(type(value) is int and 0 < value <= MAX_CENTS, "Enter a positive LKR amount with at most two decimal places.")
    return value


def flag(value):
    require(type(value) in (bool, int) and value in (0, 1), "Invalid expense setting.")
    return bool(value)


def parse_policy(row):
    return dict(
        enabled=flag(row.get("enabled")),
        limit=amount(row.get("limit_cents"), optional=True),
        approvalRequired=flag(row.get("approval_required")),
        autoApprove=amount(row.get("auto_approve_cents"), optional=True),
        receiptRequired=flag(row.get("receipt_required")),
        editPending=flag(row.get("edit_pending")),
        resubmitRejected=flag(row.get("resubmit_rejected")),
    )


def outcome(policy, cents, has_receipt):
    require(policy["enabled"], "Expense category is disabled. Select an enabled category.")
    require(not policy["receiptRequired"] or has_receipt, "A receipt is required by current expense policy.")
    if policy["limit"] is not None and cents > policy["limit"]:
        return "Pending", "Exceeds category review limit"
    if not policy["approvalRequired"]:
        return "Approved", "Approval not required by category"
    if policy["autoApprove"] is not None and cents <= policy["autoApprove"]:
        return "Approved", "Within configured automatic approval threshold"
    return "Pending", "Approval required"


def editable(status, policy):
    return (status == "Pending" and policy["editPending"]) or (status == "Rejected" and policy["resubmitRejected"])


def expense_date(value, today=None):
    require(isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value), "Choose a valid expense date.")
    try:
        result = date.fromisoformat(value)
    except ValueError:
        raise ExpenseRuleError("Choose a valid expense date.") from None
    require(result <= (today or datetime.now(ZoneInfo("Asia/Colombo")).date()), "Expense date is in the future.")
    return result.isoformat()


def report_period(start, end):
    first, last = date.fromisoformat(expense_date(start)), date.fromisoformat(expense_date(end))
    require(first <= last and (last - first).days <= 365, "Choose a report period of no more than 366 days.")
    return first.isoformat(), last.isoformat()
