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
from .catalog import catalogue


def receive(settings, customer, amount, allocations, method, number=None, day=None):
    from .payments import destination

    integer(amount, 1)
    require(isinstance(allocations, dict) and len(allocations) <= 100)
    mode, account = destination(settings, method)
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
        and cents(entry.unallocated_amount) == amount - sum(allocations.values())
        and len(entry.references) == len(allocations)
        and {row.reference_name: cents(row.allocated_amount) for row in entry.references} == allocations,
        "ERP payment differs from authorised allocation",
    )
    return entry


def _priced_lines(ctx, p):
    customer = customer_id(ctx, p.get("customerId"))
    # Serialise representatives sharing this customer before pricing and credit checks.
    buyer = frappe.get_doc("Customer", customer, for_update=True)
    require(not buyer.disabled, "Customer is disabled")
    prices = {
        item["sku"]: item for item in catalogue(ctx, lock=True, customer=customer)
    }
    require(type(p.get("lines")) is list and 1 <= len(p["lines"]) <= 200)
    total = 0
    items = []
    seen = set()
    quantities = {}
    exceptional = False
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
            item and not item["catalogOnly"],
            "Unsupported product. Review serial, batch, price and unit requirements.",
        )
        if "caseSize" in line:
            consistent(
                integer(line["caseSize"], 2, 100000) == item.get("caseSize"),
                "Case size changed",
            )
        quantities[sku] = quantities.get(sku, 0) + qty
        price = integer(line.get("price"), 1)
        bps = integer(line.get("discountBps"), 0, 9999)
        fixed = integer(line.get("discountAmount", 0))
        consistent(
            price == item["price"]
            and integer(line.get("taxBps")) == item["taxBps"]
            and not line.get("batch"),
            "Pricing changed or requires review",
        )
        require(not (fixed and bps), "Choose one discount type")
        if (
            bps > item["maxDiscountBps"]
            or fixed * 10000 > item["maxDiscountBps"] * price
        ):
            exceptional = True
        require(
            not free
            or (
                item["freeIssueAllowed"]
                and qty <= item["freeLimit"]
                and not fixed
                and not bps
            ),
            "Free issue not approved",
        )
        discount = fixed or (price * bps + 5000) // 10000
        rate = 0 if free else price - discount
        require(free or rate > 0, "Paid price must remain positive")
        net = qty * rate
        total += net + (net * item["taxBps"] + 5000) // 10000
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
    shortages = [
        dict(
            sku=sku,
            before=prices[sku]["stock"],
            qty=qty,
            after=prices[sku]["stock"] - qty,
        )
        for sku, qty in quantities.items()
        if qty > prices[sku]["stock"]
    ]
    return customer, items, total, exceptional, shortages


def order(ctx, p, record):
    from . import sales_approval as review
    from .returns import default_taxes

    require(
        p.get("special") is False and "replaces" not in p,
        "Legacy orders cannot be submitted. Keep the original for supervisor review.",
    )
    require(
        not {"cash", "payments", "returnCredit", "allocations"}.intersection(p),
        "Pre Orders cannot include payments",
    )
    if "review" in p:
        kind = text(p["review"])
        if kind in review.CANCEL:
            require(p.get("lines") == [] and p.get("total") == 0)
            return review.request_cancel(ctx, p, record)
        require(kind in ("discount", "overdue"))
        customer, _, total, exceptional, _ = _priced_lines(ctx, p)
        require(total > 0)
        return review.request_exception(ctx, p, record, customer, exceptional)
    settings = config()
    require(settings.get("orders") is True, "Pre Orders are disabled")
    reason = text(p.get("reason"), 500, True)
    delivery = text(p.get("delivery"), 10)
    try:
        requested = date.fromisoformat(delivery)
    except ValueError as exc:
        raise frappe.ValidationError("Check delivery date") from exc
    consistent(requested >= date.fromisoformat(today()), "Review delivery date")
    customer, items, total, exceptional, shortages = _priced_lines(ctx, p)
    company = ctx.settings.company
    require(total > 0, "Order requires a paid item")
    consistent(
        not shortages,
        "Insufficient stock for this Pre Order. Reduce quantities or replenish stock.",
    )
    review.check_terms(ctx, p, customer, record, total, exceptional=exceptional)
    for item in items:
        item["delivery_date"] = delivery
    doc = insert(
        "Sales Order",
        company=company,
        customer=customer,
        order_type="Sales",
        currency="LKR",
        selling_price_list=ctx.settings.price_list,
        taxes=default_taxes(company),
        transaction_date=today(),
        delivery_date=delivery,
        disable_rounded_total=1,
        items=items,
        sales_team=[dict(sales_person=ctx.salesperson, allocated_percentage=100)],
    )
    doc.add_comment(
        "Comment",
        "Pre Order" + (" — " + frappe.utils.escape_html(reason) if reason else ""),
    )
    if settings.get("submitOrders") is True:
        review.submit_checked(doc)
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


def _vehicle_valuation(ctx, record, items, shortages):
    """Permit a missing cost only for an explicitly authorised saved upload."""
    from time import time

    import erpnext
    from erpnext.stock.stock_ledger import get_valuation_rate, is_negative_stock_allowed
    from . import recovery, sales_approval

    company = ctx.settings.company
    if not erpnext.is_perpetual_inventory_enabled(company):
        return
    for shortage in shortages:
        sku = shortage["sku"]
        if not is_negative_stock_allowed(item_code=sku):
            continue  # ERPNext will enforce its normal negative-stock restriction.
        rate = get_valuation_rate(
            sku,
            ctx.warehouse,
            "Sales Invoice",
            None,
            company=company,
            currency="LKR",
            raise_error_if_no_rate=False,
        )
        if rate is not None:  # Includes a genuine zero-cost stock ledger entry.
            continue
        # recovery.deliver has locked and verified the exact event before dispatch.
        # The backup is consumed atomically with the invoice and payment.
        grant = frappe.conf.get("field_sales_zero_valuation")
        fingerprint = frappe.db.get_value(
            recovery.UPLOAD,
            dict(
                name=record.name,
                agent=ctx.user,
                device=ctx.device,
                state=["in", ["Saved", "Approved"]],
            ),
            "fingerprint",
        )
        consistent(
            fingerprint
            and isinstance(grant, dict)
            and grant.get("fingerprint") == fingerprint
            and grant.get("company") == company
            and grant.get("warehouse") == ctx.warehouse
            and grant.get("agent") == ctx.user
            and grant.get("sku") == sku
            and type(grant.get("expires")) is int
            and time() < grant["expires"],
            f"Missing vehicle valuation for {sku}. Ask accounts to set the item cost "
            "before approving a retry of the original sale.",
        )
        for item in items:
            if item["item_code"] == sku:
                item["allow_zero_valuation_rate"] = 1
        sales_approval.audit(record, zeroValuation=sku)


def sale(ctx, p, record):
    from erpnext.stock.stock_ledger import NegativeStockError
    from frappe.utils import add_days, getdate
    from . import sales_approval as review
    from .payments import prepare, register
    from .returns import default_taxes

    customer, items, total, exceptional, shortages = _priced_lines(ctx, p)
    cash = integer(p.get("cash"), 0, total)
    pending = prepare(ctx.settings, p, checkout=True, occurred=record.occurred)
    company = ctx.settings.company
    policy = config()
    if shortages:
        consistent(
            policy.get("negativeStock") is True,
            "Replenish vehicle stock before retrying.",
        )
        review.audit(record, negativeStock=shortages)
        _vehicle_valuation(ctx, record, items, shortages)
    offset = 0
    if "returnCredit" in p:
        note = p["returnCredit"]
        require(isinstance(note, dict) and set(note) == {"note", "amount"})
        offset = integer(note["amount"], 1, total)
    covered = cash + offset + sum(part for _, part, _ in pending)
    require(covered <= total, "Payments and credit note exceed invoice total")
    consistent(
        policy["creditSales"] is True or covered == total,
        "Credit sales are disabled. Cover the full invoice amount.",
    )
    # Uncleared payments cover checkout but remain credit exposure until clearance.
    review.check_terms(
        ctx, p, customer, record, total - cash - offset, exceptional=exceptional
    )
    record.mobile_reference = text(p.get("reference"))
    posting = today()
    due = add_days(posting, policy.get("creditDays", 30))
    doc = insert(
        "Sales Invoice",
        company=company,
        customer=customer,
        currency="LKR",
        selling_price_list=ctx.settings.price_list,
        taxes=default_taxes(company),
        posting_date=posting,
        due_date=due,
        update_stock=1,
        disable_rounded_total=1,
        items=items,
        sales_team=[dict(sales_person=ctx.salesperson, allocated_percentage=100)],
    )
    try:
        review.submit_checked(doc)
    except NegativeStockError:
        consistent(
            False,
            "ERPNext blocked negative stock. Replenish the vehicle or review item stock settings and retry.",
        )
    consistent(
        total == cents(doc.grand_total)
        and getdate(doc.due_date) == getdate(due)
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
    if offset:
        from .returns import apply_credit

        apply_credit(ctx, doc, p["returnCredit"])
        review.audit(record, returnCredit=p["returnCredit"])
    record.customer = customer
    record.amount = money(total)
    record.cash = money(cash)
    return doc.name


def payment(ctx, p, record):
    from .payments import allocate, prepare, register, reservations

    customer = customer_id(ctx, p.get("customerId"))
    frappe.get_doc("Customer", customer, for_update=True)
    amount = integer(p.get("amount"), 1, 1_000_000_000)
    allocations = {}
    require(type(p.get("allocations")) is list and len(p["allocations"]) <= 100)
    held = reservations(customer) if p["allocations"] else {}
    for part in p["allocations"]:
        require(isinstance(part, dict) and set(part) == {"invoiceId", "amount"})
        doc = invoice(ctx, part.get("invoiceId"), customer)
        require(doc.name not in allocations)
        requested = integer(part.get("amount"), 1)
        consistent(requested <= cents(doc.outstanding_amount) - held.get(doc.name, 0),
                   "Invoice balance changed or a payment is pending finance review")
        allocations[doc.name] = requested
    require(sum(allocations.values()) <= amount, "Overallocated payment")
    lines = prepare(ctx.settings, p, occurred=record.occurred)
    advance = amount - sum(allocations.values())
    if advance:
        require(config().get("advances", True) is True, "Advances disabled")
    if "advance" in p or (len(lines) > 1 and advance):
        require(integer(p.get("advance"), 1) == advance, "Confirm the unallocated advance")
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
    """Accept a request only. Inventory and accounting wait for inspection."""
    from . import returns

    reference = returns.request(ctx, p, record)
    if p.get("photo") is not None:
        photo(p["photo"], record, "return")
    return reference
