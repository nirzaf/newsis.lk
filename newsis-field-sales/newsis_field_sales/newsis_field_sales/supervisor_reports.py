"""Read-only, manager-scoped field activity. Never serialize transaction payloads."""

import json
from collections import Counter, defaultdict
from datetime import date

import frappe

from .access import authorized, cents, configuration, require
from .install import MANAGER
from .report_metrics import local_day
from .reporting import _event_period, _event_route, _scope, _today
from .returns import KINDS, _items


def _visits(query, tx, first, last, report):
    visit = frappe.qb.DocType("Customer Visit")
    shift = frappe.qb.DocType("Field Sales Session")
    receipt = frappe.qb.DocType("Cheque Register")
    # Use departure to select stops, then include their whole session for
    # transactions linked across midnight. Never match by proximity alone.
    selected = frappe.qb.from_(visit).where(_event_period(visit.departure, first, last))
    stops = {
        (s.agent, s.workday, s.customer, s.name): s
        for s in selected.select(
            visit.name,
            visit.agent,
            visit.workday,
            visit.customer,
            visit.departure,
            visit.outcome,
        ).run(as_dict=True)
        if str(first) <= local_day(s.departure) <= str(last)
    }
    if not stops:
        return []
    events = (
        query.left_join(receipt)
        .on(
            (tx.kind == "payment")
            & (receipt.collection_id == tx.name)
            & (receipt.customer == tx.customer)
            & (receipt.agent == tx.agent)
        )
        .where(
            tx.session_id.isin(selected.select(visit.workday))
            & tx.kind.isin(["visit", "sale", "order", "payment"])
        )
        .select(
            tx.name,
            tx.agent,
            tx.session_id,
            tx.customer,
            tx.device,
            tx.kind,
            tx.reference,
            tx.details,
            _event_route(tx, shift).as_("route"),
            receipt.name.as_("receipt_id"),
            receipt.payment_entry,
            receipt.method,
        )
        .run(as_dict=True)
    )
    return _visit_rows(stops, events, report)


def _visit_rows(stops, events, report):
    groups = {}
    children = defaultdict(list)
    parents = {}
    for e in events:
        detail = json.loads(e.details or "{}")
        scope = (e.agent, e.session_id, e.customer)
        boundary = (*scope, e.device, e.route)
        if e.kind == "payment" and detail.get("parent"):
            children[boundary, detail["parent"]].append(e)
            continue
        name = e.reference if e.kind == "visit" else detail.get("visitId")
        key = (*scope, name)
        if key not in stops:
            continue
        stop = stops[key]
        row, refs = groups.setdefault(
            key,
            (
                {
                    "Date": local_day(stop.departure),
                    "Representative": e.agent,
                    "Route": e.route,
                    "Customer": e.customer,
                    "Visit": name,
                    "Outcome": stop.outcome,
                },
                {k: set() for k in ("Invoice", "Order", "Payment", "Method")},
            ),
        )
        if report != "linked" or e.kind == "visit":
            continue
        if e.kind in ("sale", "order"):
            refs["Invoice" if e.kind == "sale" else "Order"].add(e.reference)
        refs["Method"].update(detail.get("visitMethods") or [])
        parents[boundary, e.name] = refs, e

    if report == "outcomes":
        counts = Counter(
            (r["Representative"], r["Outcome"])
            for r, _ in groups.values()
            if r["Outcome"] not in ("sale", "return")
        )
        return [
            {"Representative": rep, "Outcome": outcome, "Visits": n}
            for (rep, outcome), n in sorted(counts.items())
        ]
    if report == "linked":
        for key, (refs, event) in parents.items():
            for part in [event, *children[key]]:
                if part.receipt_id:
                    refs["Payment"].add(part.payment_entry or part.receipt_id)
                    refs["Method"].add(part.method)
    rows = []
    for row, refs in groups.values():
        if report == "linked":
            if not any(refs.values()):
                continue
            row.update({key: ", ".join(sorted(values)) for key, values in refs.items()})
        rows.append(row)
    return rows


def _stock(company, vehicles, first, last):
    entry = frappe.qb.DocType("Stock Entry")
    line = frappe.qb.DocType("Stock Entry Detail")
    transfers = (
        frappe.qb.from_(entry)
        .join(line)
        .on((line.parent == entry.name) & (line.parenttype == "Stock Entry"))
        .where(
            (entry.company == company)
            & (entry.docstatus == 1)
            & (entry.purpose == "Material Transfer")
            & (entry.posting_date >= first)
            & (entry.posting_date <= last)
            & (line.s_warehouse.isin(vehicles) | line.t_warehouse.isin(vehicles))
        )
        .select(
            entry.name,
            entry.posting_date,
            line.item_code,
            line.s_warehouse,
            line.t_warehouse,
            line.transfer_qty,
        )
        .run(as_dict=True)
    )
    rows = [
        {
            "Date": str(t.posting_date),
            "Type": "Transfer",
            "Reference": t.name,
            "Item": t.item_code,
            "From": t.s_warehouse,
            "To": t.t_warehouse,
            "Transferred": t.transfer_qty,
            "Vehicle": "",
            "Balance now": "",
        }
        for t in transfers
    ]
    for b in frappe.get_all(
        "Bin",
        filters={"warehouse": ["in", vehicles]},
        fields=["warehouse", "item_code", "actual_qty"],
    ):
        rows.append(
            {
                "Date": "",
                "Type": "Balance",
                "Reference": "",
                "Item": b.item_code,
                "From": "",
                "To": "",
                "Transferred": "",
                "Vehicle": b.warehouse,
                "Balance now": b.actual_qty,
            }
        )
    return rows


def _collections(query, tx, first, last):
    receipt = frappe.qb.DocType("Cheque Register")
    records = (
        query.join(receipt)
        .on(
            (receipt.collection_id == tx.name)
            & (receipt.agent == tx.agent)
            & (receipt.customer == tx.customer)
        )
        .where((tx.kind == "payment") & (receipt.method == "Cheque"))
        .select(
            tx.agent,
            tx.occurred,
            tx.customer,
            receipt.bank,
            receipt.amount,
            receipt.state,
            receipt.name,
        )
        .run(as_dict=True)
    )
    return [
        {
            "Date": local_day(r.occurred),
            "Bank": r.bank,
            "Representative": r.agent,
            "Customer": r.customer,
            "Receipt": r.name,
            "Amount (cents)": cents(r.amount),
            "Status": r.state,
        }
        for r in records
        if first <= local_day(r.occurred) <= last
    ]


def _returns(query, tx, company, first, last):
    approval = frappe.qb.DocType("Field Approval")
    records = (
        query.join(approval)
        .on((approval.subject == tx.name) & (approval.requester == tx.agent))
        .where((tx.kind == "return") & approval.kind.isin(KINDS))
        .select(
            tx.agent,
            tx.customer,
            tx.occurred,
            approval.name,
            approval.state,
            approval.data,
        )
        .run(as_dict=True)
    )
    rows = []
    for r in records:
        data = json.loads(r.data)
        day = local_day(r.occurred)
        if (
            first <= day <= last
            and data.get("company") == company
            and data.get("customerId") == r.customer
        ):
            for item in _items(data):
                rows.append(
                    {
                        "Date": day,
                        "Representative": r.agent,
                        "Customer": r.customer,
                        "Invoice": data.get("invoiceId"),
                        "Item": item.get("sku"),
                        "Free issue": "Yes" if item.get("freeIssue") else "No",
                        "Quantity": item.get("qty"),
                        "Category": data.get("category"),
                        "Reason": data.get("reason"),
                        "Approval": r.name,
                        "Status": r.state,
                        "Return warehouse": data.get("warehouse"),
                    }
                )
    return rows


@frappe.whitelist(methods=["POST"])
def supervisor_reports(report: str, start: str, end: str, format: str = "", filters: dict | None = None):
    authorized(MANAGER)
    require(report in ("daily", "linked", "outcomes", "stock", "returns", "cheques"))
    try:
        first, last = date.fromisoformat(start), date.fromisoformat(end)
    except (TypeError, ValueError):
        raise frappe.ValidationError(
            frappe._("Choose a valid reporting period")
        ) from None
    require(
        str(first) == start
        and str(last) == end
        and first.year >= 1900
        and first <= last <= _today()
        and (last - first).days < 62,
        "Choose up to 62 days through today",
    )
    cfg = configuration()
    vehicles = [v for v in (cfg.vehicle_one, cfg.vehicle_two) if v]
    require(vehicles, "Configure vehicle warehouses")
    if report == "stock":
        rows = _stock(cfg.company, vehicles, start, end)
    else:
        tx = frappe.qb.DocType("Mobile Sync Transaction")
        query = _scope().where(tx.warehouse.isin(vehicles))
        period = query.where(_event_period(tx.occurred, first, last))
        if report == "returns":
            rows = _returns(period, tx, cfg.company, start, end)
        elif report == "cheques":
            rows = _collections(period, tx, start, end)
        else:
            rows = _visits(query, tx, first, last, report)
    rows.sort(key=lambda row: row.get("Date", ""), reverse=True)
    if not format:
        return {"rows": rows}
    from base64 import b64encode
    from decimal import Decimal
    from .report_exports import render

    require(format in ("xlsx", "pdf") and bool(rows), "No report data to export")
    columns = list(rows[0])
    filters = filters or {}
    require(set(filters) <= set(columns) and all(isinstance(v, str) for v in filters.values()))

    def value(row, column):
        if column == "Amount (cents)":
            return Decimal(row[column]).scaleb(-2)
        return row.get(column)

    selected = [
        [value(row, c) for c in columns]
        for row in rows
        if all(v.strip().lower() in str(value(row, c) if value(row, c) is not None else "").lower()
               for c, v in filters.items())
    ]
    require(bool(selected), "No matching rows. Refresh the report.")
    section = dict(columns=["Amount LKR" if c == "Amount (cents)" else c for c in columns], rows=selected)
    data = dict(start=start, end=end, sections={report.title(): section})
    return {"content": b64encode(render(data, format)).decode("ascii")}
