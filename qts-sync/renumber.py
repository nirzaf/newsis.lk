"""Operator-only four-digit conversion. Use the same frozen plan with rename.ts."""

import argparse
import json
import os
import re
from collections import Counter

import frappe

CODE = re.compile(r"[NT][0-9]{3}")
# Compare document identities and business values, including historical stock legs.
LINKS = {
    "Item Price": "price_list price_list_rate currency uom",
    "Bin": "warehouse actual_qty reserved_qty stock_value valuation_rate",
    "Stock Ledger Entry": "voucher_no warehouse actual_qty qty_after_transaction stock_value_difference",
    "Sales Order Item": "parent qty rate amount",
    "Sales Invoice Item": "parent qty rate amount",
    "Stock Entry Detail": "parent qty transfer_qty valuation_rate",
    "Delivery Note Item": "parent qty rate amount",
}


def plan():
    rows = []
    for item in frappe.get_all(
        "Item",
        fields=["name", "item_code", "variant_of", "is_stock_item"],
        order_by="name",
    ):
        code = item.name
        if not CODE.fullmatch(code):
            continue
        if item.item_code != code or not item.is_stock_item or code.endswith("000"):
            raise ValueError("Unexpected legacy item")
        rows.append(
            dict(
                action="rename",
                old=code,
                code=code[0] + "0" + code[1:],
                commerce=bool(item.variant_of),
            )
        )
    return rows


def validate(rows):
    if (
        Counter(r["old"][0] for r in rows) != {"N": 60, "T": 42}
        or len({r["old"] for r in rows}) != len(rows)
        or sum(r["commerce"] is True for r in rows) != 27
    ):
        raise ValueError("Unexpected catalogue. Review a fresh plan.")
    for r in rows:
        old = r["old"]
        if (
            r["action"] != "rename"
            or not CODE.fullmatch(old)
            or old.endswith("000")
            or r["code"] != old[0] + "0" + old[1:]
            or type(r["commerce"]) is not bool
        ):
            raise ValueError("Invalid code conversion")


def snapshot(rows):
    aliases = {r[k]: r["old"] for r in rows for k in ("old", "code")}
    result = {}
    for dt, fields in {
        "Item": "item_name variant_of stock_uom disabled item_group image description is_stock_item",
        **LINKS,
    }.items():
        records = frappe.get_all(
            dt,
            filters={"item_code": ["in", list(aliases)]},
            fields=["name", "item_code", *fields.split()],
            order_by="name",
        )
        result[dt] = {}
        for doc in records:
            code = doc.pop("item_code")
            name = doc.pop("name")
            if dt == "Item":
                if name != code:
                    raise ValueError("Item ID and code differ")
                name = aliases[code]
            result[dt][name] = (aliases[code], doc)
    return result


def convert(rows, mode):
    before = snapshot(rows)
    changes = []
    for row in rows:
        old, new = row["old"], row["code"]
        if mode == "reverse":
            old, new = new, old
        source = frappe.db.exists("Item", old)
        target = frappe.db.exists("Item", new)
        if bool(source) == bool(target):
            raise ValueError("Missing item or code collision")
        item = before["Item"][row["old"]][1]
        if not item.is_stock_item or bool(item.variant_of) != row["commerce"]:
            raise ValueError("Item identity changed")
        if source:
            changes.append((old, new))
    if mode != "check" and changes:
        for old, new in changes:
            frappe.rename_doc(
                "Item", old, new, merge=False, show_alert=False, rebuild_search=False
            )
        if snapshot(rows) != before:
            raise ValueError("Product or linked values changed")
        for dt in ("Item", *LINKS):
            if frappe.db.exists(dt, {"item_code": ["in", [old for old, _ in changes]]}):
                raise ValueError("Unmigrated links in " + dt)
        frappe.enqueue(
            "frappe.utils.global_search.rebuild_for_doctype",
            doctype="Item",
            enqueue_after_commit=True,
        )
    return {
        "pending" if mode == "check" else "renamed": len(changes),
        "verified": {dt: len(records) for dt, records in before.items()},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("site")
    parser.add_argument("mode", choices=("plan", "check", "apply", "reverse"))
    parser.add_argument("path")
    args = parser.parse_args()
    frappe.init(site=args.site, sites_path=os.path.abspath("sites"))
    frappe.connect()
    try:
        if args.mode == "plan":
            rows = plan()
            validate(rows)
            with open(args.path, "x") as out:
                json.dump(rows, out)
        else:
            with open(args.path) as source:
                rows = json.load(source)
            validate(rows)
            stats = convert(rows, args.mode)
            if args.mode != "check":
                # Standalone operator command. All renames share one transaction.
                frappe.db.commit()
            print(stats)
    finally:
        frappe.db.rollback()
        frappe.destroy()
