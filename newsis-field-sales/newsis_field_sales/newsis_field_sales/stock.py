"""Vehicle allocation changes between shifts. No writes to bins or ledgers."""

import json
import frappe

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


def idle(settings, vehicle):
    check_vehicle(settings, vehicle)
    frappe.get_doc("Warehouse", vehicle, for_update=True)
    require(
        not frappe.db.exists("Field Sales Session", dict(active_vehicle=vehicle)),
        "Finish the open vehicle session first",
    )


def transfer(officer, key, vehicle, direction, quantities):
    identity(key)
    settings = configuration()
    require(direction in ("Load", "Unload") and 0 < len(quantities) <= 200)
    counts = {text(sku): integer(qty, 1, 100000) for sku, qty in quantities.items()}
    require(len(counts) == len(quantities))
    check_vehicle(settings, vehicle)
    if frappe.db.exists("Vehicle Loading Sheet", key):
        previous = frappe.get_doc("Vehicle Loading Sheet", key)
        doc = frappe.get_doc("Stock Entry", previous.stock_entry)
        require(
            (previous.warehouse, previous.direction, previous.officer)
            == (vehicle, direction, officer)
            and {row.item_code: row.qty for row in doc.items} == counts
            and doc.docstatus == 1,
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
    doc = submit(
        "Stock Entry",
        company=settings.company,
        stock_entry_type="Material Transfer",
        items=items,
    )
    require(
        all(
            row.s_warehouse == source
            and row.t_warehouse == target
            and row.transfer_qty == counts.get(row.item_code)
            for row in doc.items
        )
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
    variance = json.loads(row.variance)
    stock = inventory(day.warehouse, True)
    require(
        variance and stock == json.loads(row.expected_stock), "Recount vehicle stock"
    )
    lines = []
    for sku, delta in variance.items():
        b = frappe.db.get_value(
            "Bin",
            {"item_code": sku, "warehouse": day.warehouse},
            ["actual_qty", "valuation_rate"],
            as_dict=True,
        )
        require(
            b and b.actual_qty == stock[sku] and b.valuation_rate > 0,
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
            inventory(day.warehouse)[sku] == stock[sku] + delta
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
