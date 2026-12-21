"""Read only the authenticated route's scope. Amounts on the wire are integer cents."""

from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

import frappe
from frappe.utils import getdate, today
from .access import cents, require


def iso(stamp):
    return (
        datetime.fromisoformat(str(stamp))
        .replace(tzinfo=ZoneInfo("Asia/Colombo"))
        .isoformat()
    )


def balances(company, customers):
    result = defaultdict(int)
    if customers:
        for row in frappe.get_all(
            "Sales Invoice",
            filters=dict(
                company=company,
                customer=["in", customers],
                docstatus=1,
                outstanding_amount=[">", 0],
                currency="LKR",
            ),
            fields=["customer", "outstanding_amount"],
        ):
            result[row.customer] += cents(row.outstanding_amount)
    return result


def credit(company, customers):
    if not customers:
        return {}
    return {
        c.parent: cents(c.credit_limit)
        for c in frappe.get_all(
            "Customer Credit Limit",
            filters=dict(
                company=company, parenttype="Customer", parent=["in", customers]
            ),
            fields=["parent", "credit_limit"],
        )
    }


def inventory(warehouse, lock=False):
    table = frappe.qb.DocType("Bin")
    query = (
        frappe.qb.from_(table)
        .select(
            *[
                "item_code",
                "actual_qty",
                "reserved_qty",
                "reserved_qty_for_production",
                "reserved_qty_for_sub_contract",
                "reserved_stock",
                "reserved_qty_for_production_plan",
            ]
        )
        .where(table.warehouse == warehouse)
        .orderby(table.name)
    )
    bins = (query.for_update() if lock else query).run(as_dict=True)
    return {
        b.item_code: max(
            0,
            int(
                b.actual_qty
                - max(
                    b.reserved_stock or 0,
                    sum(
                        b.get(k) or 0
                        for k in (
                            "reserved_qty",
                            "reserved_qty_for_production",
                            "reserved_qty_for_sub_contract",
                            "reserved_qty_for_production_plan",
                        )
                    ),
                )
            ),
        )
        for b in bins
    }


def catalogue(ctx, lock=False, customer=None):
    stock = inventory(ctx.warehouse, lock)
    if not stock:
        return []
    require(
        frappe.db.exists(
            "Price List",
            dict(name=ctx.settings.price_list, enabled=1, selling=1, currency="LKR"),
        )
    )
    prices = defaultdict(list)
    for p in frappe.get_all(
        "Item Price",
        filters=dict(
            price_list=ctx.settings.price_list,
            item_code=["in", list(stock)],
            currency="LKR",
        ),
        fields=[
            "item_code",
            "customer",
            "valid_from",
            "valid_upto",
            "price_list_rate",
            "uom",
            "batch_no",
            "packing_unit",
        ],
        order_by="valid_from desc",
    ):
        if (
            (p.customer and p.customer != customer)
            or p.batch_no
            or (p.packing_unit or 0) > 1
        ):
            continue
        if (p.valid_from and p.valid_from > getdate()) or (
            p.valid_upto and p.valid_upto < getdate()
        ):
            continue
        prices[p.item_code].append(p)
    barcodes = {
        b.parent: b.barcode
        for b in frappe.get_all(
            "Item Barcode",
            filters={"parent": ["in", list(stock)]},
            fields=["parent", "barcode"],
            order_by="idx desc",
        )
    }
    rows = []
    for item in frappe.get_all(
        "Item",
        filters=dict(
            name=["in", list(stock)],
            is_stock_item=1,
            is_sales_item=1,
            has_variants=0,
            disabled=0,
            has_batch_no=0,
            has_serial_no=0,
        ),
        fields=["name", "stock_uom", "image", "item_name", "item_group", "end_of_life"],
        order_by="name",
    ):
        if item.stock_uom not in ("Pcs", "Nos") or (
            item.end_of_life and item.end_of_life < getdate(today())
        ):
            continue
        active = [p for p in prices[item.name] if p.uom == item.stock_uom]
        specific = [p for p in active if p.customer]
        active = specific or active
        if (
            not active
            or cents(active[0].price_list_rate) <= 0
            or (len(active) > 1 and active[0].valid_from == active[1].valid_from)
        ):
            require(not stock[item.name], "Missing or ambiguous vehicle price")
            continue
        row = dict(
            sku=item.name,
            name=item.item_name,
            unit=item.stock_uom,
            group=item.item_group,
            stock=stock[item.name],
            price=cents(active[0].price_list_rate),
            discountBps=0,
            taxBps=0,
        )
        if item.image and item.image.startswith("/files/"):
            row["image"] = item.image
        if item.name in barcodes:
            row["barcode"] = barcodes[item.name]
        rows.append(row)
    require(
        not any(
            qty and sku not in {p["sku"] for p in rows} for sku, qty in stock.items()
        ),
        "Unsupported unit, batch, serial or disabled product on vehicle",
    )
    return rows


def download(ctx):
    stops = frappe.get_all(
        "Field Route Stop",
        filters={"route": ctx.route},
        fields=["customer", "shop_name", "address", "phone", "lat", "lng"],
        order_by="shop_name",
    )
    ids = [s.customer for s in stops]
    active = (
        set(
            frappe.get_all(
                "Customer", filters={"name": ["in", ids], "disabled": 0}, pluck="name"
            )
        )
        if ids
        else set()
    )
    company = ctx.settings.company
    due = balances(company, ids)
    limits = credit(company, ids)
    customers = []
    for s in stops:
        if s.customer not in active:
            continue
        entry = dict(
            id=s.customer,
            name=s.shop_name,
            phone=s.phone or "",
            address=s.address or "",
            creditLimit=limits.get(s.customer, 0),
            outstanding=due[s.customer],
        )
        if s.lat or s.lng:
            entry.update(latitude=s.lat, longitude=s.lng)
        customers.append(entry)
    docs = (
        frappe.get_all(
            "Sales Invoice",
            filters={
                "company": company,
                "customer": ["in", list(active)],
                "currency": "LKR",
                "docstatus": 1,
                "is_return": 0,
            },
            fields=[
                "name",
                "customer",
                "creation",
                "grand_total",
                "outstanding_amount",
            ],
            order_by="creation desc",
        )
        if active
        else []
    )
    lines = defaultdict(list)
    returned = defaultdict(lambda: defaultdict(int))
    if docs:
        invoice_ids = [r.name for r in docs]
        for line in frappe.get_all(
            "Sales Invoice Item",
            filters={"parent": ["in", invoice_ids]},
            fields=["parent", "item_code", "qty", "rate"],
        ):
            lines[line.parent].append(
                dict(
                    sku=line.item_code,
                    qty=line.qty,
                    price=cents(line.rate),
                    discountBps=0,
                    taxBps=0,
                )
            )
        for row in frappe.get_all(
            "Sales Return Inspection",
            filters={"invoice": ["in", invoice_ids]},
            fields=["invoice", "item_code", "qty"],
        ):
            returned[row.invoice][row.item_code] += row.qty
    invoices = [
        dict(
            id=r.name,
            reference=r.name,
            customerId=r.customer,
            createdAt=iso(r.creation),
            total=cents(r.grand_total),
            paid=cents(r.grand_total) - cents(r.outstanding_amount),
            lines=lines[r.name],
            returned=returned[r.name],
        )
        for r in docs
    ]
    return dict(
        user=ctx.user,
        salesperson=ctx.salesperson,
        route=ctx.route,
        warehouse=ctx.warehouse,
        customers=customers,
        products=catalogue(ctx),
        invoices=invoices,
    )
