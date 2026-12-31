"""Empty bottle returns: invoice credit, vehicle custody, Bottle Store receiving and reuse inspection.

Every stock effect is a submitted ERPNext Stock Entry and every credit is a submitted
Journal Entry. Nothing writes a Bin, ledger or outstanding amount directly.

Locations (all configured in Bottle Return Settings):

* each sales vehicle has its own empty bottle warehouse, separate from the vehicle's
  saleable stock so shift counts and sale availability are unaffected;
* a transit warehouse holds bottles a representative has sent until the storekeeper
  checks them;
* the Bottle Store is split into an awaiting-inspection location and the approved
  Bottle Store that manufacturing issues from.

Only this module may move bottle stock out of an empty bottle, transit or
awaiting-inspection warehouse, so uninspected bottles can never reach production.
"""

import frappe
from frappe.utils import now_datetime, today

from . import bottle_rules as rules
from .access import (
    authorized,
    cents,
    check_vehicle,
    consistent,
    identity,
    insert,
    integer,
    money,
    require,
    text,
)
from .catalog import inventory
from .install import ACCOUNTS, MANAGER, STOCK

FLAG = "newsis_bottle_flow"
VALUATION_FIXED = "Fixed rate per bottle type"
MANUFACTURING = (
    "Material Transfer for Manufacture",
    "Manufacture",
    "Material Consumption for Manufacture",
)


def _rule(function, *args):
    try:
        return function(*args)
    except rules.BottleRuleError as exc:
        raise frappe.ValidationError(str(exc)) from None


# ---------------------------------------------------------------- configuration


def installed():
    """False until bench migrate has created the bottle DocTypes on this site.

    The release can switch application code before an operator migrates. Hooks on
    core vouchers and the device download must then behave exactly as before.
    """
    return bool(frappe.db.table_exists("Bottle Return") and frappe.db.table_exists("Bottle Type"))


def settings(required=True):
    if not installed():
        require(not required, "Bottle returns are not enabled")
        return None
    doc = frappe.get_single("Bottle Return Settings")
    if not doc.enabled:
        require(not required, "Bottle returns are not enabled")
        return None
    return doc


def _warehouse(name, company, label):
    require(
        name
        and frappe.db.exists(
            "Warehouse", dict(name=name, company=company, is_group=0, disabled=0)
        ),
        f"Configure the {label} in Bottle Return Settings",
    )
    return name


def locations(config, field_settings):
    """Validated bottle locations. None of them may be a sales or finished goods store."""
    company = field_settings.company
    found = frappe._dict(
        transit=_warehouse(config.transit_warehouse, company, "bottles in transit warehouse"),
        quarantine=_warehouse(config.quarantine_warehouse, company, "awaiting inspection warehouse"),
        store=_warehouse(config.bottle_store, company, "approved Bottle Store"),
        rejected=config.rejected_warehouse
        and _warehouse(config.rejected_warehouse, company, "rejected bottle warehouse"),
    )
    fixed = [found.transit, found.quarantine, found.store, found.rejected]
    sales = {
        field_settings.vehicle_one,
        field_settings.vehicle_two,
        field_settings.finished,
        field_settings.damaged,
        "FINISHED GOODS STORES - NCH",
    }
    named = [w for w in fixed if w]
    require(
        len(set(named)) == len(named) and not sales.intersection(named),
        "Use separate bottle warehouses, never a sales or finished goods store",
    )
    return found


def empties(config, field_settings, vehicle):
    """The empty bottle warehouse assigned to one sales vehicle."""
    check_vehicle(field_settings, vehicle)
    rows = [row.empties_warehouse for row in config.vehicles if row.vehicle == vehicle]
    require(len(rows) == 1, "Assign an empty bottle warehouse to this vehicle")
    store = _warehouse(rows[0], field_settings.company, "vehicle empty bottle warehouse")
    named = locations(config, field_settings)
    require(
        store != vehicle
        and store not in (named.transit, named.quarantine, named.store, named.rejected)
        and store
        not in (
            field_settings.vehicle_one,
            field_settings.vehicle_two,
            field_settings.finished,
            field_settings.damaged,
        ),
        "Keep empty bottles in their own vehicle warehouse",
    )
    return store


def controlled(config):
    """Warehouses only the bottle workflow may issue from."""
    names = {row.empties_warehouse for row in config.vehicles if row.empties_warehouse}
    names.update(w for w in (config.transit_warehouse, config.quarantine_warehouse) if w)
    return names


def _account(name, company, label):
    require(
        name
        and frappe.db.exists(
            "Account", dict(name=name, company=company, is_group=0, disabled=0)
        ),
        f"Configure the {label} in Bottle Return Settings",
    )
    return name


def _cost_center(config, company):
    return config.cost_center or frappe.get_cached_value("Company", company, "cost_center")


def types():
    """Enabled bottle types keyed by item code, base value in cents."""
    rows = frappe.get_all(
        "Bottle Type",
        filters={"enabled": 1},
        fields=["item_code", "bottle_size_ml", "base_value", "valuation_rate"],
        order_by="bottle_size_ml asc, item_code asc",
    )
    if not rows:
        return {}
    items = {
        item.name: item
        for item in frappe.get_all(
            "Item",
            filters={
                "name": ["in", [row.item_code for row in rows]],
                "disabled": 0,
                "is_stock_item": 1,
                "has_batch_no": 0,
                "has_serial_no": 0,
            },
            fields=["name", "item_name", "stock_uom"],
        )
    }
    result = {}
    for row in rows:
        item = items.get(row.item_code)
        if not item:
            continue  # Disabled or unsuitable items never accept returns.
        result[row.item_code] = dict(
            sku=row.item_code,
            name=item.item_name or row.item_code,
            sizeMl=int(row.bottle_size_ml or 0),
            baseValue=cents(row.base_value),
            valuationRate=cents(row.valuation_rate),
            unit=item.stock_uom,
        )
    return result


def _valuation(config, kind):
    if config.valuation_mode == VALUATION_FIXED:
        require(kind["valuationRate"] > 0, "Set a returned bottle valuation rate for " + kind["sku"])
        return kind["valuationRate"]
    # Default: returned bottles enter stock at zero cost. The customer credit is a
    # separate expense and is never treated as the bottle's manufacturing cost.
    return 0


def _post(company, purpose, items, remark):
    """Submit one Stock Entry through the native validation and stock ledger."""
    doc = frappe.get_doc(
        doctype="Stock Entry",
        company=company,
        stock_entry_type=purpose,
        purpose=purpose,
        posting_date=today(),
        remarks=remark,
        items=items,
    )
    previous = frappe.flags.get(FLAG)
    frappe.flags[FLAG] = doc
    try:
        doc.insert(ignore_permissions=True)
        doc.submit()
    finally:
        frappe.flags[FLAG] = previous
    require(doc.docstatus == 1 and doc.purpose == purpose, "ERP bottle stock entry was not submitted")
    return doc


def _cancel(doctype, name):
    doc = frappe.get_doc(doctype, name, for_update=True)
    if doc.docstatus != 1:
        return False
    previous = frappe.flags.get(FLAG)
    frappe.flags[FLAG] = doc
    try:
        doc.flags.ignore_permissions = True
        doc.cancel()
    finally:
        frappe.flags[FLAG] = previous
    return True


def _receipt_rows(config, kinds, quantities, warehouse, account, cost_center):
    rows = []
    for sku, qty in sorted(quantities.items()):
        rate = _valuation(config, kinds[sku])
        rows.append(
            dict(
                item_code=sku,
                qty=qty,
                t_warehouse=warehouse,
                basic_rate=money(rate),
                allow_zero_valuation_rate=int(rate == 0),
                expense_account=account,
                cost_center=cost_center,
                conversion_factor=1,
            )
        )
    return rows


# ---------------------------------------------------------------- device snapshot


def snapshot(ctx):
    """Bottle types, vehicle empty balance and recent transfers for the assigned vehicle."""
    config = settings(required=False)
    if not config:
        return {}
    try:
        store = empties(config, ctx.settings, ctx.warehouse)
        locations(config, ctx.settings)
    except frappe.ValidationError:
        return {}  # Incomplete setup keeps the feature hidden on the device.
    kinds = types()
    if not kinds:
        return {}
    balance = inventory(store, physical=True)
    transfers = []
    for doc in frappe.get_all(
        "Bottle Transfer",
        filters={"agent": ctx.user},
        fields=["name", "sent_at", "state", "store_remark"],
        order_by="creation desc",
        limit=20,
    ):
        lines = frappe.get_all(
            "Bottle Transfer Item",
            filters={"parent": doc.name, "parenttype": "Bottle Transfer"},
            fields=["item_code", "sent_qty", "received_qty", "shortage_qty", "excess_qty"],
            order_by="idx asc",
        )
        transfers.append(
            dict(
                id=doc.name,
                at=str(doc.sent_at),
                status=doc.state,
                note=doc.store_remark or "",
                lines=[
                    dict(
                        sku=row.item_code,
                        sent=row.sent_qty,
                        received=row.received_qty,
                        shortage=row.shortage_qty,
                        excess=row.excess_qty,
                    )
                    for row in lines
                ],
            )
        )
    return dict(
        bottleTypes=[
            dict(sku=k["sku"], name=k["name"], sizeMl=k["sizeMl"], baseValue=k["baseValue"])
            for k in kinds.values()
        ],
        bottleStock={sku: int(balance.get(sku, 0)) for sku in kinds},
        bottleTransfers=transfers,
    )


# ---------------------------------------------------------------- sale


def prepare_sale(ctx, payload, total):
    """Validate the bottle rows of a sale before the invoice exists. None when absent."""
    raw = payload.get("bottleReturns")
    if raw is None:
        return None
    config = settings()
    company = ctx.settings.company
    kinds = types()
    lines, credit = _rule(rules.parse_returns, raw, kinds, total)
    store = empties(config, ctx.settings, ctx.warehouse)
    locations(config, ctx.settings)
    _account(config.credit_account, company, "bottle return credit account")
    for line in lines:
        _valuation(config, kinds[line["sku"]])
    return frappe._dict(config=config, kinds=kinds, lines=lines, credit=credit, empties=store)


def post_sale(ctx, plan, invoice, record):
    """Credit the invoice and receive the bottles into the vehicle, once per sale event."""
    from .returns import _due

    require(not frappe.db.exists("Bottle Return", record.name), "Bottle return already posted")
    config = plan.config
    company = ctx.settings.company
    cost_center = _cost_center(config, company)
    journal = None
    if plan.credit:
        before = _due(invoice.name)
        consistent(plan.credit <= before, "Invoice balance changed. Review the bottle credit.")
        journal = insert(
            "Journal Entry",
            company=company,
            posting_date=today(),
            voucher_type="Credit Note",
            user_remark=f"Field Sales bottle return credit {record.name}",
            accounts=[
                dict(
                    account=invoice.debit_to,
                    party_type="Customer",
                    party=invoice.customer,
                    reference_type="Sales Invoice",
                    reference_name=invoice.name,
                    credit_in_account_currency=money(plan.credit),
                    exchange_rate=1,
                ),
                dict(
                    account=config.credit_account,
                    debit_in_account_currency=money(plan.credit),
                    cost_center=cost_center,
                    exchange_rate=1,
                ),
            ],
        )
        journal.submit()
        require(
            journal.docstatus == 1 and _due(invoice.name) == before - plan.credit,
            "ERP bottle credit differs from the request",
        )
    entry = _post(
        company,
        "Material Receipt",
        _receipt_rows(
            config,
            plan.kinds,
            {line["sku"]: line["qty"] for line in plan.lines},
            plan.empties,
            config.credit_account,
            cost_center,
        ),
        f"Field Sales bottle return {record.name} on {invoice.name}",
    )
    doc = insert(
        "Bottle Return",
        event_id=record.name,
        sales_invoice=invoice.name,
        customer=invoice.customer,
        agent=ctx.user,
        sales_person=ctx.salesperson,
        vehicle=ctx.warehouse,
        empties_warehouse=plan.empties,
        occurred=record.occurred,
        invoice_total=money(cents(invoice.grand_total)),
        total_credit=money(plan.credit),
        net_payable=money(cents(invoice.grand_total) - plan.credit),
        journal_entry=journal.name if journal else None,
        stock_entry=entry.name,
        state="Posted",
        items=[
            dict(
                item_code=line["sku"],
                bottle_size_ml=plan.kinds[line["sku"]]["sizeMl"],
                qty=line["qty"],
                base_value=money(line["baseValue"]),
                master_value=money(line["masterValue"]),
                return_value=money(line["value"]),
                difference=line["difference"] / 100,
                credit=money(line["credit"]),
                reason=line["reason"],
            )
            for line in plan.lines
        ],
    )
    return doc


# ---------------------------------------------------------------- reversal


def reverse_return(name, user, reason):
    """Cancel the bottle credit and vehicle receipt exactly once, keeping the record."""
    doc = frappe.get_doc("Bottle Return", name, for_update=True)
    if not rules.reversal_allowed(doc.state):
        return doc
    from erpnext.stock.stock_ledger import NegativeStockError

    if doc.stock_entry:
        try:
            _cancel("Stock Entry", doc.stock_entry)
        except NegativeStockError:
            consistent(
                False,
                "These bottles have already left the vehicle. Reverse the bottle transfer first.",
            )
    if doc.journal_entry:
        _cancel("Journal Entry", doc.journal_entry)
    doc.update(
        dict(
            state="Reversed",
            reversed_by=user,
            reversed_at=now_datetime(),
            reversal_reason=reason,
        )
    )
    doc.save(ignore_permissions=True)
    return doc


def reverse(returnId, reason):
    manager = authorized(MANAGER)
    doc = frappe.get_doc("Bottle Return", identity(returnId), for_update=True)
    reason = text(reason, 500)
    if doc.state == "Reversed":
        require(doc.reversal_reason == reason, "This bottle return is already reversed")
        return _return_view(doc)
    require(manager != doc.agent, "Another user must reverse this bottle return")
    return _return_view(reverse_return(doc.name, manager, reason))


def invoice_cancelled(doc, method=None):
    """Sales Invoice before_cancel: reverse its bottle credit and receipt with the invoice."""
    if not installed():
        return
    for name in frappe.get_all(
        "Bottle Return", filters={"sales_invoice": doc.name, "state": "Posted"}, pluck="name"
    ):
        reverse_return(name, frappe.session.user, "Sales invoice cancelled")


def _return_view(doc):
    return dict(
        id=doc.name,
        invoice=doc.sales_invoice,
        customer=doc.customer,
        user=doc.agent,
        credit=cents(doc.total_credit),
        status=doc.state,
        reversedBy=doc.reversed_by or "",
    )


# ---------------------------------------------------------------- transfer to the Bottle Store


def dispatch(ctx, p, record):
    """Outbox handler for ``bottle_transfer``: vehicle empties to transit, awaiting the storekeeper."""
    require(isinstance(p, dict) and set(p) <= {"lines", "remark"}, "Check the bottle transfer")
    config = settings()
    company = ctx.settings.company
    named = locations(config, ctx.settings)
    store = empties(config, ctx.settings, ctx.warehouse)
    kinds = types()
    available = inventory(store, lock=True, physical=True)
    counts = _rule(rules.dispatch_lines, p.get("lines"), kinds, available)
    remark = text(p.get("remark"), 500, True)
    entry = _post(
        company,
        "Material Transfer",
        [
            dict(item_code=sku, qty=qty, s_warehouse=store, t_warehouse=named.transit)
            for sku, qty in sorted(counts.items())
        ],
        f"Field Sales bottle transfer {record.name} awaiting Bottle Store check",
    )
    insert(
        "Bottle Transfer",
        transfer_id=record.name,
        agent=ctx.user,
        vehicle=ctx.warehouse,
        source_warehouse=store,
        transit_warehouse=named.transit,
        destination_warehouse=named.quarantine,
        sent_at=record.occurred,
        state="Pending Acceptance",
        remark=remark,
        dispatch_entry=entry.name,
        items=[dict(item_code=sku, sent_qty=qty) for sku, qty in sorted(counts.items())],
    )
    return entry.name


def _counts(raw):
    require(isinstance(raw, dict) and 0 < len(raw) <= rules.MAX_LINES, "Enter the counted quantities")
    return {text(sku): value for sku, value in raw.items()}


def accept(transferId, received, remark=""):
    """Storekeeper's physical check. Only accepted quantities enter the Bottle Store."""
    from .access import configuration

    officer = authorized(STOCK)
    field_settings = configuration()
    config = settings()
    named = locations(config, field_settings)
    doc = frappe.get_doc("Bottle Transfer", identity(transferId), for_update=True)
    counts = _counts(received)
    remark = text(remark, 500, True)
    stored = {row.item_code: row.received_qty for row in doc.items}
    if doc.state == "Accepted":
        require(
            doc.accepted_by == officer
            and set(counts) <= set(stored)
            and stored == {sku: counts.get(sku, 0) for sku in stored},
            "This transfer has already been checked",
        )
        return transfer_view(doc)
    require(doc.state == "Pending Acceptance", "This transfer is already closed")
    require(officer != doc.agent, "Another user must check the bottles")
    kinds = types()
    sent = {row.item_code: row.sent_qty for row in doc.items}
    rows = _rule(rules.receipt, sent, counts, set(kinds))
    company = field_settings.company
    cost_center = _cost_center(config, company)
    accepted = {sku: r["accepted"] for sku, r in rows.items() if r["accepted"]}
    shortage = {sku: r["shortage"] for sku, r in rows.items() if r["shortage"]}
    excess = {sku: r["excess"] for sku, r in rows.items() if r["excess"]}
    if shortage or excess:
        _account(config.adjustment_account, company, "bottle stock adjustment account")
    if accepted:
        doc.receipt_entry = _post(
            company,
            "Material Transfer",
            [
                dict(item_code=sku, qty=qty, s_warehouse=doc.transit_warehouse, t_warehouse=named.quarantine)
                for sku, qty in sorted(accepted.items())
            ],
            f"Bottle transfer {doc.name} received, awaiting inspection",
        ).name
    if shortage:
        doc.shortage_entry = _post(
            company,
            "Material Issue",
            [
                dict(
                    item_code=sku,
                    qty=qty,
                    s_warehouse=doc.transit_warehouse,
                    expense_account=config.adjustment_account,
                    cost_center=cost_center,
                )
                for sku, qty in sorted(shortage.items())
            ],
            f"Bottle transfer {doc.name} shortage recorded by {officer}",
        ).name
    if excess:
        doc.excess_entry = _post(
            company,
            "Material Receipt",
            _receipt_rows(config, kinds, excess, named.quarantine, config.adjustment_account, cost_center),
            f"Bottle transfer {doc.name} excess recorded by {officer}",
        ).name
    existing = {row.item_code: row for row in doc.items}
    for sku, r in rows.items():
        row = existing.get(sku) or doc.append("items", dict(item_code=sku, sent_qty=0))
        row.received_qty = r["received"]
        row.accepted_qty = r["accepted"]
        row.shortage_qty = r["shortage"]
        row.excess_qty = r["excess"]
    doc.update(
        dict(state="Accepted", accepted_by=officer, accepted_at=now_datetime(), store_remark=remark)
    )
    doc.save(ignore_permissions=True)
    return transfer_view(doc)


def reject(transferId, reason):
    """Return a whole transfer to the vehicle when the storekeeper cannot accept it."""
    from .access import configuration

    officer = authorized(STOCK)
    field_settings = configuration()
    settings()
    doc = frappe.get_doc("Bottle Transfer", identity(transferId), for_update=True)
    reason = text(reason, 500)
    if doc.state == "Rejected":
        require(doc.accepted_by == officer and doc.store_remark == reason, "This transfer is already rejected")
        return transfer_view(doc)
    require(doc.state == "Pending Acceptance", "This transfer is already closed")
    require(officer != doc.agent, "Another user must check the bottles")
    doc.return_entry = _post(
        field_settings.company,
        "Material Transfer",
        [
            dict(item_code=row.item_code, qty=row.sent_qty, s_warehouse=doc.transit_warehouse,
                 t_warehouse=doc.source_warehouse)
            for row in doc.items
            if row.sent_qty
        ],
        f"Bottle transfer {doc.name} rejected by the Bottle Store and returned to the vehicle",
    ).name
    doc.update(dict(state="Rejected", accepted_by=officer, accepted_at=now_datetime(), store_remark=reason))
    doc.save(ignore_permissions=True)
    return transfer_view(doc)


def transfer_view(doc):
    return dict(
        id=doc.name,
        user=doc.agent,
        vehicle=doc.vehicle,
        source=doc.source_warehouse,
        destination=doc.destination_warehouse,
        sentAt=str(doc.sent_at),
        status=doc.state,
        checkedBy=doc.accepted_by or "",
        checkedAt=str(doc.accepted_at or ""),
        remark=doc.remark or "",
        storeRemark=doc.store_remark or "",
        lines=[
            dict(
                sku=row.item_code,
                sent=row.sent_qty,
                received=row.received_qty,
                accepted=row.accepted_qty,
                shortage=row.shortage_qty,
                excess=row.excess_qty,
            )
            for row in doc.items
        ],
    )


# ---------------------------------------------------------------- inspection and reuse


def inspect(inspectionId, decisions, remark=""):
    """Approve cleaned bottles for reuse. Only approved bottles reach the Bottle Store."""
    from .access import configuration

    officer = authorized(STOCK)
    field_settings = configuration()
    config = settings()
    named = locations(config, field_settings)
    key = identity(inspectionId)
    require(isinstance(decisions, dict), "Enter the inspected quantities")
    wanted = {text(sku): value for sku, value in decisions.items()}
    remark = text(remark, 500, True)
    if frappe.db.exists("Bottle Inspection", key):
        doc = frappe.get_doc("Bottle Inspection", key)
        require(
            doc.inspector == officer
            and {row.item_code: dict(approved=row.approved_qty, rejected=row.rejected_qty) for row in doc.items}
            == {sku: dict(approved=d.get("approved", 0), rejected=d.get("rejected", 0)) for sku, d in wanted.items()},
            "Inspection ID conflict",
        )
        return inspection_view(doc)
    kinds = types()
    available = inventory(named.quarantine, lock=True, physical=True)
    rows = _rule(rules.inspection, available, wanted, set(kinds))
    company = field_settings.company
    cost_center = _cost_center(config, company)
    approved = {sku: r["approved"] for sku, r in rows.items() if r["approved"]}
    rejected = {sku: r["rejected"] for sku, r in rows.items() if r["rejected"]}
    approval_entry = rejection_entry = None
    if approved:
        approval_entry = _post(
            company,
            "Material Transfer",
            [
                dict(item_code=sku, qty=qty, s_warehouse=named.quarantine, t_warehouse=named.store)
                for sku, qty in sorted(approved.items())
            ],
            f"Bottle inspection {key} approved for reuse by {officer}",
        ).name
    if rejected:
        if named.rejected:
            items = [
                dict(item_code=sku, qty=qty, s_warehouse=named.quarantine, t_warehouse=named.rejected)
                for sku, qty in sorted(rejected.items())
            ]
            purpose = "Material Transfer"
        else:
            _account(config.adjustment_account, company, "bottle stock adjustment account")
            items = [
                dict(
                    item_code=sku,
                    qty=qty,
                    s_warehouse=named.quarantine,
                    expense_account=config.adjustment_account,
                    cost_center=cost_center,
                )
                for sku, qty in sorted(rejected.items())
            ]
            purpose = "Material Issue"
        rejection_entry = _post(company, purpose, items, f"Bottle inspection {key} rejected by {officer}").name
    doc = insert(
        "Bottle Inspection",
        inspection_id=key,
        inspector=officer,
        inspected_at=now_datetime(),
        source_warehouse=named.quarantine,
        approved_warehouse=named.store,
        rejected_warehouse=named.rejected or None,
        approval_entry=approval_entry,
        rejection_entry=rejection_entry,
        remark=remark,
        items=[
            dict(item_code=sku, approved_qty=r["approved"], rejected_qty=r["rejected"])
            for sku, r in rows.items()
        ],
    )
    return inspection_view(doc)


def inspection_view(doc):
    return dict(
        id=doc.name,
        inspector=doc.inspector,
        at=str(doc.inspected_at),
        lines=[dict(sku=row.item_code, approved=row.approved_qty, rejected=row.rejected_qty) for row in doc.items],
    )


# ---------------------------------------------------------------- master values


def set_value(sku, baseValue):
    """Only a manager changes a base value. Version tracking keeps the history."""
    authorized(MANAGER)
    doc = frappe.get_doc("Bottle Type", text(sku), for_update=True)
    value = integer(baseValue, 0, rules.MAX_VALUE)
    if cents(doc.base_value) != value:
        doc.base_value = money(value)
        doc.save(ignore_permissions=True)
    return dict(sku=doc.name, baseValue=cents(doc.base_value))


# ---------------------------------------------------------------- guards


def _bottle_codes():
    return set(frappe.get_all("Bottle Type", pluck="name"))


def guard_stock_entry(doc, method=None):
    """Stock Entry validate/before_cancel: only the bottle workflow moves controlled bottle stock."""
    if frappe.flags.get(FLAG) is doc or not installed():
        return
    config = frappe.get_single("Bottle Return Settings")
    names = controlled(config)
    codes = _bottle_codes()
    if not names or not codes:
        return
    if method == "before_cancel":
        linked = any(
            frappe.db.exists(dt, {field: doc.name})
            for dt, fields in (
                ("Bottle Return", ("stock_entry",)),
                ("Bottle Transfer", ("dispatch_entry", "receipt_entry", "shortage_entry", "excess_entry", "return_entry")),
                ("Bottle Inspection", ("approval_entry", "rejection_entry")),
            )
            for field in fields
        )
        if linked:
            frappe.throw("Use the bottle return workflow to reverse this stock entry.")
        return
    rows = [(row.item_code, row.s_warehouse) for row in doc.items]
    blocked = rules.blocked_issues(doc.purpose, rows, codes, names)
    receipts = [
        (row.item_code, row.t_warehouse)
        for row in doc.items
        if row.item_code in codes and row.t_warehouse in names
    ]
    if blocked:
        frappe.throw(
            "Bottles in a vehicle, in transit or awaiting inspection cannot be issued. "
            "Inspect and approve them for reuse first: "
            + ", ".join(f"{code} from {source}" for code, source in blocked)
        )
    if receipts:
        frappe.throw(
            "Bottle return locations are maintained by the bottle return workflow: "
            + ", ".join(f"{code} to {target}" for code, target in receipts)
        )


def guard_journal_entry(doc, method=None):
    """A bottle credit is reversed only through the controlled reversal."""
    if frappe.flags.get(FLAG) is doc or not installed():
        return
    if frappe.db.exists("Bottle Return", {"journal_entry": doc.name, "state": "Posted"}):
        frappe.throw("Reverse the bottle return to cancel its credit.")


def guard_work_order(doc, method=None):
    """Production may only plan bottles from the approved Bottle Store."""
    if not installed():
        return
    config = frappe.get_single("Bottle Return Settings")
    names = controlled(config)
    codes = _bottle_codes()
    if not names or not codes:
        return
    blocked = [
        row.item_code
        for row in doc.get("required_items") or []
        if row.item_code in codes and (row.source_warehouse or doc.get("source_warehouse")) in names
    ]
    if blocked:
        frappe.throw(
            "Issue bottles to production from the approved Bottle Store only: " + ", ".join(blocked)
        )


# ---------------------------------------------------------------- management desk and reports


def desk():
    """Storekeeper and manager workload: pending transfers, inspection backlog and master values."""
    from .access import configuration

    user = authorized(MANAGER, STOCK, ACCOUNTS)
    roles = set(frappe.get_roles(user))
    field_settings = configuration()
    config = settings(required=False)
    if not config:
        return dict(enabled=False)
    named = locations(config, field_settings)
    kinds = types()
    pending = [
        transfer_view(frappe.get_doc("Bottle Transfer", name))
        for name in frappe.get_all(
            "Bottle Transfer",
            filters={"state": "Pending Acceptance"},
            pluck="name",
            order_by="sent_at asc",
            limit=100,
        )
    ]
    awaiting = inventory(named.quarantine, physical=True)
    returns = [
        _return_view(frappe.get_doc("Bottle Return", name))
        for name in frappe.get_all("Bottle Return", pluck="name", order_by="creation desc", limit=50)
    ]
    return dict(
        enabled=True,
        user=user,
        canEditValues=bool(roles.intersection({MANAGER, "System Manager"})),
        types=[
            dict(sku=k["sku"], name=k["name"], sizeMl=k["sizeMl"], baseValue=k["baseValue"])
            for k in kinds.values()
        ],
        pendingTransfers=pending,
        awaitingInspection=[
            dict(sku=sku, qty=int(awaiting.get(sku, 0))) for sku in kinds if awaiting.get(sku, 0)
        ],
        recentReturns=returns,
    )


REPORTS = (
    "vehicle_stock",
    "customer_returns",
    "transfers",
    "store_balance",
    "overrides",
    "manufacturing_issues",
)


def report(name, fromDate="", toDate=""):
    from .access import configuration

    authorized(MANAGER, STOCK, ACCOUNTS)
    require(name in REPORTS, "Unknown bottle report")
    field_settings = configuration()
    config = settings()
    start = text(fromDate, 10, True) or "2000-01-01"
    end = text(toDate, 10, True) or "2999-12-31"
    require(start <= end, "Check the report dates")
    kinds = types()
    size = {sku: k["sizeMl"] for sku, k in kinds.items()}
    builders = {
        "vehicle_stock": _report_vehicle_stock,
        "customer_returns": _report_customer_returns,
        "transfers": _report_transfers,
        "store_balance": _report_store_balance,
        "overrides": _report_overrides,
        "manufacturing_issues": _report_manufacturing_issues,
    }
    return dict(name=name, rows=builders[name](field_settings, config, kinds, size, start, end))


def _report_vehicle_stock(field_settings, config, kinds, size, start, end):
    reps = {}
    for row in frappe.get_all("Vehicle Assignment", filters={"enabled": 1}, fields=["agent", "warehouse"]):
        reps.setdefault(row.warehouse, []).append(row.agent)
    rows = []
    for mapping in config.vehicles:
        balance = inventory(mapping.empties_warehouse, physical=True)
        for sku in kinds:
            rows.append(
                dict(
                    vehicle=mapping.vehicle,
                    warehouse=mapping.empties_warehouse,
                    salesReps=", ".join(sorted(reps.get(mapping.vehicle, []))),
                    sku=sku,
                    sizeMl=size[sku],
                    qty=int(balance.get(sku, 0)),
                )
            )
    return rows


def _return_rows(start, end, overrides=False):
    head = frappe.qb.DocType("Bottle Return")
    item = frappe.qb.DocType("Bottle Return Item")
    query = (
        frappe.qb.from_(head)
        .join(item)
        .on((item.parent == head.name) & (item.parenttype == "Bottle Return"))
        .where((head.occurred >= start) & (head.occurred < end + " 23:59:59.999999"))
        .select(
            head.name, head.customer, head.sales_invoice, head.agent, head.vehicle, head.occurred, head.state,
            item.item_code, item.bottle_size_ml, item.qty, item.base_value, item.master_value,
            item.return_value, item.difference, item.credit, item.reason,
        )
        .orderby(head.occurred)
    )
    if overrides:
        query = query.where(item.return_value != item.base_value)
    return query.run(as_dict=True)


def _report_customer_returns(field_settings, config, kinds, size, start, end):
    return [
        dict(
            id=r.name, customer=r.customer, invoice=r.sales_invoice, user=r.agent, vehicle=r.vehicle,
            at=str(r.occurred), sku=r.item_code, sizeMl=r.bottle_size_ml, qty=r.qty,
            value=cents(r.return_value), credit=cents(r.credit), status=r.state,
        )
        for r in _return_rows(start, end)
    ]


def _report_overrides(field_settings, config, kinds, size, start, end):
    return [
        dict(
            id=r.name, customer=r.customer, invoice=r.sales_invoice, user=r.agent, at=str(r.occurred),
            sku=r.item_code, sizeMl=r.bottle_size_ml, qty=r.qty, baseValue=cents(r.base_value),
            masterValue=cents(r.master_value), value=cents(r.return_value),
            difference=cents(r.difference), reason=r.reason or "", status=r.state,
        )
        for r in _return_rows(start, end, overrides=True)
    ]


def _report_transfers(field_settings, config, kinds, size, start, end):
    head = frappe.qb.DocType("Bottle Transfer")
    item = frappe.qb.DocType("Bottle Transfer Item")
    rows = (
        frappe.qb.from_(head)
        .join(item)
        .on((item.parent == head.name) & (item.parenttype == "Bottle Transfer"))
        .where((head.sent_at >= start) & (head.sent_at < end + " 23:59:59.999999"))
        .select(
            head.name, head.agent, head.vehicle, head.source_warehouse, head.destination_warehouse,
            head.sent_at, head.state, head.accepted_by, head.accepted_at, item.item_code, item.sent_qty,
            item.received_qty, item.shortage_qty, item.excess_qty,
        )
        .orderby(head.sent_at)
    ).run(as_dict=True)
    return [
        dict(
            id=r.name, user=r.agent, vehicle=r.vehicle, source=r.source_warehouse,
            destination=r.destination_warehouse, sentAt=str(r.sent_at), status=r.state,
            checkedBy=r.accepted_by or "", checkedAt=str(r.accepted_at or ""), sku=r.item_code,
            sizeMl=size.get(r.item_code, 0), sent=r.sent_qty, received=r.received_qty,
            shortage=r.shortage_qty, excess=r.excess_qty,
        )
        for r in rows
    ]


def _report_store_balance(field_settings, config, kinds, size, start, end):
    named = locations(config, field_settings)
    stages = [
        ("In transit to Bottle Store", named.transit),
        ("Awaiting inspection", named.quarantine),
        ("Approved for reuse", named.store),
    ]
    if named.rejected:
        stages.append(("Rejected", named.rejected))
    rows = []
    for status, warehouse in stages:
        balance = inventory(warehouse, physical=True)
        for sku in kinds:
            rows.append(dict(status=status, warehouse=warehouse, sku=sku, sizeMl=size[sku],
                             qty=int(balance.get(sku, 0))))
    return rows


def _report_manufacturing_issues(field_settings, config, kinds, size, start, end):
    if not kinds or not config.bottle_store:
        return []
    entry = frappe.qb.DocType("Stock Entry")
    line = frappe.qb.DocType("Stock Entry Detail")
    rows = (
        frappe.qb.from_(entry)
        .join(line)
        .on((line.parent == entry.name) & (line.parenttype == "Stock Entry"))
        .where(
            (entry.docstatus == 1)
            & entry.purpose.isin(MANUFACTURING)
            & (line.s_warehouse == config.bottle_store)
            & line.item_code.isin(list(kinds))
            & (entry.posting_date >= start)
            & (entry.posting_date <= end)
        )
        .select(entry.name, entry.posting_date, entry.purpose, entry.work_order, line.item_code, line.transfer_qty)
        .orderby(entry.posting_date)
    ).run(as_dict=True)
    return [
        dict(
            entry=r.name, date=str(r.posting_date), purpose=r.purpose, workOrder=r.work_order or "",
            sku=r.item_code, sizeMl=size.get(r.item_code, 0), qty=int(r.transfer_qty),
        )
        for r in rows
    ]
