"""Exercise the QTS order and delivery path on a disposable, migrated preview clone."""

import os

import frappe

from newsis_sidebar.commerce import WAREHOUSE, sync_order


def test_sale():
    if frappe.local.site != "preview.local" or not frappe.conf.mute_emails:
        raise RuntimeError("Isolated preview only")
    if frappe.db.count("Bin") or frappe.db.count("Sales Order"):
        raise RuntimeError("Expected an empty stock and order fixture")
    company = frappe.db.get_value("Company", {"abbr": "NCH"}, "name")
    codes = ["N045", "N066", "T001"]
    receipt = frappe.get_doc(
        doctype="Stock Entry", stock_entry_type="Material Receipt", company=company
    )
    for code in codes:
        receipt.append(
            "items", dict(item_code=code, t_warehouse=WAREHOUSE, qty=2, basic_rate=10)
        )
    receipt.insert()
    receipt.submit()
    lines = []
    for code in codes[:2]:
        price = frappe.db.get_value(
            "Item Price",
            {"item_code": code, "price_list": "RETAIL", "uom": "Pcs"},
            "price_list_rate",
        )
        assert price > 0
        lines.append(
            dict(id=code, variant_sku=code, quantity=1, total=price, unit_price=price)
        )
    order = dict(
        id="order_uom_test",
        currency_code="lkr",
        status="completed",
        email="piece@example.com",
        shipping_address=dict(first_name="Test", last_name="Buyer"),
        shipping_total=0,
        items=lines,
        total=sum(x["total"] for x in lines),
        fulfillments=[
            dict(
                id="ful_uom",
                items=[dict(line_item_id=x["id"], quantity=1) for x in lines],
            )
        ],
    )
    for _ in range(2):
        sync_order(order, [])
        assert frappe.db.count("Sales Order") == frappe.db.count("Delivery Note") == 1
        for x in lines:
            for dt in ("Sales Order Item", "Delivery Note Item"):
                assert frappe.db.get_value(
                    dt,
                    {"item_code": x["id"]},
                    ["uom", "stock_uom", "qty", "stock_qty", "rate"],
                ) == ("Pcs", "Pcs", 1, 1, x["unit_price"])
            assert (
                frappe.db.get_value(
                    "Bin", {"item_code": x["id"], "warehouse": WAREHOUSE}, "actual_qty"
                )
                == 1
            )
        assert (
            frappe.db.get_value(
                "Bin", {"item_code": "T001", "warehouse": WAREHOUSE}, "actual_qty"
            )
            == 2
        )
    print("Whole-pack receipt, sale, delivery, unchanged prices and replay passed")


if __name__ == "__main__":
    frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
    frappe.connect()
    try:
        test_sale()
    finally:
        frappe.db.rollback()
        frappe.destroy()
