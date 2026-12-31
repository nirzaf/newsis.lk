"""Separate expense ledger. No stock, invoice, collection or accounting writes."""
import base64
import hashlib
import json
from collections import defaultdict

import frappe
from .access import authorized, configuration, device_id, identity, require, text, photo
from .install import REP, MANAGER, ACCOUNTS
from . import expense_rules as rules

SETTINGS = "Field Expense Settings"
CATEGORY = "Field Expense Category"
EXPENSE = "Field Expense"
REVISION = "Field Expense Revision"
FIELDS = ["name", "agent", "sales_person", "category", "category_label", "expense_date",
          "amount_cents", "description", "status", "revision", "receipt_revision", "reason"]


def policy_call(fn, *args):
    try:
        return fn(*args)
    except rules.ExpenseRuleError as exc:
        raise frappe.ValidationError(str(exc)) from None


def settings():
    if not all(frappe.db.exists("DocType", dt) for dt in (SETTINGS, CATEGORY, EXPENSE, REVISION)):
        return None
    return frappe.get_single(SETTINGS)


def enabled():
    result = settings()
    require(result and result.enabled, "Expense management is not enabled.")
    return result


class ExpenseNewEntriesPaused(frappe.ValidationError):
    """An unaccepted original is held; acknowledged replay and reviews remain available."""
    http_status_code = 423


def new_entries_open(lock=False):
    # Serialize a new-record decision with an administrator's actual Single
    # setting write. A request already committed before the pause is replayable;
    # every unaccepted creation after it observes the locked persisted flag.
    values = frappe.db.sql(
        "SELECT value FROM tabSingles WHERE doctype=%s AND field=%s" + (" FOR UPDATE" if lock else ""),
        (SETTINGS, "pause_new_entries"),
    )
    return len(values) == 1 and str(values[0][0]) == "0"


def require_new_entry_open():
    if not new_entries_open(lock=True):
        raise ExpenseNewEntriesPaused("New expenses are paused. Keep the original saved expense for review.")


def representative(device):
    user = authorized(REP)
    key = device_id(device)
    mobile = frappe.db.get_value("Registered Mobile Device", key, ["name", "agent", "state"], as_dict=True)
    if not mobile or mobile.name != key or mobile.agent != user or mobile.state != "Active":
        raise frappe.PermissionError("Approved device required.")
    config = configuration()
    assignment = frappe.db.get_value("Route Assignment", user, ["employee", "sales_person", "enabled"], as_dict=True)
    if not assignment or not assignment.enabled or not frappe.db.exists(
        "Employee", dict(name=assignment.employee, user_id=user, company=config.company, status="Active")
    ) or not frappe.db.exists("Sales Person", dict(name=assignment.sales_person, employee=assignment.employee, enabled=1, is_group=0)):
        raise frappe.PermissionError("Active representative mapping required.")
    return user, assignment.sales_person, config.company


def desk_user():
    return authorized(MANAGER, ACCOUNTS)


def approval_authority(user, config):
    roles = set(frappe.get_roles(user))
    if REP in roles:
        return False
    return bool((config.manager_approval and (user == "Administrator" or roles.intersection({MANAGER, "Sales Manager"}))) or
                (config.accounts_approval and (user == "Administrator" or ACCOUNTS in roles)))


def category_view(doc):
    return dict(id=doc.name, label=doc.category_name, **policy_call(rules.parse_policy, doc.as_dict()))


def categories():
    return [category_view(frappe.get_doc(CATEGORY, name)) for name in frappe.get_all(CATEGORY, pluck="name", order_by="category_name asc")]


def write_expense(doc, existing=False):
    doc.flags.newsis_expense_command = True
    return doc.save(ignore_permissions=True) if existing else doc.insert(ignore_permissions=True)


def revision_record(**fields):
    return write_expense(frappe.get_doc(doctype=REVISION, **fields))


def view(doc):
    return dict(id=doc.name, agent=doc.agent, salesperson=doc.sales_person, category=doc.category,
                categoryLabel=doc.category_label, date=str(doc.expense_date), amount=policy_call(rules.amount, doc.amount_cents),
                description=doc.description, status=doc.status, revision=doc.revision,
                hasReceipt=bool(doc.receipt_revision), reason=doc.reason or "")


def rows(company, filters):
    return frappe.get_all(EXPENSE, filters=dict(company=company, **filters), fields=FIELDS, order_by="expense_date desc, creation desc, name desc", limit_page_length=10001)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def replay(mutation, owner, expense, request_hash):
    saved = frappe.db.get_value(REVISION, mutation, ["actor", "expense", "request_digest"], as_dict=True, for_update=True)
    if not saved:
        return None
    require(saved.actor == owner and saved.expense == expense and saved.request_digest == request_hash,
            "Operation identifier already used. Keep the original record.")
    return dict(mutationId=mutation, expense=view(frappe.get_doc(EXPENSE, expense)))


@frappe.whitelist(methods=["GET"])
def expense_snapshot(deviceId: str):
    user, _, company = representative(deviceId)
    config = settings()
    if not config:
        return dict(enabled=False, newEntriesAllowed=False, categories=[], expenses=[])
    # Disabled modules still show history and never silently erase a local backlog.
    data = rows(company, dict(agent=user))
    require(len(data) <= 10000, "Expense history exceeds the current download limit. Contact support.")
    return dict(enabled=bool(config.enabled), newEntriesAllowed=bool(config.enabled and new_entries_open()),
                categories=categories() if config.enabled else [],
                expenses=[view(row) for row in data])


@frappe.whitelist(methods=["POST"])
def expense_submit(deviceId: str, entry: dict):
    user, person, company = representative(deviceId)
    require(isinstance(entry, dict), "Invalid expense entry.")
    permitted = {"id", "mutationId", "revision", "category", "date", "amount", "description", "receipt"}
    require(set(entry) <= permitted, "Invalid expense fields.")
    expense = identity(entry.get("id"))
    mutation = identity(entry.get("mutationId"))
    revision = entry.get("revision")
    require(type(revision) is int and 0 <= revision < 1000000, "Invalid expense revision.")
    cents = policy_call(rules.amount, entry.get("amount"))
    description = text(entry.get("description"), rules.MAX_DESCRIPTION)
    category = text(entry.get("category"), 140)
    day = policy_call(rules.expense_date, entry.get("date"))
    image = entry.get("receipt")
    require(image is None or isinstance(image, str) and len(image) < rules.MAX_RECEIPT, "Invalid receipt.")
    request_hash = digest(dict(entry))
    # First confirm stored operations even if policy is subsequently disabled or changed.
    require(settings(), "Expense schema unavailable.")
    prior = replay(mutation, user, expense, request_hash)
    if prior:
        return prior
    enabled()
    # Existing record is locked during correction and revision creation; a racing initial insert
    # is protected by the DocType primary key. A lost acknowledgement retries the same ID.
    existing = frappe.db.get_value(EXPENSE, expense, "name", for_update=True)
    if existing:
        doc = frappe.get_doc(EXPENSE, expense, for_update=True)
        if doc.agent != user or doc.company != company:
            raise frappe.PermissionError("Expense access denied.")
        prior = replay(mutation, user, expense, request_hash)
        if prior:
            return prior
        require(revision == doc.revision, "Expense changed. Refresh and review the latest record.")
        old_policy = policy_call(rules.parse_policy, frappe.get_doc(CATEGORY, doc.category).as_dict())
        require(rules.editable(doc.status, old_policy), "Current expense status or policy does not permit editing.")
    else:
        require(revision == 0, "Original expense not found.")
        require_new_entry_open()
        doc = frappe.get_doc(doctype=EXPENSE, expense_id=expense, agent=user, sales_person=person, company=company)
    cat = frappe.get_doc(CATEGORY, category)
    policy = policy_call(rules.parse_policy, cat.as_dict())
    # A correction can retain the previous receipt; a new image creates immutable evidence.
    has_receipt = bool(image or doc.get("receipt_revision"))
    status, reason = policy_call(rules.outcome, policy, cents, has_receipt)
    doc.update(dict(category=cat.name, category_label=cat.category_name, expense_date=day,
                    amount_cents=str(cents), description=description, status=status, revision=revision + 1, reason=reason))
    if image:
        doc.receipt_revision = mutation
    write_expense(doc, bool(existing))
    audit = revision_record(mutation_id=mutation, expense=doc.name, actor=user,
                   operation="Corrected" if existing else "Submitted", request_digest=request_hash,
                   revision=doc.revision, snapshot=json.dumps(dict(expense=view(doc), policy=policy), sort_keys=True))
    if image:
        file = photo(image, audit, "expense-receipt")
        audit.receipt_file = file.name
        write_expense(audit, True)
    return dict(mutationId=mutation, expense=view(doc))


@frappe.whitelist(methods=["GET"])
def expense_admin():
    user = desk_user()
    config = settings()
    if not config:
        return dict(available=False, enabled=False, newEntriesAllowed=False, canApprove=False, categories=[])
    return dict(available=True, enabled=bool(config.enabled), newEntriesAllowed=bool(config.enabled and new_entries_open()),
                canApprove=approval_authority(user, config), categories=categories())


@frappe.whitelist(methods=["POST"])
def expense_decide(expenseId: str, mutationId: str, revision: int, decision: str, reason: str):
    user = desk_user()
    expense, mutation = identity(expenseId), identity(mutationId)
    config = enabled()
    if not approval_authority(user, config):
        raise frappe.PermissionError("Expense approval permission required.")
    require(decision in ("Approved", "Rejected") and type(revision) is int, "Invalid expense decision.")
    reason = text(reason, rules.MAX_DESCRIPTION, optional=decision == "Approved")
    req = digest(dict(expense=expense, revision=revision, decision=decision, reason=reason))
    doc = frappe.get_doc(EXPENSE, expense, for_update=True)
    if doc.company != configuration().company or doc.agent == user:
        raise frappe.PermissionError("Self-approval or cross-company decisions are not allowed.")
    prior = replay(mutation, user, expense, req)
    if prior:
        return prior
    require(doc.status == "Pending" and revision == doc.revision, "Expense changed or has already been decided. Refresh.")
    doc.update(dict(status=decision, reason=reason or "Approved by authorised reviewer", revision=doc.revision + 1))
    write_expense(doc, True)
    revision_record(mutation_id=mutation, expense=doc.name, actor=user, operation=decision,
           request_digest=req, revision=doc.revision, snapshot=json.dumps(view(doc), sort_keys=True))
    return dict(mutationId=mutation, expense=view(doc))


@frappe.whitelist(methods=["GET"])
def expense_receipt(expenseId: str, deviceId: str = ""):
    expense = identity(expenseId)
    if deviceId:
        user, _, company = representative(deviceId)
    else:
        user, company = desk_user(), configuration().company
    require(settings(), "Expense schema unavailable.")
    doc = frappe.get_doc(EXPENSE, expense)
    if doc.company != company or (deviceId and doc.agent != user):
        raise frappe.PermissionError("Expense receipt access denied.")
    require(doc.receipt_revision, "No receipt attached.")
    audit = frappe.get_doc(REVISION, doc.receipt_revision)
    require(audit.expense == expense and audit.receipt_file, "Receipt unavailable.")
    file = frappe.get_doc("File", audit.receipt_file)
    require(file.is_private and file.attached_to_doctype == REVISION and file.attached_to_name == audit.name,
            "Receipt is not private or attachment scope differs.")
    content = file.get_content()
    require(isinstance(content, bytes) and len(content) < rules.MAX_RECEIPT, "Receipt unavailable.")
    return dict(id=expense, data="data:image/jpeg;base64," + base64.b64encode(content).decode())


def report_data(start, end, agent="", category="", status=""):
    desk_user()
    require(settings(), "Expense schema unavailable.")
    start, end = policy_call(rules.report_period, start, end)
    filters = dict(expense_date=["between", [start, end]])
    if agent:
        filters["agent"] = text(agent)
    if category:
        filters["category"] = text(category)
    if status:
        require(status in rules.STATUSES, "Invalid expense status.")
        filters["status"] = status
    data = rows(configuration().company, filters)
    require(len(data) <= 10000, "Narrow report range; no partial totals are exported.")
    entries = [view(row) for row in data]
    dimensions = {}
    labels = {c["id"]: c["label"] for c in categories()}
    for label, key in (("Daily", lambda r: r["date"]), ("Monthly", lambda r: r["date"][:7]),
                       ("Representative", lambda r: r["agent"]), ("Category", lambda r: r["category"]),
                       ("Status", lambda r: r["status"])):
        group = defaultdict(lambda: [0, 0])
        for row in entries:
            item = group[key(row)]
            item[0] += 1
            item[1] += row["amount"]
        dimensions[label] = [dict(label=labels.get(name, name) if label == "Category" else name, count=values[0], cents=str(values[1])) for name, values in sorted(group.items())]
    return dict(start=start, end=end, entries=entries, totals=dimensions,
                totalCents=str(sum(r["amount"] for r in entries)))


@frappe.whitelist(methods=["GET"])
def expense_report(start: str, end: str, agent: str = "", category: str = "", status: str = ""):
    return report_data(start, end, agent, category, status)


@frappe.whitelist(methods=["GET"])
def expense_export(start: str, end: str, agent: str = "", category: str = "", status: str = ""):
    from io import BytesIO
    import xlsxwriter
    report = report_data(start, end, agent, category, status)
    output = BytesIO()
    with xlsxwriter.Workbook(output, {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False}) as book:
        def lkr(cents):
            # String preserves exact totals even beyond Excel's 15 significant digits.
            value = int(cents)
            return f"{value // 100}.{value % 100:02d}"
        sheet = book.add_worksheet("Expenses")
        sheet.write_row(0, 0, ["Date", "Representative", "Category", "Amount LKR", "Description", "Status", "Reason", "ID"])
        for i, row in enumerate(report["entries"], 1):
            sheet.write_row(i, 0, [row["date"], row["agent"], row["categoryLabel"], lkr(row["amount"]),
                                  row["description"], row["status"], row["reason"], row["id"]])
        sheet.freeze_panes(1, 0)
        sheet.autofilter(0, 0, len(report["entries"]), 7)
        for name, totals in report["totals"].items():
            page = book.add_worksheet(name)
            page.write_row(0, 0, [name, "Count", "Amount LKR (exact)"])
            for index, item in enumerate(totals, 1):
                page.write_row(index, 0, [item["label"], item["count"], lkr(item["cents"])])
    return dict(filename="newsis-expenses.xlsx", data=base64.b64encode(output.getvalue()).decode())
