"""NEWSIS reading defaults for the standard Insights 3.52 workbooks.

Apply only on the dashboard reader (also used by Desk, drills and exports).
No writes to shipped documents, builder previews, user workbooks or ledgers.
"""
import json
from copy import copy

START = "fiscal_year_start(today())"
END = f"date_sub(date_add({START}, 1, 'year'), 1, 'day')"
PREV = f"date_sub({START}, 1, 'year')"
LAST = "date_sub(month_start(today()), 1, 'day')"
ROLLING = "date_sub(month_start(today()), 12, 'month')"
FISCAL = f"{START}, {END}"

# Match only known workbooks and expressions. Preserve comparison series and
# calculate cumulative balances over the whole ledger before filtering months.
PERIOD_QUERIES = {
    "accounts-cash-bank-by-month", "accounts-expense-entries-fiscal-year-to-date",
    "accounts-revenue-gross-margin-by-month", "assets-depreciation-12-months",
    "assets-depreciation-fiscal-year", "attendance-attendance-12-months",
    "attendance-absences-fiscal-year-to-last-month", "attendance-leave-fiscal-year-to-last-month",
    "attendance-absences-by-department-fiscal-year-to-last-month",
    "attendance-leave-by-leave-type-fiscal-year-to-last-month",
    "buying-order-lines-due-fiscal-year-to-date", "buying-purchase-lines-fiscal-year-to-date",
    "buying-purchase-lines-24-months", "expense-claims-approved-claim-lines-fiscal-year",
    "expense-claims-approved-claims-12-months", "expense-claims-approved-claims-fiscal-year",
    "human-resource-joins-fiscal-year-to-date", "human-resource-exits-fiscal-year-to-date",
    "payments-billed-and-collected", "payroll-average-monthly-gross-fiscal-year-to-date",
    "payroll-deductions-by-component-12-months", "payroll-earnings-by-component-12-months",
    "payroll-employees-paid-12-months", "payroll-employees-paid-last-month",
    "payroll-gross-and-net-pay-12-months", "payroll-gross-pay-by-department-fiscal-year-to-date",
    "payroll-gross-pay-fiscal-year-to-date", "payroll-net-pay-fiscal-year-to-date",
    "selling-sales-orders", "selling-sales-order-items", "selling-sales-orders-24-months",
    "stock-receipts-deliveries-12-months", "stock-stock-value-by-month",
    "stock-stock-movement-by-month", "stock-last-12-months", "human-resource-workforce-by-month",
}
# These event queries originally had no period. Open positions, today's
# attendance, balances and outstanding obligations remain point-in-time.
EVENTS = {
    "employee-lifecycle-grievances": "date",
    "employee-lifecycle-onboardings": "boarding_begins_on",
    "employee-lifecycle-promotions": "promotion_date",
    "employee-lifecycle-separations": "boarding_begins_on",
    "employee-lifecycle-trainings": "start_date",
    "employee-lifecycle-transfers": "transfer_date",
    "recruitment-applicants": "applied_on",
    "recruitment-interviews": "scheduled_on",
    "recruitment-offers": "offer_date",
    "recruitment-filled-requisitions": "completed_on",
}


def _rewrite(expr):
    return (expr.replace(f"fiscal_year_start({LAST})", START)
            .replace("date_sub(month_start(today()), 24, 'month')", PREV)
            .replace(ROLLING, START)
            .replace("date_sub(month_start(today()), 1, 'month')", START)
            .replace(LAST, END)
            .replace(f".between({START}, today())", f".between({FISCAL})")
            .replace(f".between({PREV}, today())", f".between({PREV}, {END})")
            .replace(f".between({PREV}, date_sub(today(), 1, 'year'))",
                     f".between({PREV}, date_sub({START}, 1, 'day'))")
            .replace(".between(month_start(today()), today())", f".between({FISCAL})"))


def _expressions(node):
    if isinstance(node, list):
        for item in node:
            _expressions(item)
    elif isinstance(node, dict):
        for key, value in node.items():
            if key == "expression" and isinstance(value, str):
                node[key] = _rewrite(value)
            else:
                _expressions(value)


def _filter(expression):
    return {"type": "filter_group", "logical_operator": "And",
            "filters": [{"expression": {"type": "expression", "expression": expression}}]}


def fiscal_operations(name, ops):
    if name in EVENTS:
        # completed_on is dropped by the final projection.
        pos = -1 if name == "recruitment-filled-requisitions" else len(ops)
        ops.insert(pos, _filter(f"{EVENTS[name]}.between({FISCAL})"))
    elif name in PERIOD_QUERIES:
        _expressions(ops)
        if name in ("stock-last-12-months", "human-resource-workforce-by-month"):
            # The supplied month spine is 1..12. Include this month, but
            # never project today's balances or staff into future months.
            for i, op in enumerate(ops):
                if op.get("new_name") == "period":
                    op["expression"]["expression"] = "month_start(today()) - (months_back - 1).as_interval('M')"
                    ops.insert(i + 1, _filter(f"period >= {START}"))
                    break
    return ops


def fiscal_config(name, config):
    if (config.get("window") or {}).get("span") == "fiscal year to date":
        config["window"]["span"] = "current fiscal year"
    if name.endswith("-this-month") or name == "payroll-employees-paid":
        # A prior-month target cannot be compared with a full year's total.
        for option in config.get("number_column_options", []):
            option.pop("comparison", None)
        if name == "payroll-employees-paid":
            config["number_columns"][0]["measure_name"] = "Employees Paid (This FY)"
    _expressions(config)
    return config


def _dashboard_read(doc):
    import frappe
    command = (frappe.local.form_dict or {}).get("cmd", "")
    return (isinstance(command, str) and command.startswith("insights.api.view.")
            and doc.name and doc.workbook and doc.name.startswith(doc.workbook + "-")
            and frappe.get_cached_value("Insights Workbook", doc.workbook, "is_standard"))


class FiscalQuery:
    def get_builder(self, *args, **kwargs):
        if (self.name not in PERIOD_QUERIES and self.name not in EVENTS) or not _dashboard_read(self):
            return super().get_builder(*args, **kwargs)
        view = copy(self)
        view.operations = json.dumps(fiscal_operations(self.name, json.loads(self.operations)))
        return super(FiscalQuery, view).get_builder(*args, **kwargs)


class FiscalChart:
    def take_dashboard_period(self, adhoc_filters):
        # routed_chart loads a fresh document per request, never a cached one.
        if _dashboard_read(self):
            self.config = json.dumps(fiscal_config(self.name, json.loads(self.config)))
            self.title = self.title.replace("(This Month)", "(This FY)")
        return super().take_dashboard_period(adhoc_filters)
