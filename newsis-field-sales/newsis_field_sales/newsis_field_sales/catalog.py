"""Read only the authenticated route's scope. Amounts on the wire are integer cents."""

import base64
import io
from pathlib import Path
from urllib.parse import unquote

from PIL import Image, ImageOps
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

import frappe
from . import item_codes
from frappe.utils import getdate, today
from .access import cents, require
from .customer_scope import field_only
from .policy import config


def iso(stamp):
    return (
        datetime.fromisoformat(str(stamp))
        .replace(tzinfo=ZoneInfo("Asia/Colombo"))
        .isoformat()
    )


def invoice_cancellations(ctx):
    """Return explicit cancellations for enabled, assigned outlets independently of stock."""
    invoice = frappe.qb.DocType("Sales Invoice")
    stop = frappe.qb.DocType("Field Route Stop")
    customer = frappe.qb.DocType("Customer")
    cancelled = (
        frappe.qb.from_(invoice)
        .join(stop).on(stop.customer == invoice.customer)
        .join(customer).on(customer.name == invoice.customer)
        .where(
            (stop.route == ctx.route)
            & (customer.disabled == 0)
            & field_only(invoice.customer)
            & (invoice.company == ctx.settings.company)
            & (invoice.currency == "LKR")
            & (invoice.docstatus == 2)
            & (invoice.is_return == 0)
        )
        .select(invoice.name.as_("reference"), invoice.customer.as_("customerId"))
        .run(as_dict=True)
    )
    return dict(user=ctx.user, route=ctx.route, warehouse=ctx.warehouse, cancelled=cancelled)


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


def overdue_customers(company, customers):
    if not customers:
        return set()
    return set(
        frappe.get_all(
            "Sales Invoice",
            filters=dict(
                company=company,
                customer=["in", customers],
                docstatus=1,
                is_return=0,
                currency="LKR",
                outstanding_amount=[">", 0],
                due_date=["<", today()],
            ),
            pluck="customer",
            distinct=True,
        )
    )


def locked_credit(company, customer):
    """Read current credit after locking Customer, even with an older transaction snapshot."""
    limit = frappe.db.get_value(
        "Customer Credit Limit",
        dict(company=company, parenttype="Customer", parent=customer),
        "credit_limit",
        for_update=True,
    )
    invoices = frappe.db.get_values(
        "Sales Invoice",
        dict(
            company=company,
            customer=customer,
            docstatus=1,
            currency="LKR",
            outstanding_amount=[">", 0],
        ),
        ["outstanding_amount", "is_return", "due_date"],
        order_by="name",
        as_dict=True,
        for_update=True,
    )
    day = getdate(today())
    overdue = any(
        not row.is_return and row.due_date and getdate(row.due_date) < day
        for row in invoices
    )
    return cents(limit), sum(cents(row.outstanding_amount) for row in invoices), overdue


def inventory(warehouse, lock=False, *, physical=False):
    """A submitted order reserves availability but never changes the physical count."""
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
    if physical:
        return {b.item_code: int(b.actual_qty) for b in bins}
    return {
        b.item_code: int(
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
        )
        for b in bins
    }


def sales_tax(company):
    """Preview additive default ERP tax only. Inclusive taxes are already in the rate."""
    template = frappe.db.get_value(
        "Sales Taxes and Charges Template",
        dict(company=company, is_default=1, disabled=0),
    )
    if not template:
        return 0
    rows = frappe.get_all(
        "Sales Taxes and Charges",
        filters=dict(parent=template, parenttype="Sales Taxes and Charges Template"),
        fields=["rate", "charge_type", "included_in_print_rate"],
    )
    if any(row.charge_type != "On Net Total" or row.rate < 0 for row in rows):
        return (
            0  # ERPNext checks the exact total before posting more complex templates.
        )
    return sum(cents(row.rate) for row in rows if not row.included_in_print_rate)


def catalogue(ctx, lock=False, customer=None, full=True, assigned=()):
    stock = inventory(ctx.warehouse, lock, physical=True)
    settings = ctx.settings
    rules = config()
    discounts, issues = rules.get("discountLimits", {}), rules.get("freeLimits", {})
    taxes = sales_tax(settings.company)
    require(
        frappe.db.exists(
            "Price List",
            dict(name=settings.price_list, enabled=1, selling=1, currency="LKR"),
        )
    )
    filters = dict(is_sales_item=1, disabled=0)
    if not full:
        if not stock:
            return []
        filters["name"] = ["in", list(stock)]
    # The commerce bridge publishes parents with a handle. Keep their stock
    # variants, including sizes that share a website listing, on the route.
    web_field = "custom_qts_handle"
    commerce = frappe.get_meta("Item").has_field(web_field)
    items = frappe.get_all(
        "Item",
        filters=filters,
        fields=[
            "name",
            "item_name",
            "stock_uom",
            "image",
            "item_group",
            "is_stock_item",
            "has_variants",
            *([web_field] if commerce else []),
            "has_batch_no",
            "has_serial_no",
            "max_discount",
            "end_of_life",
        ],
        order_by="name",
    )
    if commerce:
        items = [i for i in items if not (i.has_variants and i.get(web_field))]
    if not items:
        return []
    names = [i.name for i in items]
    prices = defaultdict(list)
    assigned = set(assigned)
    current = getdate(today())
    for row in frappe.get_all(
        "Item Price",
        filters=dict(
            price_list=settings.price_list, item_code=["in", names], currency="LKR"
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
            (row.customer and row.customer != customer and row.customer not in assigned)
            or row.batch_no
            or (row.packing_unit or 0) > 1
        ):
            continue
        if (row.valid_from and row.valid_from > current) or (
            row.valid_upto and row.valid_upto < current
        ):
            continue
        prices[row.item_code].append(row)
    # Offer CS entry only for an unambiguous integer conversion into stock pieces.
    packs = defaultdict(set)
    if full:
        for pack in frappe.get_all(
            "UOM Conversion Detail",
            filters=dict(
                parenttype="Item", parent=["in", names], uom=["in", ["Case", "CS"]]
            ),
            fields=["parent", "conversion_factor"],
        ):
            packs[pack.parent].add(pack.conversion_factor)
    barcodes = {
        b.parent: b.barcode
        for b in frappe.get_all(
            "Item Barcode",
            filters={"parent": ["in", names]},
            fields=["parent", "barcode"],
            order_by="idx desc",
        )
    }
    rows = []
    for item in items:
        offers = defaultdict(list)
        for candidate in prices[item.name]:
            if candidate.uom == item.stock_uom:
                offers[candidate.customer or ""].append(candidate)
        rates = {
            buyer: 0
            if len(active) > 1 and active[0].valid_from == active[1].valid_from
            else max(0, cents(active[0].price_list_rate))
            for buyer, active in offers.items()
        }
        price = rates.get(customer, rates.get("", 0))
        personal = {
            name: rate for name, rate in rates.items() if name and name in assigned
        }
        eligible = bool(
            (price or any(personal.values()))
            and item.is_stock_item
            and not item.has_variants
            and not item.has_batch_no
            and not item.has_serial_no
            and item.stock_uom in ("Pcs", "Nos")
            and (not item.end_of_life or item.end_of_life >= current)
        )
        if not eligible and not full:
            continue
        row = dict(
            sku=item.name,
            name=item.item_name,
            unit=item.stock_uom,
            group=item.item_group,
            stock=stock.get(item.name, 0),
            price=price,
            discountBps=0,
            taxBps=taxes,
        )
        if full:
            # With no configured limits, reps can discount up to the positive
            # paid-price boundary. A SKU allowlist still fails closed.
            limit = discounts.get(item.name, 0) if discounts else (settings.max_discount_bps or 10000)
            if item.max_discount:
                limit = min(limit, cents(item.max_discount))
            free_limit = issues.get(
                item.name, 0 if issues or not settings.free_issue_allowed else 100000
            )
            row.update(
                catalogOnly=not eligible,
                maxDiscountBps=limit if eligible else 0,
                freeIssueAllowed=bool(eligible and free_limit > 0),
                freeLimit=free_limit if eligible else 0,
            )
        if item.image and item.image.startswith("/files/"):
            row["image"] = item.image
        if eligible and personal:
            row["customerPrices"] = personal
        if eligible and len(packs[item.name]) == 1:
            size = next(iter(packs[item.name]))
            if size and 1 < size <= 100000 and int(size) == size:
                row["caseSize"] = int(size)
        if item.name in barcodes:
            row["barcode"] = barcodes[item.name]
        rows.append(row)
    return rows


def linked(records, field, doctype, fields):
    keys = list({row[field] for row in records.values() if row.get(field)})
    if not keys:
        return {}
    return {
        d.name: d
        for d in frappe.get_all(
            doctype, filters={"name": ["in", keys]}, fields=["name", *fields]
        )
    }


def customers(ctx, full, read_only=False):
    stop = frappe.qb.DocType("Field Route Stop")
    stops = (
        frappe.qb.from_(stop)
        .where((stop.route == ctx.route) & field_only(stop.customer))
        .select(stop.customer, stop.shop_name, stop.address, stop.phone, stop.lat, stop.lng)
        .orderby(stop.shop_name)
        .run(as_dict=True)
    )
    ids = [s.customer for s in stops]
    if not ids:
        return []
    records = {
        r.name: r
        for r in frappe.get_all(
            "Customer",
            filters={"name": ["in", ids], "disabled": 0},
            fields=[
                "name",
                "customer_name",
                "customer_primary_contact",
                "customer_primary_address",
                "mobile_no",
                "email_id",
            ],
        )
    }
    contacts = (
        linked(
            records,
            "customer_primary_contact",
            "Contact",
            ["full_name", "mobile_no", "phone", "email_id"],
        )
        if full
        else {}
    )
    addresses = (
        linked(
            records,
            "customer_primary_address",
            "Address",
            [
                "address_line1",
                "address_line2",
                "city",
                "state",
                "pincode",
                "country",
                "phone",
                "email_id",
            ],
        )
        if full
        else {}
    )
    due = {} if read_only else balances(ctx.settings.company, list(records))
    limits = {} if read_only else credit(ctx.settings.company, list(records))
    overdue = (
        overdue_customers(ctx.settings.company, list(records))
        if full and not read_only
        else set()
    )
    reviews = {}
    if full and not read_only:
        from .sales_approval import progress

        reviews = progress(ctx, list(records))
    entries = []
    for stop in stops:
        doc = records.get(stop.customer)
        if not doc:
            continue
        entry = dict(
            id=stop.customer,
            name=stop.shop_name,
            phone=stop.phone or "",
            address=stop.address or "",
            creditLimit=limits.get(stop.customer, 0),
            outstanding=due.get(stop.customer, 0),
        )
        if full:
            entry.update(
                creditApproved=True,  # No individual limit prerequisite. Holds are separate.
                overdue=stop.customer in overdue,
                saleReviews=reviews.get(stop.customer, []),
            )
            person = contacts.get(doc.customer_primary_contact, frappe._dict())
            address = addresses.get(doc.customer_primary_address, frappe._dict())
            formatted = ", ".join(
                v
                for v in (
                    address.address_line1,
                    address.address_line2,
                    address.city,
                    address.state,
                    address.pincode,
                    address.country,
                )
                if v
            )
            entry.update(
                name=doc.customer_name or stop.shop_name,
                contactName=person.full_name or "",
                email=person.email_id or doc.email_id or address.email_id or "",
                mobile=person.mobile_no or doc.mobile_no or stop.phone or "",
                phone=person.phone
                or stop.phone
                or address.phone
                or person.mobile_no
                or "",
                address=formatted or stop.address or "",
                area=(address.city or "").strip(),
            )
        if stop.lat or stop.lng:
            entry.update(latitude=stop.lat, longitude=stop.lng)
        entries.append(entry)
    return entries


def history_line(row, full):
    rate = cents(row.rate)
    if not full:
        if (
            row.is_free_item
            or rate <= 0
            or not 0 < row.qty <= 100000
            or int(row.qty) != row.qty
        ):
            return None
        return dict(sku=row.item_code, qty=row.qty, price=rate, discountBps=0, taxBps=0)
    price = max(0, cents(row.price_list_rate), rate)
    free = bool(row.is_free_item)
    discount = 0 if free else max(0, price - rate)
    bps = round((row.discount_percentage or 0) * 100)
    if free or not 0 < bps < 10000 or (price * bps + 5000) // 10000 != discount:
        bps = 0
    line = dict(
        sku=row.item_code,
        itemName=row.item_name,
        unit=row.uom,
        qty=row.qty,
        price=price,
        discountBps=bps,
        taxBps=0,
        freeIssue=free,
        amount=cents(row.amount),
    )
    if discount and not bps:
        line["discountAmount"] = discount
    return line


def history(ctx, active, full):
    company = ctx.settings.company
    if not active:
        return []
    docs = frappe.get_all(
        "Sales Invoice",
        filters=dict(
            company=company,
            customer=["in", active],
            currency="LKR",
            docstatus=1,
            is_return=0,
        ),
        fields=[
            "name",
            "customer",
            "creation",
            "grand_total",
            "rounded_total",
            "outstanding_amount",
            "due_date",
            "selling_price_list",
            "update_stock",
        ],
        order_by="creation desc",
    )
    if not docs:
        return []
    lines = defaultdict(list)
    returned = defaultdict(lambda: defaultdict(int))
    ids = [r.name for r in docs]
    eligible = (
        set(
            frappe.get_all(
                "Mobile Sync Transaction",
                filters=dict(
                    kind="sale",
                    state="Synced",
                    warehouse=ctx.warehouse,
                    reference=["in", ids],
                ),
                pluck="reference",
            )
        )
        if full
        else set()
    )
    for row in frappe.get_all(
        "Sales Invoice Item",
        filters={"parent": ["in", ids]},
        fields=[
            "parent",
            "item_code",
            "item_name",
            "warehouse",
            "uom",
            "price_list_rate",
            "rate",
            "amount",
            "qty",
            "discount_percentage",
            "is_free_item",
        ],
        order_by="idx asc",
    ):
        if row.warehouse != ctx.warehouse:
            eligible.discard(row.parent)
        line = history_line(row, full)
        if line:
            lines[row.parent].append(line)
    credits = defaultdict(int)
    notes = {
        d.name: d
        for d in frappe.get_all(
            "Sales Invoice",
            filters=dict(
                company=company,
                customer=["in", active],
                docstatus=1,
                is_return=1,
                return_against=["in", ids],
                currency="LKR",
            ),
            fields=[
                "name",
                "return_against",
                "grand_total",
                "rounded_total",
                "update_outstanding_for_self",
            ],
        )
    }
    if notes:
        for d in notes.values():
            if not d.update_outstanding_for_self:
                credits[d.return_against] += abs(
                    cents(d.rounded_total or d.grand_total)
                )
        for row in frappe.get_all(
            "Sales Invoice Item",
            filters={"parent": ["in", list(notes)]},
            fields=["parent", "item_code", "qty", "is_free_item"],
        ):
            if not full and (row.is_free_item or int(row.qty) != row.qty):
                continue
            code = ("free:" if row.is_free_item else "") + row.item_code
            returned[notes[row.parent].return_against][code] += abs(row.qty)
    result = []
    for row in docs:
        total = cents(row.rounded_total or row.grand_total)
        outstanding = cents(row.outstanding_amount)
        entry = dict(
            id=row.name,
            reference=row.name,
            customerId=row.customer,
            createdAt=iso(row.creation),
            total=total,
            paid=max(0, min(total, total - outstanding - credits[row.name])),
            lines=lines[row.name],
            returned=returned[row.name],
        )
        if full:
            entry["outstanding"] = outstanding
            if row.due_date:
                entry["dueDate"] = str(row.due_date)
            entry["returnEligible"] = bool(
                row.name in eligible
                and row.update_stock
                and row.selling_price_list == ctx.settings.price_list
            )
        result.append(entry)
    return result


def _thumbnail(root, url):
    # Never fetch remote URLs or follow a path outside public ERP attachments.
    if not url.startswith("/files/"):
        return None
    try:
        path = (root / unquote(url[7:])).resolve()
        if (
            not path.is_relative_to(root)
            or not path.is_file()
            or path.stat().st_size > 8_000_000
        ):
            return None
        with Image.open(path, formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 12_000_000:
                return None
            image.thumbnail((160, 160))
            thumb = ImageOps.exif_transpose(image).convert("RGB")
            buf = io.BytesIO()
            thumb.save(buf, "JPEG", quality=75)
            return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except (OSError, ValueError, RuntimeError, Image.DecompressionBombError):
        return None


def _offline_images(items):
    root = Path(frappe.get_site_path("public", "files")).resolve()
    remaining = 2_000_000
    for item in items:
        url = item.pop("image", None)
        if url and remaining > 0:
            image = _thumbnail(root, url)
            if image and len(image) <= remaining:
                item["image"] = image
                remaining -= len(image)


def download(ctx, full=False, read_only=False):
    directory = customers(ctx, full, read_only)
    products = catalogue(
        ctx,
        full=full,
        assigned=([c["id"] for c in directory] if full and not read_only else ()),
    )
    if full:
        _offline_images(products)
    return dict(
        user=ctx.user,
        salesperson=ctx.salesperson,
        route=ctx.route,
        warehouse=ctx.warehouse,
        customers=directory,
        products=products,
        invoices=[] if read_only else history(ctx, [r["id"] for r in directory], full),
    )


def valid_depot(settings):
    depot = settings.finished
    return bool(
        depot and depot not in (settings.damaged, settings.vehicle_one, settings.vehicle_two)
        and frappe.db.exists(
            "Warehouse", dict(name=depot, company=settings.company, disabled=0, is_group=0)
        )
    )


def load_depot(ctx, products):
    import json

    if not valid_depot(ctx.settings):
        return None
    source = ctx.settings.finished
    free = inventory(source)
    # Preserve the rep's local holds across a refresh until the warehouse decides.
    for raw in frappe.get_all(
        "Field Approval",
        filters=dict(kind="vehicle_load", requester=ctx.user, state="Pending", subject=ctx.warehouse),
        pluck="data",
    ):
        data = item_codes.normalize(json.loads(raw))
        if data["source"] == source:
            for line in data["lines"]:
                sku = line["sku"]
                free[sku] = free.get(sku, 0) - line["qty"]
    return dict(
        source=source,
        immediate=config().get("immediateVehicleLoad") is True,
        available={
            p["sku"]: max(0, free.get(p["sku"], 0))
            for p in products if not p.get("catalogOnly") and not p.get("batch")
        },
    )
