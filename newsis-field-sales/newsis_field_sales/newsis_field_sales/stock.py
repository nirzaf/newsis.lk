"""Vehicle allocations and assigned on-duty depot loads. No writes to bins or ledgers."""

import hashlib
import json
import frappe
from . import item_codes

from .access import (
    check_vehicle,
    configuration,
    identity,
    insert,
    integer,
    require,
    submit,
    text,
)
from .catalog import inventory, catalogue


def shift_transfers(company, warehouse, since):
    """Posted vehicle legs and verified reversals of pre-opening transfers."""
    sle = frappe.qb.DocType("Stock Ledger Entry")
    entry = frappe.qb.DocType("Stock Entry")
    line = frappe.qb.DocType("Stock Entry Detail")
    rows = (
        frappe.qb.from_(sle)
        .join(entry)
        .on((sle.voucher_type == "Stock Entry") & (sle.voucher_no == entry.name))
        .join(line)
        .on(
            (line.parent == entry.name)
            & (line.parenttype == "Stock Entry")
            & (sle.voucher_detail_no == line.name)
            & (sle.item_code == line.item_code)
        )
        .where(
            (sle.company == company)
            & (entry.company == company)
            & (sle.warehouse == warehouse)
            & (sle.creation >= since)
            & (entry.purpose == "Material Transfer")
            & (line.transfer_qty > 0)
            & (
                (
                    (entry.docstatus == 1) & (sle.docstatus == 1) & (sle.is_cancelled == 0)
                    & (
                        ((line.t_warehouse == warehouse) & (sle.actual_qty == line.transfer_qty))
                        | ((line.s_warehouse == warehouse) & (sle.actual_qty + line.transfer_qty == 0))
                    )
                ) | (
                    (entry.docstatus == 2) & (sle.is_cancelled == 1)
                    & (
                        ((line.s_warehouse == warehouse) & (sle.actual_qty == line.transfer_qty))
                        | ((line.t_warehouse == warehouse) & (sle.actual_qty + line.transfer_qty == 0))
                    )
                )
            )
        )
        .select(sle.name, sle.item_code, sle.actual_qty, sle.qty_after_transaction, sle.creation,
                sle.voucher_no, sle.voucher_detail_no, sle.is_cancelled)
        .orderby(sle.creation, sle.name)
    ).run(as_dict=True)
    # The opening count already includes older transfers. Only include their
    # exact inverse this shift. A transfer and cancellation both in this shift
    # net to zero. Never infer a movement from a Bin difference.
    cancelled = {row.voucher_no for row in rows if row.is_cancelled}
    originals = {}
    if cancelled:
        for leg in (
            frappe.qb.from_(sle)
            .where(
                (sle.company == company) & (sle.warehouse == warehouse)
                & (sle.voucher_type == "Stock Entry") & sle.voucher_no.isin(sorted(cancelled))
                & (sle.is_cancelled == 1)
            )
            .select(sle.voucher_no, sle.voucher_detail_no, sle.item_code, sle.actual_qty, sle.creation)
            .orderby(sle.creation)
        ).run(as_dict=True):
            originals.setdefault((leg.voucher_no, leg.voucher_detail_no, leg.item_code), []).append(leg)
    verified = []
    for row in rows:
        if row.actual_qty != int(row.actual_qty):
            continue
        if row.is_cancelled:
            legs = originals.get((row.voucher_no, row.voucher_detail_no, row.item_code), [])
            if len(legs) != 2 or legs[0].creation >= since or legs[0].actual_qty != -row.actual_qty:
                continue
        verified.append(row)
    return verified


def shift_reversals(company, warehouse, agent, since):
    """Candidate reversal legs created during this shift, even for older sales.

    ERPNext backdates the reversal's posting time to the invoice. Use the
    ledger creation time. This shift's cancelled returns already net to zero.
    """
    sle = frappe.qb.DocType("Stock Ledger Entry")
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    bill = frappe.qb.DocType("Sales Invoice")
    return (
        frappe.qb.from_(sle)
        .join(tx)
        .on((tx.reference == sle.voucher_no) & (tx.warehouse == sle.warehouse))
        .join(bill)
        .on((bill.name == sle.voucher_no) & (bill.company == sle.company) & (bill.customer == tx.customer))
        .where(
            (sle.company == company)
            & (sle.warehouse == warehouse)
            & (sle.voucher_type == "Sales Invoice")
            & (sle.creation >= since)
            & (sle.is_cancelled == 1)
            & (bill.docstatus == 2)
            & (
                ((tx.kind == "sale") & (bill.is_return == 0) & (sle.actual_qty > 0))
                | ((tx.kind == "return") & (bill.is_return == 1) & (sle.actual_qty < 0) & (bill.creation < since))
            )
            & (tx.agent == agent)
            & (tx.state == "Synced")
        )
        .select(sle.name, sle.voucher_detail_no, tx.kind)
        .orderby(sle.creation, sle.name)
    ).run(as_dict=True)


def transfer_revision(rows, reversals=()):
    # An opaque hint for the device poll. Only bootstrap can authorise a delta.
    keys = [row.name for row in rows] + ["cancel:" + row.name for row in reversals]
    return hashlib.sha256(json.dumps(keys).encode()).hexdigest() if keys else ""


def idle(settings, vehicle):
    check_vehicle(settings, vehicle)
    frappe.get_doc("Warehouse", vehicle, for_update=True)
    require(
        not frappe.db.get_value("Field Sales Session", dict(active_vehicle=vehicle), for_update=True),
        "Finish the open vehicle session first",
    )


def transfer(officer, key, vehicle, direction, quantities):
    identity(key)
    settings = configuration()
    require(direction in ("Load", "Unload") and 0 < len(quantities) <= 200)
    counts = {text(sku): integer(qty, 1, 100000) for sku, qty in quantities.items()}
    require(len(counts) == len(quantities))
    counts = item_codes.keyed(counts)
    check_vehicle(settings, vehicle)
    # Use current reads even if configuration established an earlier snapshot.
    if frappe.db.get_value("Vehicle Loading Sheet", key, for_update=True):
        previous = frappe.get_doc("Vehicle Loading Sheet", key, for_update=True)
        doc = frappe.get_doc("Stock Entry", previous.stock_entry, for_update=True)
        require(
            (previous.warehouse, previous.direction, previous.officer)
            == (vehicle, direction, officer)
            and doc.company == settings.company and doc.purpose == "Material Transfer"
            and doc.docstatus == 1 and len(doc.items) == len(counts)
            and {row.item_code: row.transfer_qty for row in doc.items} == counts
            and all((row.t_warehouse if direction == "Load" else row.s_warehouse) == vehicle
                    for row in doc.items),
            "Transfer ID conflict",
        )
        return doc.name
    idle(settings, vehicle)
    depot = settings.finished
    require(
        depot
        and depot not in (settings.damaged, settings.vehicle_one, settings.vehicle_two)
        and frappe.db.exists(
            "Warehouse",
            dict(name=depot, company=settings.company, disabled=0, is_group=0),
        )
    )
    source, target = (depot, vehicle) if direction == "Load" else (vehicle, depot)
    available = inventory(source, True)
    items = []
    for sku, qty in sorted(counts.items()):
        require(available.get(sku, 0) >= qty, "Insufficient unreserved stock")
        require(
            frappe.db.exists(
                "Item",
                dict(
                    name=sku,
                    disabled=0,
                    is_sales_item=1,
                    is_stock_item=1,
                    has_batch_no=0,
                    has_serial_no=0,
                    stock_uom=["in", ["Pcs", "Nos"]],
                ),
            )
        )
        items.append(
            dict(item_code=sku, qty=qty, s_warehouse=source, t_warehouse=target)
        )
    return _post_transfer(settings, officer, key, vehicle, direction, counts, source, target, items)


def _post_transfer(settings, officer, key, vehicle, direction, counts, source, target, items):
    doc = submit(
        "Stock Entry",
        company=settings.company,
        stock_entry_type="Material Transfer",
        items=items,
    )
    require(
        doc.docstatus == 1 and doc.company == settings.company and doc.purpose == "Material Transfer"
        and len(doc.items) == len(counts)
        and {row.item_code: row.transfer_qty for row in doc.items} == counts
        and all(row.s_warehouse == source and row.t_warehouse == target for row in doc.items)
    )
    catalogue(frappe._dict(settings=settings, warehouse=vehicle))
    insert(
        "Vehicle Loading Sheet",
        transfer_id=key,
        warehouse=vehicle,
        direction=direction,
        officer=officer,
        stock_entry=doc.name,
    )
    return doc.name


def correct(manager, session, reason):
    settings = configuration()
    day = frappe.get_doc("Field Sales Session", identity(session), for_update=True)
    require(day.state == "Closed" and manager != day.agent)
    reason = text(reason, 500)
    name = frappe.db.get_value("Field Sales Settlement", {"workday": day.name})
    require(name)
    row = frappe.get_doc("Field Sales Settlement", name, for_update=True)
    if row.reconciliation:
        require(row.approved_by == manager and row.reason == reason)
        return row.reconciliation
    idle(settings, day.warehouse)
    require(
        row.state == "Review"
        and row.expected_stock
        and not frappe.db.exists(
            "Field Sales Session",
            {"warehouse": day.warehouse, "creation": [">", day.creation]},
        ),
        "A newer session requires review",
    )
    variance = item_codes.keyed(json.loads(row.variance))
    stock = inventory(day.warehouse, True, physical=True)
    require(
        variance and stock == item_codes.keyed(json.loads(row.expected_stock)), "Recount vehicle stock"
    )
    available = inventory(day.warehouse, True)
    lines = []
    for sku, delta in variance.items():
        b = frappe.db.get_value(
            "Bin",
            {"item_code": sku, "warehouse": day.warehouse},
            ["actual_qty", "valuation_rate"],
            as_dict=True,
        )
        require(
            b
            and b.actual_qty == stock[sku]
            and b.valuation_rate > 0
            and available.get(sku) == stock[sku],
            "Stock is reserved or valuation is missing",
        )
        lines.append(
            dict(
                item_code=sku,
                warehouse=day.warehouse,
                qty=integer(stock[sku] + delta),
                valuation_rate=b.valuation_rate,
            )
        )
    company = frappe.get_doc("Company", settings.company)
    doc = submit(
        "Stock Reconciliation",
        company=settings.company,
        purpose="Stock Reconciliation",
        items=lines,
        expense_account=company.stock_adjustment_account,
        cost_center=company.cost_center,
    )
    require(
        all(
            inventory(day.warehouse, physical=True)[sku] == stock[sku] + delta
            for sku, delta in variance.items()
        )
    )
    row.update(
        dict(
            reconciliation=doc.name,
            approved_by=manager,
            reason=reason,
            state="Cash Review" if row.difference else "Adjusted",
        )
    )
    row.save(ignore_permissions=True)
    return doc.name


@frappe.whitelist(methods=["POST"])
def request_transfer(
    id: str,
    source: str,
    destination: str,
    sku: str,
    qty: int,
    reason: str,
    deviceId: str = "",
):
    from .install import STOCK, REP
    from .access import authorized, scope
    from .approvals import request

    cfg = configuration()
    authorized(STOCK, REP)
    if (
        deviceId
        or REP in frappe.get_roles(frappe.session.user)
        and frappe.session.user != "Administrator"
    ):
        require(scope(deviceId).warehouse == source)
    else:
        authorized(STOCK)
    check_vehicle(cfg, text(source))
    check_vehicle(cfg, text(destination))
    require(source != destination)
    return request(
        "stock_transfer",
        source,
        text(reason, 400),
        dict(
            source=source,
            destination=destination,
            sku=text(sku),
            qty=integer(qty, 1, 100000),
        ),
        key=identity(id),
    )


def decide(row, approved, reason):
    if not approved:
        return ""
    data = item_codes.normalize(json.loads(row.data))
    if row.kind == "vehicle_load":
        return _load(configuration(), row.requester, row.name, data, post=True)
    if row.kind == "stock_discrepancy":
        if data.get("opening"):
            # Acknowledge the variance. A later physical reconciliation needs current balances.
            return (
                "Opening discrepancy reviewed. Recount at handover before adjustment."
            )
        from .access import authorized
        from .install import MANAGER

        return correct(
            authorized(MANAGER, restricted=True),
            row.subject,
            reason or "Approved closing count",
        )
    if row.kind == "cash_handover":
        receipt = frappe.get_doc("Field Sales Settlement", row.subject, for_update=True)
        require(receipt.agent == row.requester and not receipt.cash_confirmed_by)
        require(
            not receipt.difference or reason,
            "Explain the cash difference before confirmation",
        )
        receipt.cash_confirmed_by = frappe.session.user
        receipt.cash_confirmed_at = frappe.utils.now_datetime()
        receipt.save(ignore_permissions=True)
        return receipt.name
    require(row.kind == "stock_transfer")
    cfg = configuration()
    source, target, sku, qty = (
        data["source"],
        data["destination"],
        data["sku"],
        integer(data["qty"], 1, 100000),
    )
    require(source != target)
    if frappe.db.exists("Mobile Sync Transaction", row.name):
        require(
            frappe.db.exists(
                "Vehicle Assignment",
                dict(agent=row.requester, warehouse=source, enabled=1),
            ),
            "Vehicle assignment has changed. Request the transfer again.",
        )
    for vehicle in sorted([source, target]):
        idle(cfg, vehicle)
    require(
        inventory(source, True).get(sku, 0) >= qty,
        "Insufficient free stock for transfer",
    )
    require(
        frappe.db.exists(
            "Item",
            dict(
                name=sku,
                is_stock_item=1,
                disabled=0,
                has_batch_no=0,
                has_serial_no=0,
                stock_uom=["in", ["Pcs", "Nos"]],
            ),
        )
    )
    return submit(
        "Stock Entry",
        company=cfg.company,
        stock_entry_type="Material Transfer",
        items=[dict(item_code=sku, qty=qty, s_warehouse=source, t_warehouse=target)],
    ).name


def vehicle_load(ctx, payload, record):
    """Called only after push locks the assigned device, vehicle and active shift."""
    from .policy import config

    require(payload.get("destination") == ctx.warehouse, "Use your assigned vehicle")
    data = dict(
        source=payload.get("source"), destination=ctx.warehouse,
        lines=payload.get("lines"), session=record.session_id,
    )
    return _load(ctx.settings, ctx.user, record.name, data,
                 post=config().get("immediateVehicleLoad") is True)


def _load(settings, agent, key, data, *, post):
    from .access import consistent
    from .approvals import request
    from .catalog import valid_depot

    source, target = data["source"], data["destination"]
    assignment = frappe.get_doc("Vehicle Assignment", agent, for_update=True)
    day = frappe.get_doc("Field Sales Session", data["session"], for_update=True)
    consistent(
        assignment.enabled and assignment.warehouse == target
        and day.agent == agent and day.state == "Open" and day.active_vehicle == target
        and source == settings.finished and valid_depot(settings),
        "Depot or assigned vehicle changed. Contact the warehouse.",
    )
    check_vehicle(settings, target)
    lines = data["lines"]
    require(isinstance(lines, list) and 0 < len(lines) <= 200, "Choose 1 to 200 items")
    counts = {}
    for line in lines:
        require(isinstance(line, dict) and set(line) == {"sku", "qty"})
        sku = text(line["sku"])
        require(sku == line["sku"] and sku not in counts, "Duplicate or invalid load item")
        counts[sku] = integer(line["qty"], 1, 100000)
    eligible = {p["sku"] for p in catalogue(frappe._dict(settings=settings, warehouse=target))
                if not p.get("catalogOnly") and not p.get("batch")}
    consistent(counts.keys() <= eligible, "Load contains an unavailable or unsupported item.")
    free = inventory(source, True)
    consistent(
        all(free.get(sku, 0) >= qty for sku, qty in counts.items()),
        "Insufficient unreserved depot stock. Ask the warehouse to replenish stock.",
    )
    if not post:
        return request("vehicle_load", target, "On-duty depot load", data, key=key)
    items = [dict(item_code=sku, qty=qty, s_warehouse=source, t_warehouse=target)
             for sku, qty in sorted(counts.items())]
    return _post_transfer(settings, frappe.session.user, key, target, "Load", counts, source, target, items)
