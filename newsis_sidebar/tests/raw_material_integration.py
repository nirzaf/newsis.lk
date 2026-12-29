"""Run from bench/sites on a fresh mail-muted sales-test.local fixture only."""
import frappe
from frappe.model.naming import getseries

frappe.init(site="sales-test.local", sites_path=".")
frappe.connect()
try:
    assert frappe.conf.field_sales_pilot and frappe.conf.mute_emails
    assert not frappe.db.exists("Item", {"item_code": ["like", "RM-%"]})
    for group in ("Trading", "Raw Material"):
        if not frappe.db.exists("Item Group", group):
            frappe.get_doc(doctype="Item Group", item_group_name=group,
                           parent_item_group="All Item Groups", is_group=0).insert()

    def create(group="Raw Material", code="RM-AUTO"):
        return frappe.get_doc(doctype="Item", item_group=group, item_code=code,
                              item_name=code, stock_uom="Nos", is_stock_item=1).insert()

    first = create()
    assert first.name == first.item_code == "RM-0001"
    assert first.item_name == "Raw Material 0001"
    first.reload()
    first.save()
    assert first.name == first.item_code == "RM-0001"
    assert create("Trading", "TRADE-FIXTURE").name == "TRADE-FIXTURE"
    frappe.db.savepoint("trial")
    assert create().name == "RM-0002"
    frappe.db.rollback(save_point="trial")
    second = create()
    assert second.name == second.item_code == "RM-0002"
    assert second.item_name == "Raw Material 0002"
    assert getseries("RM-", 4) == "0003"
    print("PASS raw material numbering, edit, other groups and rollback")
finally:
    frappe.db.rollback()
    frappe.destroy()
