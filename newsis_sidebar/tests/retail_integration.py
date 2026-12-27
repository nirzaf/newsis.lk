"""Run on a disposable seeded sales-test.local with commerce and retail setup installed."""

from unittest.mock import patch

import frappe
from frappe.desk.search import search_link, search_widget
from frappe.tests.classes.context_managers import set_user

from newsis_sidebar import (
    commerce,
    retail,
    retail_dashboard,
    retail_finance,
    retail_reports,
)


def check_search(buyer, order):
    """Privileged users find website profiles only in the dedicated search."""
    shop = frappe.db.get_value("Customer", {"customer_name": "Training Shop 1"})
    assert shop
    linked = frappe.get_all(
        "Dynamic Link",
        filters={
            "link_doctype": "Customer",
            "link_name": buyer.name,
            "parenttype": ["in", ["Address", "Contact"]],
        },
        fields=["parenttype", "parent"],
    )
    assert {link.parenttype for link in linked} == {"Address", "Contact"}
    with patch.dict(frappe.form_dict, cmd="frappe.desk.search.search_link"):
        for query in (None, "erpnext.controllers.queries.party_query"):
            assert not search_link("Customer", buyer.name, query=query)
            assert shop in {
                r["value"] for r in search_link("Customer", shop, query=query)
            }
        frappe.form_dict.cmd = "frappe.desk.search.search_widget"
        assert not search_widget("Customer", buyer.name)
        frappe.form_dict.cmd = "frappe.desk.reportview.get"
        assert frappe.get_list(
            "Customer", filters={"name": ["in", [buyer.name, shop]]}, pluck="name"
        ) == [shop]
        for link in linked:
            assert not frappe.get_list(link.parenttype, filters={"name": link.parent})
        assert frappe.get_list("Sales Order", filters={"name": order})
    # Keep the real filtering and hook resolution. Full-text indexes only see
    # committed rows, while this fixture must roll back every new voucher.
    search = frappe.get_attr(
        frappe.override_whitelisted_method("frappe.utils.global_search.search")
    )
    trade = frappe._dict(doctype="Customer", name=shop)
    unrelated = frappe._dict(doctype="Item", name="N045")
    matches = [
        frappe._dict(doctype="Customer", name=buyer.name),
        *(frappe._dict(doctype=link.parenttype, name=link.parent) for link in linked),
        trade,
        frappe._dict(doctype="Sales Order", name=order),
        unrelated,
    ]
    with patch("frappe.utils.global_search.search", return_value=matches):
        assert search("integration") == [trade, unrelated]
    assert frappe.has_permission("Customer", doc=buyer.name)
    assert frappe.get_list("Customer", filters={"name": buyer.name}, pluck="name")
    result = retail_dashboard.get_dashboard(
        view="customers", search=buyer.customer_name
    )
    assert result["count"] == 1


def check():
    assert (
        frappe.local.site == "sales-test.local"
        and frappe.conf.mute_emails
        and frappe.conf.field_sales_pilot
    )
    assert frappe.session.user == "Administrator"
    before = {
        dt: frappe.db.count(dt)
        for dt in (*retail.DOCUMENTS, "Stock Ledger Entry", "GL Entry")
    }
    customer = dict(
        id="cus_integration",
        email="retail-test@example.com",
        first_name="Retail integration",
    )
    order = dict(
        id="order_integration",
        display_id=923,
        customer_id=customer["id"],
        currency_code="lkr",
        status="pending",
        payment_status="authorized",
        fulfillment_status="not_fulfilled",
        email=customer["email"],
        shipping_address=dict(
            first_name="Retail",
            city="Kandy",
            country_code="lk",
            address_1="Training",
            metadata=dict(district="Kandy"),
        ),
        shipping_total=0,
        items=[
            dict(id="li", variant_sku="N045", quantity=2, total=200, unit_price=100)
        ],
        total=200,
        fulfillments=[],
        payment_collections=[
            dict(
                payments=[
                    dict(
                        id="pay_integration",
                        amount=200,
                        currency_code="lkr",
                        provider_id="pp_system_default",
                        captures=[],
                    )
                ]
            )
        ],
    )
    try:
        for _ in range(2):
            buyer = commerce.customer(customer)
            commerce.payment_events(order)
            commerce.sync_order(order, [])
            commerce.reconcile_finance(order, True, True, False)
        assert buyer.customer_group == retail.GROUP
        assert frappe.db.count("Customer") == before["Customer"] + 1
        assert frappe.db.count("Sales Order") == before["Sales Order"] + 1
        so = commerce.lookup("order-" + order["id"]).target
        assert frappe.db.get_value("Sales Order", so, retail.CHANNEL) == "Website"
        check_search(buyer, so)
        assert not retail_reports.wholesale("Customers", "Retail integration")["rows"]
        assert not retail_reports.wholesale("Orders", so)["rows"]
        page = retail_dashboard.get_dashboard(
            search=so, district="Kandy", product="N045"
        )
        assert page["count"] == 1 and page["metrics"]["collected"] == 0
        for action, ref, amount, method in [
            ("Collect", "COD-TEST", "200", "COD"),
            ("Fee", "FEE-TEST", "15", ""),
            ("Courier settlement", "SET-TEST", "185", ""),
        ]:
            for _ in range(2):
                retail_finance.record(
                    order["id"], action, ref, amount=amount, method=method
                )
        balance = retail_finance.summary([order["id"]])[order["id"]]
        assert (
            balance["status"] == "Settled"
            and balance["collected"] == 200
            and balance["courier_due"] == 0
        )
        for dt, count in before.items():
            if dt not in ("Customer", "Sales Order"):
                assert frappe.db.count(dt) == count
        with set_user("route1@example.com"):
            if frappe.has_permission("Customer", doc=buyer.name):
                raise AssertionError("Website customer visible to a field salesperson")
            for call in (
                retail_dashboard.get_dashboard,
                retail.policy,
                retail_reports.performance,
                lambda: retail_finance.details(order["id"]),
            ):
                try:
                    call()
                except frappe.PermissionError:
                    continue
                raise AssertionError("Field user accessed restricted website data")
    finally:
        frappe.db.rollback()
    print("Retail boundary, replay, COD, permissions and voucher preservation passed")
