"""Run in the bench Python environment with site and reviewed plan path."""

import argparse
import json
import os
import re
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
        "is_purchase_item",
        "is_stock_item",
        "is_sales_item",
    )
    prices = frappe.get_all(
        "Item Price",
        {"item_code": code},
        ["name", "price_list", "price_list_rate", "currency", "uom"],
        order_by="name",
    )
    return (
        {k: item.get(k) for k in fields},
        prices,
        [(a.attribute, a.attribute_value) for a in item.attributes],
    )


def apply(rows, *, check_only=False, reverse=False):
    result = Counter()
    if len({r["code"] for r in rows}) != len(rows):
        raise ValueError("Duplicate target code")
    known = {
        normal(i.item_name): i.name
        for i in frappe.get_all("Item", fields=["name", "item_name"])
    }
    sources = [r["old"] for r in rows if r["action"] == "rename"]
    if len(sources) != len(set(sources)):
        raise ValueError("Duplicate source code")
    if reverse and any(r["action"] == "create" for r in rows):
        raise ValueError("Only a rename plan can be reversed")
    for r in rows:
        code, old, title = r["code"], r["old"], r["title"]
        if r["action"] not in ("create", "rename", "hold", "duplicate"):
            raise ValueError("Unknown action for " + code)
        if r["action"] in ("hold", "duplicate"):
            result[r["action"]] += 1
            continue
        if not re.fullmatch(r"[NT][0-9]{3}", code) or code[1:] == "000":
            raise ValueError(code)
        if r["action"] == "rename":
            if (
                not old
                or not re.fullmatch(r"(NEWSIS|TRADE)-[A-Z0-9-]+", old)
                or old[0] != code[0]
            ):
                raise ValueError("Invalid rename source for " + code)
            if reverse:
                old, code = code, old
        elif old:
            raise ValueError("Unexpected source for " + code)
        if frappe.db.exists("Item", code):
            if (old and frappe.db.exists("Item", old)) or normal(
                frappe.db.get_value("Item", code, "item_name")
            ) != normal(title):
                raise ValueError("Code collision " + code)
            result["unchanged"] += 1
            continue
        if old:
            before = snapshot(old)
            if (
                normal(before[0]["item_name"]) != normal(title)
                or known.get(normal(title)) != old
            ):
                raise ValueError("Unexpected identity " + code)
            if (
                bool(before[0]["variant_of"]) != r["commerce"]
                or frappe.db.get_value("Item", old, "item_code") != old
            ):
                raise ValueError("Unexpected variant or Item Code " + old)
            if check_only:
                result["would_rename"] += 1
                continue
            frappe.rename_doc(
                "Item", old, code, merge=False, show_alert=False, rebuild_search=False
            )
            if (
                snapshot(code) != before
                or frappe.db.get_value("Item", code, "item_code") != code
            ):
                raise ValueError("Unexpected rename side effects " + code)
        else:
            if normal(title) in known:
                raise ValueError("Duplicate item " + code)
            if check_only:
                result["would_create"] += 1
                continue
            doc = frappe.get_doc(
                doctype="Item",
                item_code=code,
                item_name=title,
                item_group="Products",
                stock_uom="Nos",
                is_stock_item=1,
                is_sales_item=1,
                is_purchase_item=int(code.startswith("T")),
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
    if result["rename"]:
        frappe.enqueue(
            "frappe.utils.global_search.rebuild_for_doctype",
            doctype="Item",
            enqueue_after_commit=True,
        )
    print(
        dict(result),
        "items",
        frappe.db.count("Item"),
        "prices",
        frappe.db.count("Item Price"),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("site")
    parser.add_argument("plan", type=argparse.FileType("r", encoding="utf8"))
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--reverse", action="store_true")
    args = parser.parse_args()
    frappe.init(site=args.site, sites_path=os.path.abspath("sites"))
    frappe.connect()
    try:
        with args.plan as source:
            apply(json.load(source), check_only=args.check, reverse=args.reverse)
        if args.check:
            frappe.db.rollback()
        else:
            # This standalone maintenance CLI has no request transaction. Commit the entire
            # checked plan once so a failed rename rolls back every preceding change.
            frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        raise
    finally:
        frappe.destroy()
