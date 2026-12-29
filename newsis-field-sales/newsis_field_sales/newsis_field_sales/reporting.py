"""Scoped Field Sales ERP reports. Expose aggregates only in the mobile bootstrap."""

import base64
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
import json
import re

import frappe

from .access import assigned_routes, authorized, cents, configuration, require
from .catalog import balances, credit
from .customer_scope import field_only, route_stops
from .install import MANAGER
from .policy import config
from .report_metrics import (
    COLOMBO,
    allocate,
    indicators,
    local_day,
    measure,
    ratio,
    target_progress,
)


def _today():
    return datetime.now(COLOMBO).date()


def _scope():
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    shift = frappe.qb.DocType("Field Sales Session")
    return (
        frappe.qb.from_(tx)
        .join(shift)
        .on(
            (shift.name == tx.session_id)
            & (shift.agent == tx.agent)
            & (shift.warehouse == tx.warehouse)
        )
        .where((tx.state == "Synced") & field_only(tx.customer))
    )


def _event_route(tx, shift):
    """A mid-tour switch changes the active session, never its earlier events."""
    return (
        frappe.qb.terms.Case()
        .when(tx.source_route.isnull() | (tx.source_route == ""), shift.route)
        .else_(tx.source_route)
    )


def download(ctx, result):
    """Return only the signed-in rep's own activity in the assigned scope."""
    require(
        not result.get("readOnly")
        and ctx.user == frappe.session.user == result["user"]
        and ctx.route == result["route"]
        and ctx.warehouse == result["warehouse"]
    )
    end = _today()
    start = (end.replace(day=1) - timedelta(days=1)).replace(day=1)
    customers = {c["id"] for c in result["customers"]}
    period = dict(
        start=str(start), end=str(end), days=[], assigned=len(customers), metrics=[]
    )
    if not customers:
        return period
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    shift = frappe.qb.DocType("Field Sales Session")
    payment = frappe.qb.DocType("Payment Entry")
    receipt = frappe.qb.DocType("Cheque Register")
    route = _event_route(tx, shift)
    rep = _scope().where(tx.agent == ctx.user)
    selected = rep.where((tx.warehouse == ctx.warehouse) & (route == ctx.route))
    scoped = selected.where(tx.customer.isin(sorted(customers)))
    # Only the originating device needs follow-up status. Never return account,
    # banking, attachment, or terminal details, even to another approved device.
    own = scoped.where(tx.device == ctx.device)
    order = frappe.qb.DocType("Sales Order")
    period["orders"] = {
        row.name: row.status
        for row in (
            own.join(order)
            .on((order.name == tx.reference) & (order.customer == tx.customer))
            .where((tx.kind == "order") & (order.company == ctx.settings.company))
            .select(tx.name, order.status)
            .run(as_dict=True)
        )
    }
    period["receipts"] = {}
    for row in (
        own.join(receipt)
        .on(receipt.collection_id == tx.name)
        .left_join(payment)
        .on(
            (payment.name == receipt.payment_entry)
            & (payment.docstatus == 1)
            & (payment.company == ctx.settings.company)
            & (payment.party == tx.customer)
        )
        .where(
            (tx.kind == "payment")
            & (receipt.agent == ctx.user)
            & (receipt.customer == tx.customer)
        )
        .select(
            tx.name,
            tx.details,
            receipt.method,
            receipt.state,
            payment.name.as_("entry"),
        )
        .run(as_dict=True)
    ):
        parent = json.loads(row.details or "{}").get("parent", row.name)
        state = row.state
        if state == "Cleared" and not row.entry:
            state = "Review required"
        period["receipts"].setdefault(parent, {})[row.method] = state

    targets = _targets(ctx.salesperson, str(start), str(end))
    multiple = bool(targets and len(ctx.routes) > 1)
    invoices, payments = _financial(
        rep.where(route.isin(ctx.routes)) if multiple else scoped,
        ctx.settings.company,
        start,
        end,
        targets,
    )
    period["targets"] = target_progress(
        targets, invoices, payments, str(start), str(end)
    )
    if multiple:

        def own_route(row):
            return (
                row.route == ctx.route
                and row.warehouse == ctx.warehouse
                and row.customer in customers
            )

        invoices = [row for row in invoices if own_route(row)]
        payments = [row for row in payments if own_route(row)]
    visits = _visits(selected, start, end)
    period.update(
        measure(invoices, payments, visits, len(customers), str(start), str(end))
    )
    return period


def _event_period(column, start, end):
    # Stored timestamps are ISO strings with offsets, never compare them to ERP dates.
    # Preselect by their date prefix, then use exact Colombo dates after parsing.
    return (column >= str(start - timedelta(days=2))) & (
        column < str(end + timedelta(days=3))
    )


def _visit_sessions(scoped, start, end):
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    return scoped.where(
        tx.kind.isin(["visit", "sale", "order", "payment"]) & _event_period(tx.occurred, start, end)
    ).select(tx.session_id)


def _visits(scoped, start, end):
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    shift = frappe.qb.DocType("Field Sales Session")
    sessions = _visit_sessions(scoped, start, end)
    rows = (
        scoped.where(tx.kind.isin(["visit", "sale", "order", "payment"]) & tx.session_id.isin(sessions))
        .select(
            tx.name.as_("event_id"), tx.kind, tx.reference, tx.amount,
            tx.agent, tx.session_id, tx.customer, tx.occurred,
            tx.creation.as_("synced_at"), tx.details,
            _event_route(tx, shift).as_("route"),
        )
        .orderby(tx.creation, tx.name)
        .run(as_dict=True)
    )
    # Resolve only references from the scoped ledger, including child receipts.
    links = {}
    groups = defaultdict(list)
    for row in rows:
        details = json.loads(row.pop("details") or "{}")
        key = row.reference if row.kind == "visit" else details.get("visitId")
        if key:
            links[row.event_id] = key
        elif not details.get("parent"):
            continue
        groups[key or details["parent"]].append((row, details))
    if not links:
        return []
    docs = frappe.get_all(
        "Customer Visit", filters={"name": ["in", list(set(links.values()))]},
        fields=["name", "agent", "customer", "workday", "arrival", "departure", "outcome"],
    )
    result = []
    for doc in docs:
        entries = groups[doc.name]
        entries += [child for row, _ in list(entries) for child in groups.get(row.event_id, [])]
        entries = [(r, data) for r, data in entries if
                   (r.agent, r.customer, r.session_id) == (doc.agent, doc.customer, doc.workday)]
        if not entries:
            continue
        first = entries[0][0]
        doc.update(dict(session_id=doc.workday, route=first.route, occurred=doc.departure,
                        synced_at=first.synced_at, sale_events=None, references=[], methods=[],
                        follow_up="", sale_cents=0, automatic=False))
        for row, data in entries:
            if row.route != first.route:
                continue
            if row.kind == "visit":
                doc.follow_up = data.get("followUp", "")
                if not doc.automatic:
                    doc.sale_events = data.get("saleEvents")
                continue
            doc.automatic = True
            if doc.sale_events is None:
                doc.sale_events = []
            if row.kind == "sale":
                doc.sale_events.append(row.event_id)
                doc.sale_cents += cents(row.amount)
            doc.references.append(row.reference)
            doc.methods.extend(data.get("visitMethods", []))
        result.append(doc)
    return result


def _add_replacements(bills, company):
    """Resolve approved exchanges in one batch, scoped through their credit notes."""
    sources = {}
    for bill in bills.values():
        if not bill.is_return:
            continue
        detail = json.loads(bill.details or "{}")
        if detail.get("resolution") == "replacement" and detail.get("replacement"):
            sources[detail["replacement"]] = bill
    if not sources:
        return
    for row in frappe.get_all(
        "Sales Invoice",
        filters=dict(
            name=["in", sorted(sources)],
            company=company,
            currency="LKR",
            is_return=0,
            docstatus=["in", [1, 2]],
        ),
        fields=[
            "name",
            "customer",
            "posting_date",
            "is_return",
            "docstatus",
            "net_total",
        ],
    ):
        note = sources[row.name]
        if row.customer != note.customer or row.name in bills:
            continue
        row.update(
            dict(
                agent=note.agent,
                warehouse=note.warehouse,
                route=note.route,
                is_replacement=True,
            )
        )
        bills[row.name] = row


def _financial(scoped, company, start, end, targets, audit=False):
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    shift = frappe.qb.DocType("Field Sales Session")
    invoice = frappe.qb.DocType("Sales Invoice")
    payment = frappe.qb.DocType("Payment Entry")
    receipt = frappe.qb.DocType("Cheque Register")
    allocation = frappe.qb.DocType("Payment Entry Reference")
    common = (tx.agent, tx.customer, tx.warehouse, _event_route(tx, shift).as_("route"))
    invoices = (
        scoped.join(invoice)
        .on((invoice.name == tx.reference) & (invoice.customer == tx.customer))
        .where(
            (invoice.company == company)
            & (invoice.currency == "LKR")
            & (
                ((tx.kind == "sale") & (invoice.is_return == 0))
                | ((tx.kind == "return") & (invoice.is_return == 1))
            )
        )
    )

    # A late sync may post a sale after its visit. Keep event time for the call match,
    # while financial totals always use voucher posting dates.
    rows = (
        invoices.where(
            invoice.docstatus.isin([1, 2])
            & (
                invoice.posting_date[start:end]
                | tx.session_id.isin(_visit_sessions(scoped, start, end))
            )
        )
        .select(
            *common,
            invoice.name,
            invoice.posting_date,
            invoice.is_return,
            invoice.docstatus,
            invoice.net_total,
            tx.session_id,
            tx.occurred,
            tx.name.as_("event_id"),
            tx.creation.as_("synced_at"),
            tx.details
            if audit
            else frappe.qb.terms.Case()
            .when(tx.kind == "return", tx.details)
            .as_("details"),
        )
        .run(as_dict=True)
    )
    bills = {r.name: r for r in rows}
    _add_replacements(bills, company)
    # Standalone receipts include advances and may clear in a later month.
    registered = (
        scoped.join(receipt)
        .on(receipt.collection_id == tx.name)
        .join(payment)
        .on(payment.name == receipt.payment_entry)
        .where(
            (tx.kind == "payment")
            & (receipt.agent == tx.agent)
            & (receipt.customer == tx.customer)
            & (receipt.state == "Cleared")
        )
    )
    # Till cash is posted alongside the invoice without a Cheque Register
    # record. Match its actual posted allocation, excluding later collections.
    immediate = (
        invoices.join(allocation)
        .on(
            (allocation.reference_doctype == "Sales Invoice")
            & (allocation.reference_name == invoice.name)
        )
        .join(payment)
        .on(
            (payment.name == allocation.parent)
            & (allocation.parenttype == "Payment Entry")
        )
        .left_join(receipt)
        .on(receipt.payment_entry == payment.name)
        .where(
            (tx.kind == "sale")
            & (tx.cash > 0)
            & (invoice.docstatus == 1)
            & (payment.owner == tx.agent)
            & (payment.mode_of_payment == "Cash")
            & (payment.received_amount == tx.cash)
            & (allocation.allocated_amount == tx.cash)
            & receipt.name.isnull()
        )
    )
    posted = (
        (payment.docstatus == 1)
        & (payment.company == company)
        & (payment.payment_type == "Receive")
        & (payment.party_type == "Customer")
        & (payment.party == tx.customer)
        & (payment.paid_to_account_currency == "LKR")
        & payment.posting_date[start:end]
    )

    collected = {}
    for source in (registered, immediate):
        rows = (
            source.where(posted)
            .select(
                *common,
                payment.name,
                payment.posting_date,
                payment.docstatus,
                payment.received_amount,
                payment.mode_of_payment,
            )
            .run(as_dict=True)
        )
        for row in rows:
            row.shares = []
            collected[row.name] = row

    # Read allocation lines for product targets only. A later advance allocation
    # attributes the original receipt, never a second collection.
    links = []
    if collected and any(t.get("product") or t.get("category") for t in targets):
        links = (
            frappe.qb.from_(allocation)
            .join(invoice)
            .on(invoice.name == allocation.reference_name)
            .where(
                (allocation.parenttype == "Payment Entry")
                & allocation.parent.isin(list(collected))
                & (allocation.reference_doctype == "Sales Invoice")
                & (invoice.docstatus == 1)
                & (invoice.company == company)
                & (invoice.currency == "LKR")
                & (invoice.is_return == 0)
            )
            .select(
                allocation.parent,
                allocation.reference_name,
                allocation.allocated_amount,
                invoice.customer,
            )
            .run(as_dict=True)
        )
    ids = set(bills) | {
        ref.reference_name
        for ref in links
        if collected[ref.parent].customer == ref.customer
    }
    lines = defaultdict(list)
    if ids:
        for row in frappe.get_all(
            "Sales Invoice Item",
            filters=dict(parenttype="Sales Invoice", parent=["in", sorted(ids)]),
            fields=[
                "parent",
                "item_code",
                "item_group",
                "qty",
                "stock_qty",
                "net_amount",
                "price_list_rate",
                "is_free_item",
            ],
            order_by="parent, idx",
        ):
            lines[row.parent].append(row)
    for bill in bills.values():
        bill.lines = lines[bill.name]
    for link in links:
        entry = collected[link.parent]
        if entry.customer == link.customer:
            entry.shares.extend(
                allocate(cents(link.allocated_amount), lines[link.reference_name])
            )
    return list(bills.values()), list(collected.values())


def _targets(person, start, end, settings=None):
    options = config() if settings is None else settings
    rows = [
        row
        for row in options.get("monthlyTargets", [])
        if row["representative"] == person and start[:7] <= row["month"] <= end[:7]
    ]
    # Retain existing single sales targets until an explicit monthly rep goal supersedes one.
    legacy = options.get("targets")
    goal = legacy.get(person) if isinstance(legacy, dict) else None
    if type(goal) is int and 0 < goal <= 99999999999:
        month = date.fromisoformat(start).replace(day=1)
        while str(month) <= end:
            key = str(month)[:7]
            if not any(
                r["month"] == key
                and not any(r.get(k) for k in ("route", "product", "category"))
                for r in rows
            ):
                rows.append(
                    dict(month=key, representative=person, sales=goal, collections=0)
                )
            month = (month + timedelta(days=32)).replace(day=1)
    return rows


def _recipients(settings):
    from .install import REP

    recipients = settings.get("reportRecipients", [])
    require(isinstance(recipients, list) and len(recipients) <= 25)
    addresses = set()
    for address in recipients:
        require(
            isinstance(address, str)
            and len(address) <= 140
            and re.fullmatch(
                r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", address
            ),
            "Use a manager's email address",
        )
        addresses.add(address.lower())
    require(len(addresses) == len(recipients), "Remove duplicate report recipients")
    if not addresses:
        return []
    users = frappe.get_all(
        "User",
        filters=dict(enabled=1, email=["in", list(addresses)]),
        fields=["name", "email"],
    )
    allowed = set()
    for user in users:
        roles = set(frappe.get_roles(user.name))
        if REP not in roles and {MANAGER, "Sales Manager"} & roles:
            allowed.add(user.email.lower())
    require(addresses == allowed, "Daily recipients must be active sales managers")
    return sorted(addresses)


def validate_report_settings(settings: dict):
    """Validate target identities and amounts before an immutable policy revision."""
    _recipients(settings)
    slot = settings.get("reportTime", "07:00")
    require(
        isinstance(slot, str)
        and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", slot),
        "Choose a valid Colombo delivery time",
    )
    targets = settings.get("monthlyTargets", [])
    require(isinstance(targets, list) and len(targets) <= 500)
    dimensions = {
        "representative": "Sales Person",
        "route": "Field Sales Route",
        "product": "Item",
        "category": "Item Group",
    }
    unique = set()
    for row in targets:
        require(
            isinstance(row, dict)
            and set(row) <= {*dimensions, "month", "sales", "collections"}
        )
        require(
            isinstance(row.get("month"), str)
            and re.fullmatch(r"[1-9][0-9]{3}-(?:0[1-9]|1[0-2])", row["month"])
        )
        require(
            row.get("representative")
            and all(
                isinstance(row.get(k, ""), str)
                and len(row.get(k, "")) <= 140
                and row.get(k, "").strip() == row.get(k, "")
                for k in dimensions
            ),
            "Each target needs a representative",
        )
        require(
            all(
                type(row.get(k)) is int and 0 <= row[k] <= 99999999999
                for k in ("sales", "collections")
            )
            and (row["sales"] or row["collections"]),
            "Enter at least one positive monthly amount in cents",
        )
        key = (row["month"], *(row.get(k, "") for k in dimensions))
        require(key not in unique, "Duplicate monthly target")
        unique.add(key)
    for key, dt in dimensions.items():
        values = {r[key] for r in targets if r.get(key)}
        if values:
            require(
                values
                == set(
                    frappe.get_all(
                        dt, filters=dict(name=["in", sorted(values)]), pluck="name"
                    )
                ),
                "Unknown target dimension",
            )


def _lkr(n):
    return n / 100 if n is not None else None


def _tables(start, end):
    """Manager-only report materialization shared by screen, attachments and exports."""
    cfg = configuration()
    rules = config()
    first, last = str(start), str(end)
    assignments = {
        r.agent: r
        for r in frappe.get_all(
            "Route Assignment",
            fields=["agent", "sales_person", "route", "additional_routes", "enabled"],
            order_by="agent",
        )
    }
    customers = defaultdict(set)
    for row in route_stops():
        customers[row.route].add(row.customer)
    warehouses = [value for value in (cfg.vehicle_one, cfg.vehicle_two) if value]
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    scoped = _scope().where(tx.warehouse.isin(warehouses))
    invoices, payments = _financial(
        scoped,
        cfg.company,
        start.replace(day=1),
        end,
        rules.get("monthlyTargets", []),
        audit=True,
    )
    visits = _visits(scoped, start, end)
    sections = {}

    def table(title, headers):
        rows = []
        sections[title] = dict(columns=headers.split("|"), rows=rows)
        return rows

    kpis = table(
        "KPIs",
        "Representative|Visits|Productive calls|SKUs per call|Productive outlets|Assigned|Coverage %|Discount %|Cancelled %",
    )
    reach = table("Item reach", "Representative|SKU|Units sold")
    sales = table("Sales", "Date|Representative|Route|Invoice|Status|Net LKR")
    payments_table = table(
        "Collections", "Date|Representative|Route|Payment Entry|Method|Collected LKR"
    )
    debt = table("Debt now", "Customer|ERP due LKR|Limit LKR|Excess LKR")
    returns = table("Returns", "Date|Representative|Route|Credit note|Net LKR")
    attendance = table("Attendance", "Colombo date|Time|Representative|Route|Duty")
    stock = table("Stock now", "Vehicle|SKU|Actual units")
    stops = table("Visits", "Date|Representative|Route|Customer|Outcome|References|Invoice LKR|Payment methods|Follow-up")
    performance = table(
        "Monthly targets",
        "Month|Representative|Scope|Sales LKR|Target LKR|Sales %|Collected LKR|Goal LKR|Collection %",
    )
    progress = table(
        "Daily progress",
        "Date|Representative|Scope|Sales LKR|Sales MTD %|Collected LKR|Collection MTD %",
    )
    negative = table(
        "Negative stock", "Date|Representative|Invoice|Vehicle|SKU|Before|Sold|After"
    )
    excess = table(
        "Excess credit",
        "Date|Representative|Invoice|Due LKR|Limit LKR|Sale LKR|Credit LKR|Projected LKR|Excess LKR",
    )
    activity = defaultdict(lambda: [[], [], []])
    for ix, records in enumerate((invoices, payments, visits)):
        for record in records:
            activity[record.agent][ix].append(record)
    for agent, row in assignments.items():
        if row.enabled:
            activity.setdefault(agent, [[], [], []])
    for agent, (bills, receipts, calls) in sorted(activity.items()):
        assignment = assignments.get(agent)
        person = assignment.sales_person if assignment else agent
        routes = (
            assigned_routes(assignment) if assignment and assignment.enabled else []
        )
        count = len(set().union(*(customers[r] for r in routes)))
        stats = indicators(measure(bills, receipts, calls, count, first, last))
        kpis.append(
            [
                person,
                stats["visits"],
                stats["calls"],
                _lkr(stats["skuAverage"]),
                stats["outlets"],
                count,
                _lkr(stats["coverage"]),
                _lkr(stats["discount"]),
                _lkr(stats["cancellation"]),
            ]
        )
        reach.extend([person, sku, n] for sku, n in stats["reach"].items())
        targets = _targets(person, first, last, rules)
        for goal in target_progress(targets, bills, receipts, first, last):
            scope = (
                " / ".join(
                    dim
                    for dim in (goal["route"], goal["product"], goal["category"])
                    if dim
                )
                or "All"
            )
            sold = paid = 0
            for d in goal["days"]:
                sold += d["sales"]
                paid += d["collections"]
                if first <= d["date"] <= last:
                    progress.append(
                        [
                            d["date"],
                            person,
                            scope,
                            _lkr(d["sales"]),
                            _lkr(ratio(sold, goal["sales"])),
                            _lkr(d["collections"]),
                            _lkr(ratio(paid, goal["collections"])),
                        ]
                    )
            performance.append(
                [
                    goal["month"],
                    person,
                    scope,
                    _lkr(sold),
                    _lkr(goal["sales"]),
                    _lkr(ratio(sold, goal["sales"])),
                    _lkr(paid),
                    _lkr(goal["collections"]),
                    _lkr(ratio(paid, goal["collections"])),
                ]
            )
        for bill in bills:
            day = str(bill.posting_date)
            if not first <= day <= last:
                continue
            summary = [day, person, bill.route, bill.name]
            if bill.docstatus == 2:
                if not bill.is_return:
                    sales.append([*summary, "Cancelled", 0])
                continue
            net = _lkr(cents(bill.net_total))
            if bill.is_return:
                returns.append([*summary, net])
                continue
            if bill.is_replacement:
                sales.append([*summary, "Replacement", net])
                continue
            sales.append([*summary, "Submitted", net])
            detail = json.loads(bill.details or "{}")
            for line in detail.get("negativeStock", []):
                negative.append(
                    [
                        day,
                        person,
                        bill.name,
                        bill.warehouse,
                        line["sku"],
                        line["before"],
                        line["qty"],
                        line["after"],
                    ]
                )
            exposure = detail.get("credit") or {}
            if exposure.get("excess", 0) > 0:
                excess.append(
                    [
                        day,
                        person,
                        bill.name,
                        *(
                            _lkr(exposure[key])
                            for key in (
                                "outstanding",
                                "limit",
                                "total",
                                "exposure",
                                "projected",
                                "excess",
                            )
                        ),
                    ]
                )
        for entry in receipts:
            day = str(entry.posting_date)
            if first <= day <= last:
                payments_table.append(
                    [
                        day,
                        person,
                        entry.route,
                        entry.name,
                        entry.mode_of_payment,
                        _lkr(cents(entry.received_amount)),
                    ]
                )
        for visit in calls:
            if not first <= local_day(visit.occurred) <= last:
                continue
            stops.append(
                [
                    local_day(visit.occurred),
                    person,
                    visit.route,
                    visit.customer,
                    visit.outcome,
                    ", ".join(visit.references),
                    _lkr(visit.sale_cents),
                    ", ".join(visit.methods),
                    visit.follow_up,
                ]
            )
    shift = frappe.qb.DocType("Field Sales Session")
    for row in (
        scoped.where(
            tx.kind.isin(["checkin", "checkout"])
            & _event_period(tx.occurred, start, end)
        )
        .select(tx.occurred, tx.agent, _event_route(tx, shift).as_("route"), tx.kind)
        .run(as_dict=True)
    ):
        when = datetime.fromisoformat(row.occurred).astimezone(COLOMBO)
        if start <= when.date() <= end:
            name = (
                assignments[row.agent].sales_person
                if row.agent in assignments
                else row.agent
            )
            attendance.append(
                [
                    str(when.date()),
                    when.strftime("%H:%M"),
                    name,
                    row.route,
                    "On" if row.kind == "checkin" else "Off",
                ]
            )
    assigned = sorted(set().union(*customers.values()))
    limits = credit(cfg.company, assigned)
    for outlet, due in sorted(balances(cfg.company, assigned).items()):
        limit = limits.get(outlet, 0)
        debt.append([outlet, _lkr(due), _lkr(limit), _lkr(max(0, due - limit))])
    for row in frappe.get_all(
        "Bin",
        filters=dict(warehouse=["in", warehouses]),
        fields=["warehouse", "item_code", "actual_qty"],
        order_by="actual_qty, warehouse, item_code",
    ):
        stock.append([row.warehouse, row.item_code, row.actual_qty])
    for section in (
        sales,
        payments_table,
        returns,
        attendance,
        stops,
        negative,
        excess,
    ):
        section.sort()
    return dict(start=first, end=last, sections=sections)


@frappe.whitelist(methods=["POST"])
def management_reports(
    start: str, end: str, report: str = "", format: str = "", filters: dict | None = None
):
    authorized(MANAGER)
    if report:
        from .supervisor_reports import supervisor_reports

        return supervisor_reports(report, start, end, format, filters)
    try:
        left, right = date.fromisoformat(start), date.fromisoformat(end)
    except (TypeError, ValueError):
        raise frappe.ValidationError(
            frappe._("Choose a valid reporting period")
        ) from None
    require(
        left.isoformat() == start
        and right.isoformat() == end
        and left.year >= 1900
        and left <= right <= _today()
        and (right - left).days < 62,
        "Choose up to 62 days through today",
    )
    return _tables(left, right)


@frappe.whitelist(methods=["POST"])
def export_reports(start: str, end: str, format: str):
    from .report_exports import render

    authorized(MANAGER)
    require(format in ("pdf", "xlsx"))
    content = render(management_reports(start, end), format)
    return dict(content=base64.b64encode(content).decode("ascii"))


def _report_day(now, rules):
    """Run after the configured minute, including a final tick over midnight."""
    if not rules.get("reportRecipients"):
        return None
    slot = rules.get("reportTime", "07:00")
    if now.strftime("%H:%M") >= slot:
        return now.date() - timedelta(days=1)
    if now.hour == 0 and now.minute < 10 and slot > "23:55":
        return now.date() - timedelta(days=2)
    return None


def send_daily_reports():
    """Queue a complete business day, atomically with the durable sent marker."""
    if frappe.conf.mute_emails or not frappe.db.get_single_value(
        "Field Sales Settings", "enabled"
    ):
        return
    _queue_daily(datetime.now(COLOMBO), frappe.sendmail)


def _daily_message(day, snapshot):
    """Summarise the same workbook without including individual customer or employee details."""
    sections = snapshot["sections"]
    sales = sections["Sales"]["rows"]
    receipts = sections["Collections"]["rows"]
    submitted = sum(row[4] == "Submitted" for row in sales)
    cancelled = sum(row[4] == "Cancelled" for row in sales)
    collected = sum(cents(row[5]) for row in receipts)
    rows = (
        ("Customer visits", len(sections["Visits"]["rows"])),
        ("Submitted sales invoices", submitted),
        ("Cancelled invoices", cancelled),
        ("Return credit notes", len(sections["Returns"]["rows"])),
        ("Collections", f"LKR {Decimal(collected) / 100:,.2f}"),
        ("Negative stock lines", len(sections["Negative stock"]["rows"])),
        ("Invoices over credit limit", len(sections["Excess credit"]["rows"])),
    )
    details = "".join(
        f'<tr><td>{label}</td><td align="right"><b>{value}</b></td></tr>'
        for label, value in rows
    )
    return (
        '<div style="max-width:580px;font:15px/1.5 Arial,sans-serif;color:#20332e">'
        '<div style="background:#004f43;color:#fff;padding:14px;border-bottom:3px solid #c79a54">'
        "<b>NEWSIS</b> · Field Sales</div>"
        f"<h2>Daily report · {day:%d %b %Y}</h2>"
        "<p>Completed business day in Sri Lanka. Collections include all recorded payment methods.</p>"
        '<table width="100%" cellpadding="8" cellspacing="0" style="background:#edf6f1">'
        f"{details}</table>"
        "<p>Open the attached Excel workbook for representative performance and transaction details. "
        "Check negative stock and credit exceptions first. Debt and stock balances reflect the time "
        "the report was generated.</p></div>"
    )


def _queue_daily(now, queue):
    from .report_exports import render
    from .settings import effective, latest

    day = _report_day(now, config())
    key = "newsis_field_report_day"
    if day is None or frappe.db.get_global(key) == str(day):
        return
    # Recheck the current settings after acquiring the settings mutation lock.
    rules = effective(latest(lock=True))
    if _report_day(now, rules) != day:
        return
    if frappe.db.get_value(
        "DefaultValue", dict(parent="__global", defkey=key), "defvalue", for_update=True
    ) == str(day):
        return
    recipients = _recipients(rules)
    snapshot = _tables(day, day)
    queued = queue(
        recipients=recipients,
        subject=f"NEWSIS Field Sales · {day}",
        message=_daily_message(day, snapshot),
        attachments=[
            dict(fname=f"newsis-{day}.xlsx", fcontent=render(snapshot, "xlsx"))
        ],
        delayed=True,
        expose_recipients=None,
    )
    require(
        queued, "Daily report could not be queued. Review the outgoing mail account."
    )
    frappe.db.set_global(key, str(day))
