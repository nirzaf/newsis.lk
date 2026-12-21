"""Run in the bench Python environment with site and reviewed plan path."""

import json
import os
import re
import sys
from collections import Counter

import frappe


def normal(value):
    return re.sub(r"[-\s]+", "", value.casefold().removeprefix("newsis "))


def snapshot(code):
    item = frappe.get_doc("Item", code)
    fields = (
        "item_name",
        "item_group",
        "stock_uom",
        "description",
        "image",
        "variant_of",
        "disabled",
    )
    prices = frappe.get_all(
        "Item Price",
        {"item_code": code},
        ["name", "price_list", "price_list_rate", "currency", "uom"],
        order_by="name",
    )
    return (
        [item.get(k) for k in fields],
        prices,
        [(a.attribute, a.attribute_value) for a in item.attributes],
    )


def apply(rows):
    result = Counter()
    if len({r["code"] for r in rows}) != len(rows):
        raise ValueError("Duplicate target code")
    known = {
        normal(i.item_name): i.name
        for i in frappe.get_all("Item", fields=["name", "item_name"])
    }
    for r in rows:
        code, old, title = r["code"], r["old"], r["title"]
        if r["action"] not in ("create", "rename"):
            result[r["action"]] += 1
            continue
        if not re.fullmatch(r"(NEWSIS|TRADE)-\d{3}", code):
            raise ValueError(code)
        if frappe.db.exists("Item", code):
            if (old and frappe.db.exists("Item", old)) or normal(
                frappe.db.get_value("Item", code, "item_name")
            ) != normal(title):
                raise ValueError("Code collision " + code)
            result["unchanged"] += 1
            continue
        if old:
            before = snapshot(old)
            if normal(before[0][0]) != normal(title) or known.get(normal(title)) != old:
                raise ValueError("Unexpected identity " + code)
            frappe.rename_doc("Item", old, code, merge=False, show_alert=False)
            if (
                snapshot(code) != before
                or frappe.db.get_value("Item", code, "item_code") != code
            ):
                raise ValueError("Unexpected rename side effects " + code)
        else:
            if normal(title) in known:
                raise ValueError("Duplicate item " + code)
            doc = frappe.get_doc(
                dict(
                    doctype="Item",
                    item_code=code,
                    item_name=title,
                    item_group="Products",
                    stock_uom="Nos",
                    is_stock_item=1,
                    is_sales_item=1,
                    is_purchase_item=int(code.startswith("TRADE-")),
                )
            )
            doc.insert()
            if (
                doc.name != code
                or doc.custom_qts_handle
                or frappe.db.exists("Item Price", {"item_code": code})
            ):
                raise ValueError(code)
        known[normal(title)] = code
        result[r["action"]] += 1
    print(
        dict(result),
        "items",
        frappe.db.count("Item"),
        "prices",
        frappe.db.count("Item Price"),
    )


if __name__ == "__main__":
    frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
    frappe.connect()
    try:
        with open(sys.argv[2], encoding="utf8") as source:
            apply(json.load(source))
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        raise
    finally:
        frappe.destroy()
