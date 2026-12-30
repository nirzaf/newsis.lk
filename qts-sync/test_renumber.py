"""Synthetic rollback-only test in a mail-muted ERPNext site, with legacy Item identities."""

import os
import frappe
from renumber import convert, plan, snapshot


def exercise():
    assert not frappe.db.count("Item")
    for code in ("N028", "T011"):
        current = code[0] + "0" + code[1:]
        frappe.get_doc(
            doctype="Item", item_code=current, item_name="Sample " + code,
            item_group="All Item Groups", stock_uom="Nos", is_stock_item=1,
        ).insert()
        frappe.rename_doc("Item", current, code, merge=False, show_alert=False, rebuild_search=False)
        frappe.get_doc(
            doctype="Item Price", item_code=code, price_list="Standard Selling",
            price_list_rate=100, uom="Nos",
        ).insert()
    doc = frappe.get_doc(
        doctype="Stock Entry", stock_entry_type="Material Receipt",
        company=frappe.db.get_value("Company", {"abbr": "NCH"}, "name"),
    )
    for code in ("N028", "T011"):
        doc.append("items", dict(item_code=code, t_warehouse="Stores - NCH", qty=5, basic_rate=50))
    doc.insert()
    doc.submit()
    rows = plan()
    before = snapshot(rows)
    assert len(before["Stock Ledger Entry"]) == 2
    assert convert(rows, "check")["pending"] == 2
    assert convert(rows, "apply")["renamed"] == 2
    assert convert(rows, "apply")["renamed"] == 0
    for code in ("N0028", "T0011"):
        assert frappe.db.get_value("Bin", {"item_code": code}, "actual_qty") == 5
        assert frappe.db.get_value("Item Price", {"item_code": code}, "price_list_rate") == 100
    assert convert(rows, "reverse")["renamed"] == 2
    assert snapshot(rows) == before
    print("Item, price, stock receipt, ledger, bin, replay and rollback passed")


if __name__ == "__main__":
    frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
    assert frappe.conf.db_host == "order-check-db" and frappe.conf.mute_emails
    frappe.connect()
    try:
        exercise()
    finally:
        frappe.db.rollback()
        frappe.destroy()
