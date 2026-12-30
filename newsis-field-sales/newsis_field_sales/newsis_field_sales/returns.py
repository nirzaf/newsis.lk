"""Field returns are reservations until an independent officer inspects the goods."""

import json
from uuid import UUID, uuid5
from zoneinfo import ZoneInfo

import frappe
from . import item_codes
from frappe.utils import get_system_timezone, today

from . import approvals, catalog, stock
from .access import (
    authorized,
    cents,
    check_vehicle,
    configuration,
    consistent,
    customer_id,
    insert,
    integer,
    invoice,
    money,
    require,
    submit,
    text,
)
from .install import ACCOUNTS
from .policy import config

KINDS = ("return_inspection", "return_without_invoice", "return_refund")
REASONS = (
    "Damage",
    "Expiry",
    "Incorrect item",
    "Excess supply",
    "Manufacturing defect",
    "Leaking / packaging defect",
    "Near expiry",
    "Customer complaint / quality issue",
    "Unsold stock",
    "Other",
)


def _items(data):
    return [data, *data.get("additionalItems", [])]


def _pending(customers, *, lock=False):
    a = frappe.qb.DocType("Field Approval")
    t = frappe.qb.DocType("Mobile Sync Transaction")
    query = (
        frappe.qb.from_(t)
        .join(a)
        .on(t.name == a.subject)
        .where(
            (t.kind == "return")
            & (t.customer.isin(customers))
            & (a.state == "Pending")
            & (a.kind.isin(KINDS))
        )
        .select(a.name, a.data)
    )
    return (query.for_update() if lock else query).run()


def snapshot(ctx, customers):
    """Only return outstanding approved notes and open quantities for assigned customers."""
    if not customers:
        return {"pendingReturns": [], "returnCredits": []}
    pending = []
    for key, raw in _pending(customers):
        data = json.loads(raw)
        if data["company"] == ctx.settings.company:
            for item in _items(data):
                pending.append(dict(
                    id=key, invoiceId=data["invoiceId"], customerId=data["customerId"],
                    sku=item["sku"], freeIssue=item["freeIssue"], qty=item["qty"],
                ))
    a = frappe.qb.DocType("Field Approval")
    t = frappe.qb.DocType("Mobile Sync Transaction")
    note = frappe.qb.DocType("Sales Invoice")
    credits = (
        frappe.qb.from_(t)
        .join(a)
        .on(t.name == a.subject)
        .join(note)
        .on(note.name == t.reference)
        .where(
            (t.kind == "return")
            & (t.state == "Synced")
            & (t.customer == note.customer)
            & (a.state == "Approved")
            & a.kind.isin(KINDS)
            & (note.company == ctx.settings.company)
            & note.customer.isin(customers)
            & (note.currency == "LKR")
            & (note.docstatus == 1)
            & (note.is_return == 1)
            & (note.outstanding_amount < 0)
        )
        .select(note.customer, note.name, note.outstanding_amount, a.data)
        .orderby(note.posting_date, note.name)
    ).run()
    history = []
    rows = (
        frappe.qb.from_(t)
        .join(a).on((a.name == t.name) & (a.subject == t.name))
        .where(
            (t.kind == "return") & (t.agent == ctx.user) & (t.warehouse == ctx.warehouse)
            & t.customer.isin(customers) & (t.state == "Synced") & a.kind.isin(KINDS)
            & (a.requester == ctx.user)
        )
        .select(t.name, t.occurred, a.state, a.result, a.data)
        .orderby(t.creation, order=frappe.qb.desc).limit(100)
    ).run()
    for key, occurred, state, result, raw in rows:
        data = json.loads(raw)
        if data["company"] == ctx.settings.company:
            history.append(dict(
                id=key, at=str(occurred), status=state, note=result or "",
                customerId=data["customerId"], invoiceId=data["invoiceId"],
                category=data["category"], warehouse=data["warehouse"],
                items=[dict(sku=i["sku"], qty=i["qty"], freeIssue=i["freeIssue"]) for i in _items(data)],
            ))
    options = config()
    return dict(
        returnHistory=history,
        allowUnsoldReturns=options.get("allowUnsoldReturns") is True,
        returnWarehouses=dict(Good=ctx.warehouse, Damaged=ctx.settings.damaged or "",
                              Expired=options.get("expiredWarehouse") or ctx.settings.damaged or ""),
        pendingReturns=pending,
        returnCredits=[
            dict(customerId=customer, note=name, amount=-cents(outstanding))
            for customer, name, outstanding, raw in credits
            if json.loads(raw)["resolution"] == "credit" and cents(outstanding) < 0
        ],
    )


def _stock_postings(bill, company, since):
    """Only signed stock effects of submitted field invoices, at their original creation time."""
    item = frappe.qb.DocType("Sales Invoice Item")
    entry = frappe.qb.DocType("Stock Ledger Entry")
    return (
        frappe.qb.from_(bill)
        .join(item)
        .on((item.parent == bill.name) & (item.parenttype == "Sales Invoice"))
        .join(entry)
        .on(
            (entry.voucher_type == "Sales Invoice")
            & (entry.voucher_no == bill.name)
            & (entry.voucher_detail_no == item.name)
            & (entry.item_code == item.item_code)
            & (entry.warehouse == item.warehouse)
        )
        .where(
            (bill.company == company)
            & (bill.currency == "LKR")
            & (bill.creation >= since)
            & (bill.docstatus == 1)
            & (bill.update_stock == 1)
            & (entry.company == company)
            & (entry.is_cancelled == 0)
            & (entry.creation >= since)
            & (entry.actual_qty + item.stock_qty == 0)
        )
        .select(bill.name, bill.customer, entry.item_code, entry.warehouse, entry.actual_qty, item.is_free_item)
    )


def reversed_sales(ctx, session_id, reversals=()):
    """Match a cancelled invoice or older credit note to both native ledger legs."""
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    bill = frappe.qb.DocType("Sales Invoice")
    item = frappe.qb.DocType("Sales Invoice Item")
    entry = frappe.qb.DocType("Stock Ledger Entry")
    # Cash settlement remains scoped to sales from this session. Only the
    # vehicle refresh adds older lines restored after the opening count.
    eligible = (tx.session_id == session_id) & (tx.kind == "sale") & (bill.is_return == 0)
    if reversals:
        sales = [row.voucher_detail_no for row in reversals if row.kind == "sale"]
        credits = [row.voucher_detail_no for row in reversals if row.kind == "return"]
        if sales:
            eligible = eligible | ((tx.kind == "sale") & (bill.is_return == 0) & item.name.isin(sales))
        if credits:
            approval = frappe.qb.DocType("Field Approval")
            approved = (
                frappe.qb.from_(approval).select(approval.name)
                .where(
                    (approval.name == approval.subject) & (approval.result == bill.name)
                    & approval.kind.isin(KINDS) & (approval.state == "Approved")
                    & (approval.requester == ctx.user) & (approval.reviewer != "")
                    & (approval.reviewer != approval.requester)
                )
            )
            eligible = eligible | (
                (tx.kind == "return") & (bill.is_return == 1) & item.name.isin(credits) & tx.name.isin(approved)
            )
    rows = (
        frappe.qb.from_(tx)
        .join(bill)
        .on((bill.name == tx.reference) & (bill.customer == tx.customer))
        .join(item)
        .on((item.parent == bill.name) & (item.parenttype == "Sales Invoice"))
        .join(entry)
        .on(
            (entry.voucher_type == "Sales Invoice")
            & (entry.voucher_no == bill.name)
            & (entry.voucher_detail_no == item.name)
            & (entry.item_code == item.item_code)
            & (entry.warehouse == item.warehouse)
            & (entry.company == bill.company)
        )
        .where(
            eligible
            & (tx.agent == ctx.user)
            & (tx.warehouse == ctx.warehouse)
            & (tx.state == "Synced")
            & (bill.company == ctx.settings.company)
            & (bill.currency == "LKR")
            & (bill.docstatus == 2)
            & (bill.update_stock == 1)
            & (item.warehouse == ctx.warehouse)
            & (
                ((bill.is_return == 0) & (item.stock_qty > 0))
                | ((bill.is_return == 1) & (item.stock_qty < 0))
            )
            & (entry.is_cancelled == 1)
        )
        .select(tx.name, item.name.as_("line"), item.item_code, item.stock_qty, entry.actual_qty)
    ).run(as_dict=True)
    pairs = {}
    for row in rows:
        pairs.setdefault((row.name, row.line, row.item_code, row.stock_qty), []).append(row.actual_qty)
    return [
        (event, sku, int(qty))
        for (event, _, sku, qty), movements in pairs.items()
        if qty == int(qty) and sorted(movements) == [-abs(qty), abs(qty)]
    ]


def vehicle_movements(ctx):
    """Cumulative approved changes since opening, independent of the current customer route."""
    if ctx.user != frappe.session.user:
        return None
    day = frappe.db.get_value(
        "Field Sales Session",
        dict(
            active_agent=ctx.user,
            agent=ctx.user,
            device=ctx.device,
            state="Open",
            active_vehicle=ctx.warehouse,
            warehouse=ctx.warehouse,
        ),
        ["name", "creation"],
        as_dict=True,
    )
    company = ctx.settings.company
    if not day or not frappe.db.exists("Warehouse", dict(name=ctx.warehouse, company=company)):
        return None

    # The open shift owns the device check, including an approved replacement
    # phone. Requests from earlier shifts can be inspected today. A later cash
    # disbursement must never move an old voucher into the current shift.
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    approval = frappe.qb.DocType("Field Approval")
    bill = frappe.qb.DocType("Sales Invoice")
    notes = (
        _stock_postings(bill, company, day.creation)
        .join(tx)
        .on((tx.reference == bill.name) & (tx.customer == bill.customer))
        .join(approval)
        .on((approval.name == tx.name) & (approval.subject == tx.name))
        .where(
            (bill.is_return == 1)
            & (tx.agent == ctx.user)
            & (tx.warehouse == ctx.warehouse)
            & (tx.kind == "return")
            & (tx.state == "Synced")
            & approval.kind.isin(KINDS)
            & (approval.state == "Approved")
            & (approval.requester == tx.agent)
            & (approval.reviewer != "")
            & (approval.reviewer != approval.requester)
            & (approval.result == bill.name)
        )
        .select(approval.data, tx.details)
    ).run(as_dict=True)

    # A single approved voucher can restore several distinct paid or free lines.
    posted = {}
    replacements = {}
    codes = item_codes.aliases((note.item_code for note in notes), reverse=True)
    for note in notes:
        data = item_codes.normalize(json.loads(note.data), codes)
        part = next((i for i in _items(data) if i["sku"] == note.item_code
                     and i["freeIssue"] == bool(note.is_free_item)), None)
        if (
            not part
            or data["company"] != company
            or data["customerId"] != note.customer
            or data["warehouse"] != note.warehouse
            or type(part["qty"]) is not int
            or part["qty"] <= 0
            or part["qty"] != note.actual_qty
            or (data["condition"] == "Good" and not data.get("inspectionOnly"))
            != (note.warehouse == ctx.warehouse)
        ):
            continue
        if note.warehouse == ctx.warehouse:
            posted[note.name, note.item_code, note.is_free_item] = (note.item_code, int(note.actual_qty))
        if data["resolution"] == "replacement":
            name = json.loads(note.details).get("replacement")
            if name:
                replacements[name] = (note.customer, note.item_code, -note.actual_qty)
    if replacements:
        issues = (
            _stock_postings(bill, company, day.creation).where(
                (bill.is_return == 0) & bill.name.isin(list(replacements))
            )
        ).run(as_dict=True)
        for issue in issues:
            if issue.warehouse == ctx.warehouse and replacements[issue.name] == (
                issue.customer,
                issue.item_code,
                issue.actual_qty,
            ):
                posted[issue.name] = (issue.item_code, int(issue.actual_qty))

    totals = {}
    for sku, qty in posted.values():
        totals[sku] = totals.get(sku, 0) + qty
    # A sale is already deducted locally. Include its ERPNext cancellation in
    # the same cumulative snapshot so a second refresh cannot restore it twice.
    cancelled = set()
    reversals = stock.shift_reversals(company, ctx.warehouse, ctx.user, day.creation)
    for event, sku, qty in reversed_sales(ctx, day.name, reversals):
        if qty > 0:
            cancelled.add(event)
        totals[sku] = totals.get(sku, 0) + qty
    # ERPNext can load or unload the van without a Field Sales loading sheet.
    # Include only the portion of the transfer lifecycle after check-in.
    transfers = stock.shift_transfers(company, ctx.warehouse, day.creation)
    latest = {}
    for row in transfers:
        sku = row.item_code
        qty = int(row.actual_qty)
        totals[sku] = totals.get(sku, 0) + qty
        if row.is_cancelled:
            # A backdated reversal's qty_after_transaction is not the live balance.
            latest.pop(sku, None)
            continue
        balance = int(row.qty_after_transaction)
        latest[sku] = dict(
            sku=sku,
            before=balance - qty,
            after=balance,
            at=row.creation.replace(tzinfo=ZoneInfo(get_system_timezone())).isoformat(timespec="seconds"),
        )
    result = dict(sessionId=day.name, changes=[dict(sku=s, qty=q) for s, q in sorted(totals.items()) if q])
    if transfers or reversals:
        result["transferRevision"] = stock.transfer_revision(transfers, reversals)
    if latest:
        result["transfers"] = sorted(latest.values(), key=lambda item: item["at"], reverse=True)
    if cancelled:
        result["cancelledSales"] = sorted(cancelled)
    return result


def _warehouse(settings, vehicle, condition):
    check_vehicle(settings, vehicle)
    if condition == "Good":
        return vehicle
    store = (config().get("expiredWarehouse") if condition == "Expired" else "") or settings.damaged
    require(
        isinstance(store, str)
        and store
        and store
        not in (
            settings.finished,
            settings.vehicle_one,
            settings.vehicle_two,
            "FINISHED GOODS STORES - NCH",
        )
        and frappe.db.exists(
            "Warehouse",
            dict(name=store, company=settings.company, is_group=0, disabled=0),
        ),
        "Configure a separate damaged or expired goods warehouse",
    )
    return store


def _allowed(data):
    options = config()
    if data["category"] == "Unsold stock":
        require(options.get("allowUnsoldReturns") is True, "Unsold returns are disabled")
    if not data["invoiceId"]:
        require(
            options.get("allowUnlinkedReturns", True) is True,
            "An original invoice is required",
        )
    if data["resolution"] == "refund":
        require(options.get("allowReturnRefunds", True) is True, "Cash refunds are disabled")
    elif data["resolution"] == "replacement":
        require(
            options.get("allowReplacements", True) is True,
            "Product replacements are disabled",
        )


def _original(doc, settings, vehicle, data):
    require(
        doc.docstatus == 1
        and doc.company == settings.company
        and not doc.is_return
        and doc.currency == "LKR"
        and doc.customer == data["customerId"]
        and doc.update_stock
        and doc.selling_price_list == settings.price_list
        and frappe.db.exists(
            "Mobile Sync Transaction",
            dict(kind="sale", reference=doc.name, state="Synced", warehouse=vehicle),
        ),
        "Return requires an eligible field invoice",
    )
    lines = [
        line
        for line in doc.items
        if line.item_code == data["sku"] and bool(line.is_free_item) == data["freeIssue"]
    ]
    require(
        len(lines) == 1 and lines[0].warehouse == vehicle,
        "Check the invoice item and free issue",
    )
    line = lines[0]
    require(
        line.uom in ("Pcs", "Nos")
        and line.qty == line.stock_qty == int(line.qty)
        and not line.serial_and_batch_bundle,
        "Check the original stock unit and traceability",
    )
    return line


def _tax_row(row):
    return dict(
        charge_type=row.charge_type,
        account_head=row.account_head,
        description=row.description,
        cost_center=row.cost_center,
        included_in_print_rate=row.included_in_print_rate,
        rate=row.rate,
    )


def default_taxes(company):
    """Pass the same approved company tax rows to ERP even when template auto-fill is off."""
    doctype = "Sales Taxes and Charges Template"
    name = frappe.db.get_value(doctype, dict(company=company, is_default=1, disabled=0))
    if not name:
        return []
    template = frappe.get_doc(doctype, name)
    consistent(
        all(row.charge_type == "On Net Total" and row.rate >= 0 for row in template.taxes),
        "Review the default sales tax template before field posting.",
    )
    return [_tax_row(row) for row in template.taxes]


def _remaining(doc, line):
    from erpnext.controllers.sales_and_purchase_return import get_stock_qty_left_to_return

    # Count all submitted ERP returns, including office adjustments. Cancelled notes restore eligibility.
    note = frappe.qb.DocType("Sales Invoice")
    item = frappe.qb.DocType("Sales Invoice Item")
    rows = (
        frappe.qb.from_(note)
        .join(item)
        .on(item.parent == note.name)
        .where(
            (note.return_against == doc.name)
            & (note.docstatus == 1)
            & (note.is_return == 1)
            & (item.item_code == line.item_code)
            & (item.is_free_item == line.is_free_item)
        )
        .select(item.name, item.stock_qty)
        .for_update()
    ).run()
    left = get_stock_qty_left_to_return(line, sum(abs(qty) for _, qty in rows))
    consistent(left == int(left), "Review fractional returns in ERPNext.")
    return int(left), [key for key, _ in rows]


def _tax_returned(items):
    """Use ERP's per-item allocation, including returns entered outside the field app."""
    if not items:
        return {}
    detail = frappe.qb.DocType("Item Wise Tax Detail")
    tax = frappe.qb.DocType("Sales Taxes and Charges")
    rows = (
        frappe.qb.from_(detail)
        .join(tax)
        .on(tax.name == detail.tax_row)
        .where((detail.parenttype == "Sales Invoice") & detail.item_row.isin(items))
        .select(tax.account_head, detail.amount)
        .for_update()
    ).run()
    result = {}
    for account, amount in rows:
        result[account] = result.get(account, 0) - cents(amount)
    return result


def _linked_taxes(doc, line, data, pending=()):
    """Reserve each tax account's cents. The last piece exhausts the original rounded tax."""
    left, items = _remaining(doc, line)
    available = left - sum(p["qty"] for p in pending)
    qty = data["qty"]
    consistent(qty <= available, "Return exceeds remaining quantity")
    if not doc.taxes:
        return [], {}
    rows = [_tax_row(t) for t in doc.taxes]
    used = _tax_returned(items)
    original = {r.tax_row: cents(r.amount) for r in doc.item_wise_tax_details if r.item_row == line.name}
    shares = {}
    for tax in doc.taxes:
        if tax.included_in_print_rate:
            continue
        account = tax.account_head
        consistent(
            account not in shares and tax.charge_type in ("On Net Total", "Actual"),
            "Review complex invoice tax rows in ERPNext.",
        )
        source = original.get(tax.name)
        if source is None and len(doc.items) == 1:
            source = cents(tax.tax_amount_after_discount_amount)
        consistent(source is not None or data["freeIssue"], "Review missing item tax allocation.")
        held = sum(p.get("taxCents", {}).get(account, 0) for p in pending)
        outstanding = (source or 0) - used.get(account, 0) - held
        # Respect an existing reservation even if inspections occur out of order.
        portion = data.get("taxCents", {}).get(account, (outstanding * qty + available // 2) // available)
        consistent(
            0 <= portion <= outstanding and (qty < available or portion == outstanding),
            "Return tax allocation changed. Reject and resubmit after review.",
        )
        shares[account] = portion
    return rows, shares


def _current_taxes(data):
    """Only an unlinked return uses current ERP pricing and tax settings."""
    rows = default_taxes(data["company"])
    net = data["rate"] * data["qty"]
    shares = {}
    for tax in rows:
        if not tax["included_in_print_rate"]:
            account = tax["account_head"]
            consistent(account not in shares, "Review duplicate sales tax accounts.")
            shares[account] = (net * cents(tax["rate"]) + 5000) // 10000
    return rows, shares


def _voucher_taxes(rows, shares, net, sign):
    result = []
    for row in rows:
        tax = dict(row)
        if not tax["included_in_print_rate"]:
            amount = shares[tax["account_head"]]
            # Keep the original percentage unless it rounds to a different cent
            # or lands on a half-cent tie (ERP rounding modes can differ).
            difference = abs(net * cents(tax["rate"]) - amount * 10000)
            if tax["charge_type"] == "Actual" or difference >= 5000:
                tax.update(charge_type="Actual", rate=0, tax_amount=sign * money(amount))
        result.append(tax)
    return result


def _unlinked(ctx, data):
    product = next(
        (r for r in catalog.catalogue(ctx, customer=data["customerId"]) if r["sku"] == data["sku"]),
        None,
    )
    require(
        product and not product["catalogOnly"] and not data["freeIssue"],
        "Select an eligible priced item",
    )
    return dict(
        item_code=data["sku"],
        uom=product["unit"],
        rate=money(product["price"]),
        price_list_rate=money(product["price"]),
        is_free_item=0,
    )


def request(ctx, p, record):
    """Reserve the quantity against its source without moving money or stock."""
    damaged = p.get("damaged")
    free = p.get("freeIssue", False)
    require(type(free) is bool and type(damaged) is bool)
    category = p.get("category", "Damage" if damaged else "Other")
    condition = p.get("condition", "Damaged" if damaged else "Good")
    resolution = p.get("resolution", "credit")
    require(category in REASONS and resolution in ("credit", "refund", "replacement"))
    require(
        condition in ("Good", "Damaged", "Expired")
        and damaged == (condition != "Good")
        and (category != "Damage" or condition == "Damaged")
        and (category != "Expiry" or condition == "Expired"),
        "Check the return condition",
    )
    require(not free or resolution != "refund", "Free items cannot receive a cash refund")
    require(isinstance(p.get("invoiceId"), str))
    doc = invoice(ctx, p["invoiceId"]) if p["invoiceId"] else None
    customer = doc.customer if doc else customer_id(ctx, p.get("customerId"))
    if doc and "customerId" in p:
        require(customer_id(ctx, p["customerId"]) == customer)
    frappe.get_doc("Customer", customer, for_update=True)
    data = dict(
        invoiceId=doc.name if doc else "",
        customerId=customer,
        company=ctx.settings.company,
        sku=text(p.get("sku")),
        qty=integer(p.get("qty"), 1, 100000),
        freeIssue=free,
        condition=condition,
        category=category,
        resolution=resolution,
        reason=text(p.get("reason"), 500),
    )
    _allowed(data)
    require(category != "Other" or data["reason"].casefold() != "other", "Explain the return")
    require(category not in ("Leaking / packaging defect", "Near expiry", "Customer complaint / quality issue")
            or damaged, "Separate these items for inspection")
    extra = p.get("additionalItems", [])
    require(isinstance(extra, list) and len(extra) <= 19)
    require(not extra or (doc and resolution == "credit" and p.get("category") in REASONS))
    if "warehouse" in p:
        require(p.get("category") in REASONS, "Select a return reason")
    if condition == "Good" and p.get("warehouse") == ctx.settings.damaged and p.get("warehouse"):
        data["inspectionOnly"] = True
    data["warehouse"] = _warehouse(ctx.settings, ctx.warehouse, "Damaged" if data.get("inspectionOnly") else condition)
    if "warehouse" in p:
        require(p["warehouse"] == data["warehouse"], "Check the authorized return warehouse")
    held = [item_codes.normalize(json.loads(raw)) for _, raw in _pending([customer], lock=True)]
    _reserve(ctx, doc, data, held)
    seen = {(data["sku"], free)}
    for part in extra:
        require(isinstance(part, dict) and set(part) <= {"sku", "qty", "freeIssue"})
        item = dict(customerId=customer, sku=text(part.get("sku")), qty=integer(part.get("qty"), 1, 100000),
                    freeIssue=part.get("freeIssue", False))
        require(type(item["freeIssue"]) is bool)
        key = (item["sku"], item["freeIssue"])
        require(key not in seen, "Duplicate return line")
        seen.add(key)
        _reserve(ctx, doc, item, held)
        data.setdefault("additionalItems", []).append(item)
    amount = integer(sum(i["gross"] for i in _items(data)), 0, 1_000_000_000)

    if resolution == "refund" and doc:
        require(
            cents(doc.outstanding_amount) == 0,
            "Use a credit note for an unpaid invoice",
        )
    kind = (
        "return_without_invoice"
        if not doc
        else "return_refund"
        if resolution == "refund"
        else "return_inspection"
    )
    products = ", ".join(f"{i['qty']} × {i['sku']}" + (" (free)" if i["freeIssue"] else "")
                         for i in _items(data))
    summary = (
        f"Inspect {products} ({condition}) → {data['warehouse']} for {customer}. "
        f"{data['invoiceId'] or 'No original invoice'} · {resolution} · LKR {money(amount):,.2f}. "
        f"{category} — {data['reason']}"
    )
    require(len(summary) <= 1000, "Split this return into smaller requests for inspection")
    record.customer = customer
    record.reason = category
    record.details = frappe.as_json({**json.loads(record.details), **data, "inspection": "Pending"})
    return approvals.request(kind, record.name, summary[:1000], data, key=record.name)


def _reserve(ctx, doc, data, held):
    free = data["freeIssue"]
    reserved = [
        item for other in held
        if other["invoiceId"] == (doc.name if doc else "") and other["company"] == ctx.settings.company
        for item in _items(other)
        if item["sku"] == data["sku"] and item["freeIssue"] == free
    ]
    if doc:
        line = _original(doc, ctx.settings, ctx.warehouse, data)
        data["rate"] = cents(line.rate)
        _, shares = _linked_taxes(doc, line, data, reserved)
    else:
        require(not reserved, "This product already has a pending return without an invoice")
        data["rate"] = cents(_unlinked(ctx, data)["rate"])
        _, shares = _current_taxes(data)
    amount = integer(data["rate"] * data["qty"] + sum(shares.values()), 0 if free else 1, 1_000_000_000)
    data.update(gross=amount, taxCents=shares)
    require(not free or not amount)


def _due(name):
    return cents(frappe.db.get_value("Sales Invoice", name, "outstanding_amount", for_update=True))


def _allocate(note, sale, amount):
    """Use a submitted ERPNext credit-note voucher. Never write derived ledgers."""
    require(
        note.customer == sale.customer
        and note.company == sale.company
        and note.currency == sale.currency == "LKR"
        and note.debit_to == sale.debit_to
        and note.docstatus == sale.docstatus == 1
        and note.is_return
        and not sale.is_return
        and note.update_outstanding_for_self,
        "Return credit does not match this invoice",
    )
    before = _due(sale.name)
    credit = -_due(note.name)
    consistent(
        0 < amount <= min(before, credit),
        "Return credit changed. Refresh and review the allocation.",
    )
    common = dict(
        account=sale.debit_to,
        party=sale.customer,
        party_type="Customer",
        reference_type="Sales Invoice",
        exchange_rate=1,
    )
    journal = insert(
        "Journal Entry",
        company=sale.company,
        posting_date=today(),
        voucher_type="Credit Note",
        user_remark="Approved Field Sales return credit",
        accounts=[
            dict(
                **common,
                reference_name=sale.name,
                credit_in_account_currency=money(amount),
            ),
            dict(
                **common,
                reference_name=note.name,
                debit_in_account_currency=money(amount),
            ),
        ],
    )
    journal.submit()
    require(
        journal.docstatus == 1 and _due(sale.name) == before - amount and _due(note.name) == amount - credit,
        "ERP credit reconciliation differs from the request",
    )
    return journal.name


def apply_credit(ctx, doc, credit):
    """Called in the idempotent sale event, after cash and before transaction commit."""
    require(isinstance(credit, dict) and set(credit) == {"note", "amount"})
    require(doc.company == ctx.settings.company and customer_id(ctx, doc.customer) == doc.customer)
    name = text(credit["note"])
    amount = integer(credit["amount"], 1, 1_000_000_000)
    note = frappe.get_doc("Sales Invoice", name, for_update=True)
    require(
        note.company == doc.company and note.customer == doc.customer,
        "Check the return credit customer",
    )
    source = frappe.db.get_value(
        "Mobile Sync Transaction",
        dict(kind="return", state="Synced", reference=name, customer=doc.customer),
        "name",
    )
    require(
        source
        and frappe.db.exists(
            "Field Approval",
            dict(
                name=source,
                subject=source,
                state="Approved",
                kind=["in", KINDS],
                result=name,
            ),
        ),
        "Use an approved return credit",
    )
    row = frappe.get_doc("Field Approval", source)
    require(json.loads(row.data)["resolution"] == "credit", "This credit is already settled")
    # One credit per sale. The outer transaction ID also guards repeated checkout submissions.
    require(
        not frappe.db.exists(
            "Journal Entry Account",
            dict(
                reference_type="Sales Invoice",
                reference_name=doc.name,
                docstatus=1,
            ),
        ),
        "This invoice has already been reconciled",
    )
    return _allocate(note, doc, amount)


def _refund(settings, note, amount):
    from .payments import destination

    mode, account = destination(settings, "Cash")
    require(
        account
        and frappe.db.exists(
            "Account",
            dict(
                name=account,
                company=settings.company,
                account_type="Cash",
                account_currency="LKR",
                disabled=0,
                is_group=0,
            ),
        ),
        "Configure the company cash refund account",
    )
    require(_due(note.name) == -amount, "Credit has already been applied")
    payment = submit(
        "Payment Entry",
        payment_type="Pay",
        company=note.company,
        party_type="Customer",
        party=note.customer,
        mode_of_payment=mode,
        posting_date=today(),
        paid_from=account,
        paid_to=note.debit_to,
        paid_from_account_currency="LKR",
        paid_to_account_currency="LKR",
        paid_from_account_type="Cash",
        paid_to_account_type="Receivable",
        paid_amount=money(amount),
        received_amount=money(amount),
        source_exchange_rate=1,
        target_exchange_rate=1,
        references=[
            dict(
                reference_doctype="Sales Invoice",
                reference_name=note.name,
                allocated_amount=-money(amount),
            )
        ],
    )
    require(
        payment.docstatus == 1
        and payment.paid_from == account
        and payment.paid_to == note.debit_to
        and cents(payment.paid_amount) == cents(payment.received_amount) == amount
        and len(payment.references) == 1
        and payment.references[0].reference_name == note.name
        and cents(payment.references[0].allocated_amount) == -amount
        and _due(note.name) == 0,
        "Refund did not reconcile",
    )
    return payment.name


def _disburse(row, tx, approved, reason):
    """Only Accounts can pay a previously inspected refund. The router locks this approval."""
    officer = authorized(ACCOUNTS)
    inspection = frappe.get_doc("Field Approval", tx.name)
    details = json.loads(tx.details)
    data = json.loads(row.data)
    require(
        row.state == "Pending"
        and row.name == details.get("refundRequest")
        and tx.kind == "return"
        and tx.state == "Synced"
        and tx.agent != officer
        and officer != row.requester
        and inspection.subject == tx.name
        and inspection.kind in ("return_refund", "return_without_invoice")
        and inspection.state == "Approved"
        and inspection.reviewer == row.requester
        and inspection.requester == tx.agent
        and inspection.result == tx.reference == data["note"] == details["creditNote"]
        and details.get("resolution") == "refund"
        and details.get("inspection") == "Approved"
        and details.get("refundState") == "Pending"
        and not details.get("refund"),
        "Refund does not match an unpaid, approved inspection.",
    )
    if not approved:
        tx.details = frappe.as_json({**details, "refundState": "Rejected", "refundRejection": reason})
        tx.save(ignore_permissions=True)
        return ""
    settings = configuration()
    _allowed(details)
    amount = integer(data["amount"], 1, 1_000_000_000)
    customer = frappe.get_doc("Customer", tx.customer, for_update=True)
    note = frappe.get_doc("Sales Invoice", tx.reference, for_update=True)
    require(
        not customer.disabled
        and note.customer == customer.name == details["customerId"]
        and note.company == settings.company == details["company"]
        and note.currency == "LKR"
        and note.docstatus == 1
        and note.is_return
        and note.update_outstanding_for_self
        and -cents(note.grand_total) == amount == -cents(tx.amount) == details["gross"],
        "Check the submitted credit note and approved refund amount.",
    )
    payment = _refund(settings, note, amount)
    tx.details = frappe.as_json({**details, "refundState": "Paid", "refund": payment})
    tx.save(ignore_permissions=True)
    return payment


def _approved_item(row, tx, settings, original, data):
    qty = data["qty"]
    if original:
        line = _original(original, settings, tx.warehouse, data)
        taxes, shares = _linked_taxes(original, line, data)
        item = dict(
            item_code=line.item_code,
            uom=line.uom,
            rate=line.rate,
            is_free_item=int(data["freeIssue"]),
            price_list_rate=line.price_list_rate,
            discount_amount=line.discount_amount,
            discount_percentage=line.discount_percentage,
        )
    else:
        require(row.kind == "return_without_invoice")
        item = _unlinked(frappe._dict(settings=settings, warehouse=tx.warehouse), data)
        taxes, shares = _current_taxes(data)
    consistent(
        cents(item["rate"]) == data["rate"],
        "Return price changed. Request fresh approval.",
    )
    net = data["rate"] * qty
    amount = net + sum(shares.values())
    consistent(
        amount == data.get("gross", net) and shares == data.get("taxCents", {}),
        "Return tax changed. Reject and resubmit for approval of the gross amount.",
    )
    return item, taxes, shares, line.name if original else None


def decide(row, approved, reason):
    """The approval router owns role checks, segregation of duties and the decision lock."""
    data = item_codes.normalize(json.loads(row.data))
    tx = frappe.get_doc("Mobile Sync Transaction", row.subject, for_update=True)
    if row.kind == "return_disbursement":
        return _disburse(row, tx, approved, reason)
    require(
        row.name == tx.name == tx.reference
        and row.kind in KINDS
        and tx.agent == row.requester
        and tx.state == "Synced"
        and tx.kind == "return"
        and tx.customer == data["customerId"]
        and row.state == "Pending",
        "Invalid or previously processed return",
    )
    details = json.loads(tx.details)
    prior = item_codes.normalize(details)
    require(prior.get("inspection") == "Pending" and all(prior.get(k) == v for k, v in data.items()))
    if not approved:
        tx.details = frappe.as_json({**details, "inspection": "Rejected", "rejection": reason})
        tx.save(ignore_permissions=True)
        return ""

    settings = configuration()
    _allowed(data)
    require(
        settings.company == data["company"]
        and not frappe.get_doc("Customer", tx.customer, for_update=True).disabled
    )
    warehouse = _warehouse(settings, tx.warehouse, "Damaged" if data.get("inspectionOnly") else data["condition"])
    consistent(
        warehouse == data["warehouse"],
        "Return warehouse changed. Review the return again.",
    )
    original = None
    if data["invoiceId"]:
        original = frappe.get_doc("Sales Invoice", data["invoiceId"], for_update=True)
    items = []
    shares = {}
    net = amount = 0
    for part in _items(data):
        item, taxes, allocated, source = _approved_item(row, tx, settings, original, part)
        for account, value in allocated.items():
            shares[account] = shares.get(account, 0) + value
        net += part["rate"] * part["qty"]
        amount += part.get("gross", part["rate"] * part["qty"])
        items.append(dict(**item, qty=-part["qty"], warehouse=warehouse, sales_invoice_item=source))
    qty = data["qty"]
    require(len(items) == 1 or (original and data["resolution"] == "credit"))
    resolution = data["resolution"]
    if resolution == "replacement":
        # A damaged or inspection-only item does not replenish the van.
        # Lock the physical count before either voucher, even for items
        # for which ERPNext would otherwise allow negative stock.
        physical = catalog.inventory(tx.warehouse, True, physical=True)
        incoming = qty if warehouse == tx.warehouse else 0
        consistent(
            physical.get(data["sku"], 0) + incoming >= qty,
            "Replenish vehicle stock before retrying.",
        )
    original_due = cents(original.outstanding_amount) if original else 0
    if resolution == "refund":
        require(
            original_due == 0 and amount > 0,
            "Refund requires a paid invoice or approved unlinked return",
        )
    # A pending cheque/transfer still occupies its allocation. Preserve that
    # amount for finance and keep any excess as a separate customer credit.
    available_due = original_due
    if original and resolution == "credit" and original_due > 0:
        from .payments import reservations

        available_due = max(0, original_due - reservations(tx.customer).get(original.name, 0))
    separate = not original or resolution != "credit" or available_due < amount
    common = dict(
        company=settings.company,
        customer=tx.customer,
        currency="LKR",
        selling_price_list=settings.price_list,
        posting_date=today(),
        update_stock=1,
        disable_rounded_total=1,
    )
    note = submit(
        "Sales Invoice",
        **common,
        is_return=1,
        taxes=_voucher_taxes(taxes, shares, net, -1),
        return_against=data["invoiceId"] or None,
        update_outstanding_for_self=int(separate),
        items=items,
    )
    require(
        note.docstatus == 1 and note.is_return and note.update_stock
        and note.customer == tx.customer and (note.return_against or "") == data["invoiceId"]
        and len(note.items) == len(items) and cents(note.grand_total) == -amount,
        "ERP return differs from approved quantity or price",
    )
    for index, (posted, part) in enumerate(zip(note.items, _items(data))):
        require(
            posted.item_code == part["sku"] and posted.warehouse == warehouse
            and posted.stock_qty == -part["qty"] and bool(posted.is_free_item) == part["freeIssue"]
            and cents(posted.rate) == part["rate"]
            and (not original or posted.sales_invoice_item == items[index]["sales_invoice_item"]),
            "ERP return line differs from inspection",
        )
        if original:
            insert(
                "Sales Return Inspection",
                transaction_id=tx.name if not index else str(uuid5(UUID(tx.name), f"line-{index}")),
                invoice=original.name, credit_note=note.name, item_code=part["sku"], qty=part["qty"],
                reason=data["reason"], damaged=int(data["condition"] != "Good"),
                free_issue=int(part["freeIssue"]), warehouse=warehouse,
            )
    # An unlinked inspection lives in Field Approval. Never fabricate an original invoice.
    if resolution == "refund":
        details["gross"] = amount
        details["refundState"] = "Pending"
        details["refundRequest"] = approvals.request(
            "return_disbursement",
            tx.name,
            f"Pay LKR {money(amount):,.2f} in cash to {tx.customer} against credit note {note.name}.",
            dict(note=note.name, amount=amount),
            key=str(uuid5(UUID(tx.name), "return-disbursement")),
        )
    elif resolution == "replacement":
        replacement = submit(
            "Sales Invoice",
            **common,
            due_date=today(),
            taxes=_voucher_taxes(taxes, shares, net, 1),
            items=[dict(**item, qty=qty, warehouse=tx.warehouse)],
        )
        require(
            replacement.docstatus == 1
            and replacement.update_stock
            and len(replacement.items) == 1
            and replacement.items[0].item_code == data["sku"]
            and replacement.items[0].stock_qty == qty
            and replacement.items[0].warehouse == tx.warehouse
            and cents(replacement.grand_total) == amount,
            "Replacement differs from approved return",
        )
        details["replacement"] = replacement.name
        if amount:
            details["allocation"] = _allocate(note, replacement, amount)
    elif separate and available_due > 0:
        details["allocation"] = _allocate(note, original, available_due)
    tx.reference = note.name
    tx.amount = note.grand_total
    tx.details = frappe.as_json({**details, "inspection": "Approved", "creditNote": note.name})
    tx.save(ignore_permissions=True)
    return note.name
