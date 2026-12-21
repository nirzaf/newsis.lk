"""One-time NEWSIS piece-unit migration. Run setup separately from the data transaction."""

import re
from collections import Counter
from decimal import Decimal


def contents(label):
    """Read a single labelled pack size, never a strength, model number or count."""
    matches = re.findall(r"(?<![\w.])(\d+(?:\.\d+)?)\s*(ml|kg|l|g)\b", label, re.I)
    if not matches:
        return 0, ""
    if len(matches) != 1 or re.search(r"\d\s*[×x]\s*\d", label, re.I):
        raise ValueError(f"Ambiguous pack size {label}")
    number, unit = matches[0]
    amount = Decimal(number)
    unit = unit.lower()
    if unit == "l":
        amount *= 1000
    elif unit == "g":
        amount /= 1000
    if amount <= 0 or amount != amount.quantize(Decimal("0.001")):
        raise ValueError(f"Check pack precision {label}")
    return float(amount), "Ml" if unit in ("l", "ml") else "Kg"


def setup():
    """Add pack information beside the stock UOM, independent of stock conversions."""
    import frappe
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

    fields = [
        dict(
            fieldname="custom_contents_per_pc",
            label="Contents per PC",
            fieldtype="Float",
            precision="3",
            insert_after="stock_uom",
            no_copy=1,
            depends_on="eval:!doc.has_variants",
        ),
        dict(
            fieldname="custom_content_uom",
            label="Content UOM",
            fieldtype="Select",
            options="\nMl\nKg",
            insert_after="custom_contents_per_pc",
            no_copy=1,
            depends_on="eval:!doc.has_variants",
        ),
    ]
    create_custom_fields({"Item": fields}, update=False)
    frappe.clear_cache(doctype="Item")
    for field in fields:
        actual = frappe.get_meta("Item").get_field(field["fieldname"])
        if not actual or any(actual.get(k) != field[k] for k in field):
            raise ValueError("Check custom field " + field["fieldname"])


def normalize_piece_case():
    """Rename the existing whole-piece master and its links in the caller's transaction."""
    import frappe

    names = frappe.get_all(
        "UOM", filters={"name": ["in", ["PCs", "Pcs"]]}, pluck="name"
    )
    if names not in (["PCs"], ["Pcs"]):
        raise ValueError("Expected one existing piece unit")
    unit = frappe.get_doc("UOM", names[0], for_update=True)
    if (
        not unit.enabled
        or not unit.must_be_whole_number
        or unit.symbol not in ("pcs", "PCs", "Pcs")
    ):
        raise ValueError("Review piece unit settings")
    if unit.name == "PCs":
        frappe.rename_doc(
            "UOM", "PCs", "Pcs", merge=False, show_alert=False, rebuild_search=False
        )
        unit = frappe.get_doc("UOM", "Pcs")
        frappe.enqueue(
            "frappe.utils.global_search.rebuild_for_doctype",
            doctype="UOM",
            enqueue_after_commit=True,
        )
    if unit.name != "Pcs" or unit.uom_name != "Pcs":
        raise ValueError("Unexpected piece unit name")
    if unit.symbol != "Pcs":
        unit.symbol = "Pcs"
        unit.save()


def migrate():
    """Move the reviewed, pre-stock catalogue and its RETAIL prices atomically."""
    import frappe

    codes = frappe.get_all("Item", pluck="name", order_by="has_variants desc, name")
    items = [frappe.get_doc("Item", code, for_update=True) for code in codes]
    prices = [
        frappe.get_doc("Item Price", name, for_update=True)
        for name in frappe.get_all("Item Price", pluck="name", order_by="name")
    ]
    by_code = {p.item_code: p for p in prices}
    if (
        len(items) != 139
        or sum(i.has_variants for i in items) != 20
        or len(prices) != 27
    ):
        raise ValueError("Review changed catalogue")
    if set(by_code) != {i.name for i in items if i.variant_of} or len(by_code) != 27:
        raise ValueError("Review variant price coverage")
    if any(p.price_list != "RETAIL" or p.currency != "LKR" for p in prices):
        raise ValueError("Review price lists")
    expected = {}
    for i in items:
        if i.has_variants:
            if not i.name.startswith("NEWSIS-"):
                raise ValueError(i.name)
            expected[i.name] = (0, "")
        else:
            if not re.fullmatch(r"[NT]\d{3}", i.name):
                raise ValueError(i.name)
            size = contents(i.item_name)
            if i.variant_of and [
                contents(a.attribute_value)
                for a in i.attributes
                if a.attribute == "Size"
            ] != [size]:
                raise ValueError("Conflicting size " + i.name)
            expected[i.name] = size
        if (
            i.stock_uom not in ("Nos", "Pcs")
            or i.sales_uom not in (None, "", i.stock_uom)
            or i.purchase_uom
            or [(u.uom, u.conversion_factor) for u in i.uoms] != [(i.stock_uom, 1)]
            or (i.name in by_code and by_code[i.name].uom != i.stock_uom)
            or (i.custom_contents_per_pc or 0, i.custom_content_uom or "")
            not in [(0, ""), expected[i.name]]
        ):
            raise ValueError("Unexpected units " + i.name)
    counts = Counter(
        expected[i.name][1] or "pieces_only" for i in items if not i.has_variants
    )
    if counts != {"Ml": 47, "Kg": 7, "pieces_only": 65}:
        raise ValueError(counts)
    pending = [
        i
        for i in items
        if i.stock_uom != "Pcs"
        or i.sales_uom != "Pcs"
        or (i.custom_contents_per_pc or 0, i.custom_content_uom or "")
        != expected[i.name]
    ]
    if pending:
        for dt in (
            "Bin",
            "Stock Ledger Entry",
            "Stock Reservation Entry",
            "BOM",
            "Sales Order Item",
            "Sales Invoice Item",
            "Delivery Note Item",
            "Purchase Order Item",
            "Purchase Receipt Item",
            "Purchase Invoice Item",
            "Stock Entry Detail",
            "Stock Reconciliation Item",
            "Quotation Item",
        ):
            if frappe.db.count(dt):
                raise ValueError("Review existing " + dt)
        if not frappe.db.exists("UOM", "Pcs"):
            frappe.get_doc(
                doctype="UOM",
                uom_name="Pcs",
                symbol="Pcs",
                enabled=1,
                must_be_whole_number=1,
            ).insert()
    if frappe.db.get_value("UOM", "Pcs", ["enabled", "must_be_whole_number"]) != (1, 1):
        raise ValueError("Pcs must be an enabled whole unit")
    for i in pending:
        # A price must use an allowed unit before the old stock unit can be removed.
        if i.name in by_code and i.stock_uom == "Nos":
            i.append("uoms", {"uom": "Pcs", "conversion_factor": 1})
            i.save()
            price = by_code[i.name]
            price.uom = "Pcs"
            price.save()
    for i in pending:
        # Each variant is updated explicitly, without copying unrelated template fields.
        i.flags.dont_update_variants = True
        i.stock_uom = i.sales_uom = "Pcs"
        i.custom_contents_per_pc, i.custom_content_uom = expected[i.name]
        i.save()
    for i in frappe.get_all(
        "Item",
        fields=[
            "name",
            "stock_uom",
            "sales_uom",
            "custom_contents_per_pc",
            "custom_content_uom",
        ],
    ):
        if (
            i.stock_uom,
            i.sales_uom,
            i.custom_contents_per_pc or 0,
            i.custom_content_uom or "",
        ) != ("Pcs", "Pcs", *expected[i.name]):
            raise ValueError("Unit verification failed " + i.name)
    if frappe.db.count(
        "UOM Conversion Detail",
        {"parenttype": "Item", "uom": "Pcs", "conversion_factor": 1},
    ) != len(items):
        raise ValueError("Check piece factors")
    if {(p.name, p.item_code, p.price_list_rate, p.uom) for p in prices} != {
        (p.name, p.item_code, p.price_list_rate, "Pcs")
        for p in frappe.get_all(
            "Item Price", fields=["name", "item_code", "price_list_rate", "uom"]
        )
        if p.uom == "Pcs"
    }:
        raise ValueError("Check retail prices")
    return dict(counts, changed=len(pending))
