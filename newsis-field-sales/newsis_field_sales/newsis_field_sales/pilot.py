"""Synthetic fixtures for an isolated NEWSIS pilot. No passwords or invitations."""

import frappe
from frappe.utils import getdate, today, add_days

from .access import insert, require, submit
from .install import REP, MANAGER, ACCOUNTS, STOCK

COMPANY = "NEWSIS Training"
REP_USER = "route1@example.com"
MANAGER_USER = "manager@example.com"
WAREHOUSE = "LORRY 1 DAG - NCH"


def guard():
    require(
        frappe.local.site in ("sales-pilot.local", "sales-test.local")
        and frappe.conf.field_sales_pilot
        and frappe.conf.mute_emails,
        "Only the isolated training site may load fixtures",
    )


def seed():
    guard()
    require(frappe.session.user == "Administrator")
    if frappe.db.exists("Field Sales Route", "Training Route"):
        return "Already seeded"
    require(not frappe.db.count("Company"), "A fresh training site is required")
    from erpnext.setup.setup_wizard.setup_wizard import setup_complete

    date = getdate()
    year = date.year - int(date.month < 4)
    setup_complete(
        frappe._dict(
            country="Sri Lanka",
            currency="LKR",
            company_name=COMPANY,
            company_abbr="NCH",
            chart_of_accounts="Standard",
            domain="Distribution",
            fy_start_date=f"{year}-04-01",
            fy_end_date=f"{year + 1}-03-31",
        )
    )
    system = frappe.get_single("System Settings")
    system.language = "en"
    system.time_zone = "Asia/Colombo"
    system.country = "Sri Lanka"
    system.save()
    if not frappe.db.exists("Gender", "Male"):
        insert("Gender", gender="Male")
    return seed_records()


def seed_records():
    guard()
    require(
        frappe.db.exists("Company", COMPANY)
        and not frappe.db.exists("Field Sales Route", "Training Route")
    )
    for name in (
        "LORRY 1 DAG",
        "LORRY 2 LO",
        "FINISHED GOODS STORES",
        "DAMAGED GOODS STORE",
    ):
        insert(
            "Warehouse",
            company=COMPANY,
            warehouse_name=name,
            parent_warehouse="All Warehouses - NCH",
        )
    for name in ("RETAIL", "WHOLESALE"):
        insert("Price List", price_list_name=name, currency="LKR", selling=1, enabled=1)
    if not frappe.db.exists("UOM", "Pcs"):
        insert("UOM", uom_name="Pcs", symbol="Pcs", enabled=1, must_be_whole_number=1)
    grant_pilot_select()
    for user, name, roles in [
        (REP_USER, "Pilot Seller", [REP]),
        (MANAGER_USER, "Pilot Manager", [MANAGER, ACCOUNTS, STOCK]),
    ]:
        insert(
            "User",
            email=user,
            first_name=name,
            enabled=1,
            send_welcome_email=0,
            roles=[dict(role=role) for role in roles],
        )
    emp = insert(
        "Employee",
        first_name="Pilot Seller",
        company=COMPANY,
        status="Active",
        gender="Male",
        date_of_birth="1990-01-01",
        date_of_joining=today(),
        user_id=REP_USER,
    )
    rep = insert(
        "Sales Person",
        sales_person_name="Pilot Seller",
        parent_sales_person=frappe.db.get_value(
            "Sales Person", {"is_group": 1}, "name"
        ),
        employee=emp.name,
        enabled=1,
        is_group=0,
    )
    insert("Field Sales Route", route_name="Training Route", enabled=1)
    insert(
        "Route Assignment",
        agent=REP_USER,
        employee=emp.name,
        sales_person=rep.name,
        route="Training Route",
        enabled=1,
        target=50000,
    )
    insert("Vehicle Assignment", agent=REP_USER, warehouse=WAREHOUSE, enabled=1)
    company = frappe.get_doc("Company", COMPANY)
    bank = insert(
        "Account",
        company=COMPANY,
        account_name="Training Bank",
        account_type="Bank",
        parent_account="Bank Accounts - NCH",
        is_group=0,
    )
    group = frappe.db.get_value("Customer Group", {"is_group": 0}, "name")
    territory = frappe.db.get_value("Territory", {"is_group": 0}, "name")
    settings = frappe.get_single("Field Sales Settings")
    settings.update(
        dict(
            company=COMPANY,
            vehicle_one=WAREHOUSE,
            vehicle_two="LORRY 2 LO - NCH",
            finished="FINISHED GOODS STORES - NCH",
            damaged="DAMAGED GOODS STORE - NCH",
            price_list="RETAIL",
            customer_group=group,
            territory=territory,
            cash_account=company.default_cash_account,
            bank_account=bank.name,
            enabled=1,
            tolerance=200,
            max_discount_bps=10000,
            free_issue_allowed=1,
        )
    )
    settings.save()
    for i in range(3):
        name = f"Training Shop {i + 1}"
        shop = insert(
            "Customer",
            customer_name=name,
            customer_group=group,
            territory=territory,
            customer_type="Company",
            credit_limits=[dict(company=COMPANY, credit_limit=20000)],
        )
        if i != 2:
            insert(
                "Field Route Stop",
                route="Training Route",
                customer=shop.name,
                shop_name=name,
                phone=f"000000000{i}",
                address="Kandy",
                lat=7.29 + i / 100,
                lng=80.63 + i / 100,
            )
    items = []
    for sku, title, rate in [
        ("N045", "Hair Oil 100 Ml", 450),
        ("N066", "Styling Powder 5 g", 350),
        ("T001", "Blade", 100),
    ]:
        insert(
            "Item",
            item_code=sku,
            item_name=title,
            item_group="Products",
            is_stock_item=1,
            is_sales_item=1,
            stock_uom="Pcs",
            sales_uom="Pcs",
        )
        insert(
            "Item Price",
            item_code=sku,
            uom="Pcs",
            price_list="RETAIL",
            price_list_rate=rate,
            valid_from=add_days(today(), -1),
        )
        items.append(
            dict(item_code=sku, t_warehouse=WAREHOUSE, qty=50, basic_rate=rate / 2)
        )
    submit(
        "Stock Entry", stock_entry_type="Material Receipt", company=COMPANY, items=items
    )
    training_catalogue()
    return "Training data ready"


def grant_pilot_select():
    """Minimal standard links required by ERPNext financial controllers on the training site."""
    from frappe.permissions import add_permission

    guard()
    for role in (REP, ACCOUNTS, STOCK, MANAGER):
        for dt in ("Account", "Warehouse", "Company", "Item", "Price List"):
            if not frappe.db.exists("Custom DocPerm", dict(parent=dt, role=role)):
                add_permission(dt, role, ptype="select")
        if role in (STOCK, MANAGER):
            continue
        for dt in ("Customer", "Sales Invoice"):
            if not frappe.db.exists("Custom DocPerm", dict(parent=dt, role=role)):
                add_permission(dt, role, ptype="read")


def enable_training_prices():
    """Explicit opt-in on the synthetic site only. Never change an operating company."""
    guard()
    require(frappe.session.user == "Administrator")
    settings = frappe.get_single("Field Sales Settings")
    require(settings.company == COMPANY and frappe.db.count("Company") == 1)
    settings.update(dict(max_discount_bps=10000, free_issue_allowed=1))
    settings.save()
    return {
        "maxDiscountBps": settings.max_discount_bps,
        "freeIssueAllowed": bool(settings.free_issue_allowed),
    }


def training_catalogue():
    """Add two synthetic products without a vehicle allocation on a training site."""
    guard()
    require(
        frappe.session.user == "Administrator"
        and frappe.db.count("Company") == 1
        and frappe.db.exists("Company", COMPANY)
    )
    for sku, title, rate in (
        ("TRAIN-004", "Training Herbal Shampoo", 320),
        ("TRAIN-005", "Training Sample", 0),
    ):
        if frappe.db.exists("Item", sku):
            continue
        insert(
            "Item",
            item_code=sku,
            item_name=title,
            item_group="Products",
            is_stock_item=1,
            is_sales_item=1,
            stock_uom="Pcs",
            sales_uom="Pcs",
        )
        if rate:
            insert(
                "Item Price",
                item_code=sku,
                uom="Pcs",
                price_list="RETAIL",
                price_list_rate=rate,
                valid_from=add_days(today(), -1),
            )


BOTTLES = (
    # Item code, size in ml, base return value in LKR. Synthetic training values only.
    ("PKG-BTL-005", 5, 2),
    ("PKG-BTL-010", 10, 3),
    ("PKG-BTL-060", 60, 8),
    ("PKG-BTL-100", 100, 12),
    ("PKG-BTL-200", 200, 18),
)
BOTTLE_WAREHOUSES = (
    "LORRY 1 DAG EMPTIES",
    "LORRY 2 LO EMPTIES",
    "BOTTLES IN TRANSIT",
    "BOTTLE STORE AWAITING INSPECTION",
    "BOTTLE STORE",
    "REJECTED BOTTLES",
)


def seed_bottles():
    """Bottle return master data for the training site only. Safe to call repeatedly."""
    guard()
    require(frappe.db.exists("Company", COMPANY) and frappe.db.count("Company") == 1)
    for name in BOTTLE_WAREHOUSES:
        if not frappe.db.exists("Warehouse", f"{name} - NCH"):
            insert("Warehouse", company=COMPANY, warehouse_name=name, parent_warehouse="All Warehouses - NCH")
    if not frappe.db.exists("Item Group", "Packaging"):
        insert("Item Group", item_group_name="Packaging", parent_item_group="All Item Groups", is_group=0)
    for sku, size, value in BOTTLES:
        if not frappe.db.exists("Item", sku):
            insert(
                "Item",
                item_code=sku,
                item_name=f"Empty Bottle {size} ml",
                item_group="Packaging",
                is_stock_item=1,
                is_sales_item=0,
                is_purchase_item=1,
                stock_uom="Pcs",
            )
        if not frappe.db.exists("Bottle Type", sku):
            insert("Bottle Type", item_code=sku, bottle_size_ml=size, base_value=value, enabled=1)
    account = "Bottle Return Credit - NCH"
    if not frappe.db.exists("Account", account):
        parent = frappe.db.get_value(
            "Account", dict(company=COMPANY, root_type="Expense", is_group=1, parent_account=["is", "set"]), "name"
        )
        insert(
            "Account",
            company=COMPANY,
            account_name="Bottle Return Credit",
            parent_account=parent,
            root_type="Expense",
            is_group=0,
        )
    company = frappe.get_doc("Company", COMPANY)
    config = frappe.get_single("Bottle Return Settings")
    config.update(
        dict(
            enabled=1,
            transit_warehouse="BOTTLES IN TRANSIT - NCH",
            quarantine_warehouse="BOTTLE STORE AWAITING INSPECTION - NCH",
            bottle_store="BOTTLE STORE - NCH",
            rejected_warehouse="REJECTED BOTTLES - NCH",
            credit_account=account,
            adjustment_account=company.stock_adjustment_account,
            cost_center=company.cost_center,
            valuation_mode="Zero",
        )
    )
    config.set(
        "vehicles",
        [
            dict(vehicle=WAREHOUSE, empties_warehouse="LORRY 1 DAG EMPTIES - NCH"),
            dict(vehicle="LORRY 2 LO - NCH", empties_warehouse="LORRY 2 LO EMPTIES - NCH"),
        ],
    )
    config.save()
    return "Bottle returns ready"
