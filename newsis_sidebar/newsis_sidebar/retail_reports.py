"""Channel performance for NEWSIS. Read submitted vouchers without changing ledgers."""

from decimal import Decimal

import frappe
from frappe import _
from frappe.utils import get_first_day, getdate
from pypika.functions import Count, Sum

from newsis_sidebar.commerce import WEB_PARTY
from newsis_sidebar.retail import CHANNELS, GROUP, WHOLESALE_ROLES, access_level


@frappe.whitelist(methods=["GET"])
def performance():
    if access_level() not in ("admin", "accounts"):
        frappe.throw(_("Accounts access required."), frappe.PermissionError)
    company = frappe.db.get_value("Company", {"abbr": "NCH", "default_currency": "LKR"})
    if not company or not frappe.has_permission("Company", doc=company):
        frappe.throw(_("Check company access."), frappe.PermissionError)
    today = getdate()
    start = get_first_day(today)
    summary = {
        k: dict(channel=k, revenue=0, cost=0, entries=0, today=0)
        for k in (*CHANNELS, "Unclassified")
    }
    account = frappe.qb.DocType("Account")
    gl = frappe.qb.DocType("GL Entry")
    # Use signed income/COGS by posting date so cancellations, credit notes and
    # deliveries with an independent stock posting cannot duplicate revenue.
    for dt in ("Sales Invoice", "Delivery Note"):
        voucher = frappe.qb.DocType(dt)
        rows = (
            frappe.qb.from_(gl)
            .join(account)
            .on(account.name == gl.account)
            .join(voucher)
            .on(voucher.name == gl.voucher_no)
            .select(
                voucher.custom_newsis_channel,
                gl.posting_date,
                account.root_type,
                Sum(gl.credit - gl.debit).as_("balance"),
                Count(gl.name).as_("n"),
            )
            .where(
                (gl.company == company)
                & (gl.is_cancelled == 0)
                & (gl.voucher_type == dt)
                & (voucher.docstatus == 1)
                & (gl.posting_date[start:today])
                & (
                    (account.root_type == "Income")
                    | (account.account_type == "Cost of Goods Sold")
                )
            )
            .groupby(voucher.custom_newsis_channel, gl.posting_date, account.root_type)
        ).run(as_dict=True)
        for row in rows:
            part = summary.get(row.custom_newsis_channel, summary["Unclassified"])
            if row.root_type == "Income":
                part["revenue"] += row.balance
                if getdate(row.posting_date) == today:
                    part["today"] += row.balance
            else:
                part["cost"] -= row.balance
                part["entries"] += row.n
    for part in summary.values():
        part["margin"] = part["revenue"] - part["cost"] if part.pop("entries") else None

    order = frappe.qb.DocType("Sales Order")
    customer = frappe.qb.DocType("Customer")
    orders = (
        frappe.qb.from_(order)
        .join(customer)
        .on(customer.name == order.customer)
        .select(
            order.customer,
            Count(order.name).as_("n"),
            Sum(order.grand_total).as_("amount"),
        )
        .where(
            (order.company == company)
            & (order.docstatus == 1)
            & (order.transaction_date[start:today])
            & (order.currency == "LKR")
            & (customer.customer_group == GROUP)
        )
        .groupby(order.customer)
    ).run(as_dict=True)
    count = sum(row.n for row in orders)
    value = sum((Decimal(str(row.amount)) for row in orders), Decimal(0))
    profiles = {"customer_group": GROUP, "name": ["!=", WEB_PARTY]}
    return dict(
        start=start,
        end=today,
        channels=list(summary.values()),
        customers=frappe.db.count("Customer", profiles),
        new_customers=frappe.db.count(
            "Customer", {**profiles, "creation": [">=", start]}
        ),
        repeat_customers=sum(row.n > 1 and row.customer != WEB_PARTY for row in orders),
        orders=count,
        average=(value / count).quantize(Decimal("0.01")) if count else None,
    )


# Only columns also visible in the user's native ERPNext lists.
WHOLESALE = {
    "Customers": (
        "Customer",
        "name",
        ["customer_name", "customer_group", "territory"],
        {},
    ),
    "Distributors": (
        "Customer",
        "name",
        ["customer_name", "territory"],
        {"customer_group": "Distributors"},
    ),
    "Sales representatives": (
        "Sales Person",
        None,
        ["sales_person_name", "enabled"],
        {"is_group": 0},
    ),
    "Orders": (
        "Sales Order",
        "customer",
        ["customer", "status", "transaction_date"],
        {},
    ),
    "Invoices": (
        "Sales Invoice",
        "customer",
        ["customer", "status", "posting_date", "grand_total", "currency"],
        {"is_return": 0},
    ),
    "Collections": (
        "Payment Entry",
        "party",
        [
            "party",
            "status",
            "posting_date",
            "paid_amount",
            "paid_from_account_currency",
        ],
        {"party_type": "Customer", "payment_type": "Receive"},
    ),
    "Outstanding": (
        "Sales Invoice",
        "customer",
        ["customer", "due_date", "outstanding_amount", "currency"],
        {"docstatus": 1, "outstanding_amount": [">", 0]},
    ),
    "Returns": (
        "Sales Invoice",
        "customer",
        ["customer", "status", "posting_date", "grand_total", "currency"],
        {"is_return": 1},
    ),
}


@frappe.whitelist(methods=["GET"])
def wholesale(view: str = "", search: str = "", offset: int = 0):
    if not set(frappe.get_roles()).intersection(WHOLESALE_ROLES):
        frappe.throw(_("Wholesale access required."), frappe.PermissionError)
    views = [
        v for v, (dt, *rest) in WHOLESALE.items() if frappe.has_permission(dt, "read")
    ]
    if not views or (view and view not in views):
        frappe.throw(_("Access denied."), frappe.PermissionError)
    if offset < 0 or len(search) > 120:
        frappe.throw(_("Invalid filter."))
    view = view or views[0]
    dt, party, columns, scope = WHOLESALE[view]
    filters = scope.copy()
    if party:
        # Historical orders have no channel tag. Exclude their verified buyer as well.
        buyers = frappe.get_all(
            "Customer", filters={"customer_group": GROUP}, pluck="name"
        )
        if buyers:
            filters[party] = ["not in", buyers]
    query = {}
    if search.strip():
        for key in (
            "name",
            "customer_name" if dt == "Customer" else party or "sales_person_name",
        ):
            query[key] = ["like", "%" + search.strip() + "%"]
    rows = frappe.get_list(
        dt,
        fields=["name", *columns],
        filters=filters,
        or_filters=query,
        order_by="modified desc",
        start=offset,
        limit=26,
    )
    return dict(
        views=views,
        view=view,
        doctype=dt,
        columns=["name", *columns],
        rows=rows[:25],
        more=len(rows) > 25,
    )
