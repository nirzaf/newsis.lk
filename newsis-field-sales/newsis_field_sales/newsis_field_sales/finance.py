"""All ledger effects come from validated ERPNext vouchers in the request transaction."""

from datetime import date
import frappe
from frappe.utils import today
from .access import (
    cents,
    consistent,
    customer_id,
    insert,
    integer,
    invoice,
    money,
    photo,
    require,
    submit,
    text,
)
from .policy import config
from .catalog import balances, catalogue, credit


def receive(settings, customer, amount, allocations, method, number=None, day=None):
    from .payments import destination, terminal_reference

    integer(amount, 1)
    require(isinstance(allocations, dict) and len(allocations) <= 100)
    mode, account = destination(settings, method)
    if method == "Card":
        terminal_reference(number)
    company = frappe.get_doc("Company", settings.company)
    require(
        account
        and frappe.db.exists(
            "Account",
            dict(
                name=account,
                company=company.name,
                is_group=0,
                account_type="Cash" if method == "Cash" else "Bank",
                disabled=0,
            ),
        ),
        "Payment account requires configuration",
    )
    for key, account_type in (
        (company.default_receivable_account, "Receivable"),
        (account, "Cash" if method == "Cash" else "Bank"),
    ):
        require(
            frappe.db.exists(
                "Account",
                dict(
                    name=key,
                    company=company.name,
                    account_type=account_type,
                    account_currency="LKR",
                    disabled=0,
                ),
            )
        )
    references = []
    for name, part in sorted(allocations.items()):
        text(name)
        integer(part, 1)
        doc = frappe.get_doc("Sales Invoice", name, for_update=True)
        require(
            doc.company == company.name
            and doc.docstatus == 1
            and doc.customer == customer
            and doc.currency == "LKR"
            and not doc.is_return
            and 0 < part <= cents(doc.outstanding_amount),
            "Invoice allocation exceeds the outstanding amount",
        )
        require(
            doc.debit_to == company.default_receivable_account,
            "Alternate receivable account requires review",
        )
        references.append(
            dict(
                reference_doctype="Sales Invoice",
                reference_name=name,
                allocated_amount=money(part),
            )
        )
    require(sum(allocations.values()) <= amount)
    entry = submit(
        "Payment Entry",
        company=company.name,
        payment_type="Receive",
        party_type="Customer",
        party=customer,
        mode_of_payment=mode,
        posting_date=today(),
        paid_from_account_currency="LKR",
        paid_from_account_type="Receivable",
        paid_to_account_currency="LKR",
        paid_to_account_type="Cash" if method == "Cash" else "Bank",
        paid_from=company.default_receivable_account,
        paid_to=account,
        paid_amount=money(amount),
        received_amount=money(amount),
        source_exchange_rate=1,
        target_exchange_rate=1,
        reference_no=number,
        reference_date=day,
        references=references,
    )
    require(
        entry.docstatus == 1 and entry.mode_of_payment == mode
        and entry.paid_to == account and entry.paid_from == company.default_receivable_account
        and cents(entry.paid_amount) == cents(entry.received_amount) == amount
        and len(entry.references) == len(allocations)
        and {row.reference_name: cents(row.allocated_amount) for row in entry.references} == allocations,
        "ERP payment differs from authorised allocation",
    )
    return entry


def _priced_lines(ctx, p):
    customer = customer_id(ctx, p.get("customerId"))
    frappe.get_doc("Customer", customer, for_update=True)
    prices = {
        item["sku"]: item for item in catalogue(ctx, lock=True, customer=customer)
    }
    require(type(p.get("lines")) is list and 1 <= len(p["lines"]) <= 200)
    total = 0
    items = []
    seen = set()
    for line in p["lines"]:
        require(isinstance(line, dict))
        sku = text(line.get("sku"))
        qty = integer(line.get("qty"), 1, 100000)
        free = line.get("freeIssue", False)
        require(
            type(free) is bool and (sku, free) not in seen,
            "Repeated or invalid sale line",
        )
        seen.add((sku, free))
        item = prices.get(sku)
        consistent(
            item and not item["catalogOnly"] and item["stock"] >= qty,
            "Insufficient vehicle stock or unsupported product",
        )
        if "caseSize" in line:
            consistent(
                integer(line["caseSize"], 2, 100000) == item.get("caseSize"),
                "Case size changed",
            )
        item["stock"] -= qty
        price = integer(line.get("price"), 1)
        bps = integer(line.get("discountBps"), 0, 9999)
        fixed = integer(line.get("discountAmount", 0))
        consistent(
            price == item["price"]
            and integer(line.get("taxBps")) == item["taxBps"]
            and not line.get("batch"),
            "Pricing changed or requires review",
        )
        require(
            not (fixed and bps)
            and bps <= item["maxDiscountBps"]
            and fixed * 10000 <= item["maxDiscountBps"] * price,
            "Discount not approved",
        )
        require(
            not free or (item["freeIssueAllowed"] and not fixed and not bps),
            "Free issue not approved",
        )
        discount = fixed or (price * bps + 5000) // 10000
        rate = 0 if free else price - discount
        require(free or rate > 0, "Paid price must remain positive")
        total += qty * rate
        items.append(
            dict(
                item_code=sku,
                qty=qty,
                price_list_rate=money(price),
                rate=money(rate),
                discount_amount=money(price if free else discount),
                discount_percentage=100 if free else bps / 100,
                is_free_item=int(free),
                warehouse=ctx.warehouse,
                uom=item["unit"],
            )
        )
    require(total == integer(p.get("total")), "Invalid invoice total")
    return customer, items, total


def order(ctx, p, record):
    special = p.get("special")
    settings = config()
    require(
        settings.get("orders") is True
        and type(special) is bool
        and (not special or settings.get("specialOrders") is True),
        "Orders not authorised",
    )
    reason = text(p.get("reason"), 500, not special)
    delivery = text(p.get("delivery"), 10)
    try:
        requested = date.fromisoformat(delivery)
    except ValueError as exc:
        raise frappe.ValidationError("Check delivery date") from exc
    consistent(requested >= date.fromisoformat(today()), "Review delivery date")
    customer, items, total = _priced_lines(ctx, p)
    company = ctx.settings.company
    require(
        total > 0
        and total + balances(company, [customer])[customer]
        <= credit(company, [customer]).get(customer, 0),
        "Credit unavailable",
    )
    for item in items:
        item["delivery_date"] = delivery
    # A special order always stops at a native draft for authorised office review.
    doc = insert(
        "Sales Order",
        company=company,
        customer=customer,
        order_type="Sales",
        currency="LKR",
        selling_price_list=ctx.settings.price_list,
        transaction_date=today(),
        delivery_date=delivery,
        disable_rounded_total=1,
        items=items,
        sales_team=[dict(sales_person=ctx.salesperson, allocated_percentage=100)],
    )
    doc.add_comment(
        "Comment",
        ("Special order for approval" if special else "Field order")
        + (" — " + frappe.utils.escape_html(reason) if reason else ""),
    )
    if not special and settings.get("submitOrders") is True:
        doc.submit()
    require(
        total == cents(doc.grand_total)
        and len(doc.items) == len(items)
        and all(
            row.item_code == item["item_code"]
            and row.warehouse == ctx.warehouse
            and row.qty == row.stock_qty == item["qty"]
            and cents(row.rate) == cents(item["rate"])
            and cents(row.amount) == cents(item["rate"]) * item["qty"]
            and bool(row.is_free_item) == bool(item["is_free_item"])
            for row, item in zip(doc.items, items)
        ),
        "ERP order differs from submitted pricing",
    )
    record.customer = customer
    record.amount = money(total)
    return doc.name


def sale(ctx, p, record):
    from .payments import prepare, register

    customer, items, total = _priced_lines(ctx, p)
    cash = integer(p.get("cash"), 0, total)
    pending = prepare(ctx.settings, p, checkout=True)
    company = ctx.settings.company
    if cash < total:
        require(
            total - cash + balances(company, [customer])[customer]
            <= credit(company, [customer]).get(customer, 0),
            "Credit unavailable",
        )
    record.mobile_reference = text(p.get("reference"))
    doc = submit(
        "Sales Invoice",
        company=company,
        customer=customer,
        currency="LKR",
        selling_price_list=ctx.settings.price_list,
        posting_date=today(),
        due_date=today(),
        update_stock=1,
        disable_rounded_total=1,
        items=items,
        sales_team=[dict(sales_person=ctx.salesperson, allocated_percentage=100)],
    )
    require(
        total == cents(doc.grand_total)
        and doc.update_stock
        and not doc.is_pos
        and len(doc.items) == len(items)
        and all(
            row.qty == row.stock_qty == item["qty"]
            and row.item_code == item["item_code"]
            and row.warehouse == ctx.warehouse
            and cents(row.rate) == cents(item["rate"])
            and cents(row.amount) == cents(item["rate"]) * item["qty"]
            and bool(row.is_free_item) == bool(item["is_free_item"])
            for row, item in zip(doc.items, items)
        ),
        "ERP invoice differs from submitted pricing",
    )
    if cash:
        receive(ctx.settings, customer, cash, {doc.name: cash}, "Cash")
    for line, part, details in pending:
        register(ctx, record, customer, line, {doc.name: part}, details, child=True)
    record.customer = customer
    record.amount = money(total)
    record.cash = money(cash)
    return doc.name


def payment(ctx, p, record):
    from .payments import allocate, prepare, register

    customer = customer_id(ctx, p.get("customerId"))
    amount = integer(p.get("amount"), 1)
    allocations = {}
    require(type(p.get("allocations")) is list and len(p["allocations"]) <= 100)
    for part in p["allocations"]:
        require(isinstance(part, dict) and set(part) == {"invoiceId", "amount"})
        doc = invoice(ctx, part.get("invoiceId"), customer)
        require(doc.name not in allocations)
        allocations[doc.name] = integer(
            part.get("amount"), 1, cents(doc.outstanding_amount)
        )
    require(sum(allocations.values()) <= amount, "Overallocated payment")
    lines = prepare(ctx.settings, p)
    require(len(lines) == 1 or sum(allocations.values()) == amount, "Allocate the entire split payment")
    # One transaction per register row keeps per-line clearance, totals and notifications independent.
    for index, (line, part, details) in enumerate(lines):
        parts = allocate(allocations, part)
        method = line["method"]
        if method == "Cash":
            pe = receive(ctx.settings, customer, part, parts, method)
            details.update(payment_entry=pe.name)
            record.cash = money(part)
            if len(lines) > 1:
                from . import notifications

                notifications.queue(record.name, customer, "payment")
        result = register(ctx, record, customer, line, parts, details, child=index > 0)
        if index == 0:
            reference = result
            record.amount = money(part)
            if len(lines) > 1:
                record.details = frappe.as_json(dict(method=method, allocations=parts, splitTotal=amount))
    record.customer = customer
    return reference


def credit_note(ctx, p, record):
    doc = invoice(ctx, p.get("invoiceId"))
    sku = text(p.get("sku"))
    damaged = p.get("damaged")
    require(
        type(damaged) is bool
        and doc.update_stock
        and doc.selling_price_list == ctx.settings.price_list
    )
    require(
        frappe.db.exists(
            "Mobile Sync Transaction",
            dict(
                kind="sale", reference=doc.name, state="Synced", warehouse=ctx.warehouse
            ),
        ),
        "Return requires manager review",
    )
    free = p.get("freeIssue", False)
    require(type(free) is bool)
    lines = [
        line
        for line in doc.items
        if line.item_code == sku and bool(line.is_free_item) == free
    ]
    require(len(lines) == 1 and lines[0].warehouse == ctx.warehouse)
    line = lines[0]
    qty = integer(p.get("qty"), 1, line.qty)
    returned = frappe.get_all(
        "Sales Return Inspection",
        filters={"invoice": doc.name, "item_code": sku, "free_issue": int(free)},
        pluck="qty",
    )
    require(sum(returned) + qty <= line.qty, "Return exceeds remaining quantity")
    warehouse = ctx.settings.damaged if damaged else ctx.warehouse
    require(
        warehouse
        and (
            not damaged
            or warehouse
            not in (
                ctx.settings.finished,
                ctx.settings.vehicle_one,
                ctx.settings.vehicle_two,
                "FINISHED GOODS STORES - NCH",
            )
        )
        and frappe.db.exists(
            "Warehouse",
            dict(name=warehouse, company=ctx.settings.company, is_group=0, disabled=0),
        ),
        "Configure damaged goods warehouse",
    )
    note = submit(
        "Sales Invoice",
        company=doc.company,
        customer=doc.customer,
        currency=doc.currency,
        selling_price_list=doc.selling_price_list,
        posting_date=today(),
        is_return=1,
        return_against=doc.name,
        update_outstanding_for_self=int(cents(doc.outstanding_amount) <= 0),
        update_stock=1,
        disable_rounded_total=1,
        items=[
            dict(
                item_code=sku,
                qty=-qty,
                uom=line.uom,
                rate=line.rate,
                is_free_item=int(free),
                price_list_rate=line.price_list_rate,
                discount_amount=line.discount_amount,
                discount_percentage=line.discount_percentage,
                warehouse=warehouse,
                sales_invoice_item=line.name,
            )
        ],
    )
    require(
        note.items[0].warehouse == warehouse
        and note.items[0].stock_qty == -qty
        and bool(note.items[0].is_free_item) == free
        and cents(note.grand_total) == (0 if free else -qty * cents(line.rate))
    )
    inspection = insert(
        "Sales Return Inspection",
        transaction_id=record.name,
        invoice=doc.name,
        credit_note=note.name,
        item_code=sku,
        qty=qty,
        reason=text(p.get("reason"), 500),
        damaged=int(damaged),
        free_issue=int(free),
        warehouse=warehouse,
    )
    if damaged:
        photo(p.get("photo"), inspection, "damage")
    record.customer = doc.customer
    record.amount = note.grand_total
    return note.name
