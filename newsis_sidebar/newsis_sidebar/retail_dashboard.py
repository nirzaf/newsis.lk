"""Read-only Website Retail Desk projections. No generic document or field access."""

import hashlib
import json
import re
from collections import defaultdict
from datetime import date
from decimal import Decimal

import frappe
from frappe import _

from newsis_sidebar.commerce import WEB_PARTY
from newsis_sidebar.retail import access_level

LOG = "QTS Sync Record"
CHANNEL = "custom_newsis_channel"
FINANCE = ("admin", "accounts")
SALES = (*FINANCE, "manager")
PAGE_SIZE = 25
MAX_RECORDS = 2000
AMOUNTS = (
    "collected",
    "fee",
    "settled",
    "refund_pending",
    "courier_due",
    "gateway_due",
    "pending",
    "refunded",
)


def _read(doctype, filters, fields, *, or_filters=None):
    # Desk-only roles have no standard document access. All queries and output
    # columns are defined here, after authorization. Never return source rows.
    rows = frappe.get_all(
        doctype,
        filters=filters,
        or_filters=or_filters,
        fields=fields,
        order_by="creation desc, name desc",
        limit_page_length=MAX_RECORDS + 1,
    )
    if len(rows) > MAX_RECORDS:
        frappe.throw(_("Too many website records. Select a shorter date range."))
    return rows


def _dates(start, end):
    try:
        if start:
            start = date.fromisoformat(start).isoformat()
        if end:
            end = date.fromisoformat(end).isoformat()
        if start and end and start > end:
            raise ValueError
    except ValueError:
        frappe.throw(_("Choose a valid date range."))
    filters = []
    if start:
        filters.append(["creation", ">=", start])
    if end:
        filters.append(["creation", "<=", end + " 23:59:59.999999"])
    return filters


def _details(record):
    try:
        data = json.loads(record.get("details") or "{}")
    except (ValueError, TypeError):
        return {}
    return data if isinstance(data, dict) else {}


def _label(value):
    return str(value)[:140] if type(value) in (str, int) else ""


def _profiles(level, dates=None, names=None):
    """A legacy RETAIL customer needs a canonical QTS link. Never follow it into wholesale."""
    if names is not None and not names:
        return {}
    scope = [["target", "in", names]] if names is not None else dates
    links = _read(
        LOG,
        scope
        + [
            ["kind", "=", "Customer"],
            ["state", "=", "Linked"],
            ["target_type", "=", "Customer"],
        ],
        ["target", "source_id", "name", "sync_key"],
    )
    identities = defaultdict(set)
    for link in links:
        if (
            link["target"]
            and link["source_id"]
            and link["name"] == link["sync_key"] == "customer-" + link["source_id"]
        ):
            identities[link["target"]].add(link["source_id"])
    fields = ["name", "customer_group", "email_id", CHANNEL]
    if level != "inventory":
        fields.extend(["customer_name", "creation", "disabled"])
    if level in SALES:
        fields.append("mobile_no")
    customers = {}
    if names is None:
        customers = {
            c["name"]: c
            for c in _read(
                "Customer",
                dates,
                fields,
                or_filters=[
                    [CHANNEL, "=", "Website"],
                    ["customer_group", "=", "Website Retail"],
                ],
            )
        }
        names = list(identities)
    if names:
        for c in _read("Customer", {"name": ["in", names]}, fields):
            customers[c["name"]] = c
    # A corrupted Customer.target must not turn another legacy RETAIL
    # account into a website buyer. Cross-check the historical email key.
    legacy = [
        name
        for name, c in customers.items()
        if c["customer_group"] == "RETAIL" and name in identities
    ]
    verified = set()
    if legacy:
        for identity in _read(
            LOG,
            {
                "kind": "Identity",
                "state": "Linked",
                "target_type": "Customer",
                "target": ["in", legacy],
            },
            ["name", "sync_key", "target"],
        ):
            name = identity["target"]
            email = (customers[name]["email_id"] or "").strip().lower()
            key = "email-" + hashlib.sha256(json.dumps(email).encode()).hexdigest()
            if email and identity["name"] == identity["sync_key"] == key:
                verified.add(name)
    result = {}
    for name, c in customers.items():
        if c[CHANNEL] not in ("Website", "", None) or not (
            c["customer_group"] == "Website Retail" or name in verified
        ):
            continue
        if name == WEB_PARTY:
            # This is the posting account, never a buyer in the historical directory.
            if dates is None:
                result[name] = (
                    {}
                    if level == "inventory"
                    else dict(customer=name, customer_name=name)
                )
            continue
        row = {}
        if level != "inventory":
            row.update(customer=name, customer_name=c["customer_name"])
        if level in SALES:
            row.update(email=c["email_id"], phone=c["mobile_no"])
        if dates is not None:
            row.update(
                date=str(c["creation"])[:10],
                status="Disabled" if c["disabled"] else "Active",
            )
            if level in SALES:
                row["identities"] = ", ".join(
                    sorted(i for i in identities[name] if not i.startswith("guest-"))
                )
        result[name] = row
    return result


def _orders(level, dates):
    records = _read(
        LOG,
        dates + [["kind", "=", "Order"], ["target_type", "=", "Sales Order"]],
        [
            "name",
            "sync_key",
            "source_id",
            "order_id",
            "target",
            "state",
            "details",
            "creation",
        ],
    )
    links = {
        r["target"]: r
        for r in records
        if r["target"]
        and r["order_id"]
        and r["order_id"] == r["source_id"]
        and re.fullmatch(r"order_[a-zA-Z0-9_-]{1,120}", r["order_id"])
        and r["name"] == r["sync_key"] == "order-" + r["order_id"]
    }
    fields = ["name", "creation", "status", "docstatus", "po_no", CHANNEL]
    fields += ["customer", "shipping_address_name", "selling_price_list"]
    if level in SALES:
        fields += ["grand_total", "currency"]
    # A channel tag is sufficient for new ERP orders. A PO number alone is
    # never evidence of a historical Medusa link.
    tagged = _read("Sales Order", dates + [[CHANNEL, "=", "Website"]], fields)
    sales = {s["name"]: s for s in tagged}
    if links:
        for sale in _read("Sales Order", {"name": ["in", list(links)]}, fields):
            if (
                sale[CHANNEL] in (None, "", "Website")
                and sale["docstatus"] in (1, 2)
                and sale["po_no"] == links[sale["name"]]["order_id"]
            ):
                sales[sale["name"]] = sale
            else:
                links.pop(sale["name"], None)
    buyers = _profiles(level, names=list({s["customer"] for s in sales.values()}))
    addresses = list(
        {
            s["shipping_address_name"]
            for s in sales.values()
            if s["shipping_address_name"]
        }
    )
    cities = (
        {
            a["name"]: a["city"]
            for a in _read("Address", {"name": ["in", addresses]}, ["name", "city"])
        }
        if addresses
        else {}
    )
    rows = []
    for name, sale in sales.items():
        link = links.get(name, {})
        if (
            sale["customer"] not in buyers
            or sale["selling_price_list"] != "RETAIL"
            or (not link and (sale["po_no"] or "").startswith("order_"))
        ):
            continue
        data = _details(link)
        row = dict(
            _buyer=sale["customer"],
            **buyers[sale["customer"]],
            district=_label(data.get("district")),
            city=_label(data.get("city") or cities.get(sale["shipping_address_name"])),
            sales_order=name,
            order_id=link.get("order_id", ""),
            display_id=_label(data.get("display_id")),
            date=str(link.get("creation") or sale["creation"])[:10],
            status=link.get("state") or sale["status"],
            erp_status=sale["status"],
            fulfillment_status=_label(data.get("fulfillment_status")),
        )
        if level != "inventory":
            row.update(
                payment_status=_label(data.get("payment_status")),
            )
        if level in SALES and sale["currency"] == "LKR":
            row["total"] = sale["grand_total"]
        rows.append(row)
    return sorted(rows, key=lambda r: (r["date"], r["sales_order"]), reverse=True)


def _events(ids, kinds, level):
    result = defaultdict(list)
    if not ids:
        return result
    fields = [
        "name",
        "sync_key",
        "order_id",
        "kind",
        "target",
        "target_type",
        "source_id",
        "state",
        "creation",
    ]
    if "Return" in kinds:
        fields.append("details")
    if level in FINANCE and "Refund" in kinds:
        fields.extend(["amount", "currency"])
    for event in _read(LOG, {"order_id": ["in", ids], "kind": ["in", kinds]}, fields):
        if not event["source_id"] or event["name"] != event["sync_key"]:
            continue
        if event["kind"] == "Return receipt":
            valid = event["name"].startswith("receipt-" + event["source_id"] + "-")
        else:
            valid = event["name"] == event["kind"].lower() + "-" + event["source_id"]
        if valid:
            result[event["order_id"]].append(event)
    return result


def _units(data):
    if isinstance(data, dict) and all(type(x) is int and x >= 0 for x in data.values()):
        return sum(data.values())
    return None


def _activity(view, rows, ids, level):
    kinds = {
        "delivery": ["Delivery"],
        "returns": ["Return", "Return receipt"],
        "invoices": ["Invoice"],
        "refunds": ["Refund"],
    }
    if view not in kinds:
        return rows
    events = _events(ids, kinds[view], level)
    documents = {}
    if view in ("delivery", "invoices", "returns"):
        dt = "Sales Invoice" if view == "invoices" else "Delivery Note"
        names = [
            e["target"]
            for group in events.values()
            for e in group
            if e["target_type"] == dt and e["target"]
        ]
        fields = ["name", "status", "posting_date", "customer", CHANNEL]
        if view == "invoices":
            fields.extend(["currency", "grand_total"])
            if level in FINANCE:
                fields.append("outstanding_amount")
        # An accounts officer can issue an ERP invoice while QTS stays in review.
        # Include it through its order items, even before there is a QTS invoice link.
        if view in ("delivery", "invoices") and rows:
            source = "sales_order" if view == "invoices" else "against_sales_order"
            references = {
                r["sales_order"]: r["order_id"] for r in rows if r["order_id"]
            }
            if references:
                seen = {
                    (oid, e["target"]) for oid, group in events.items() for e in group
                }
                for item in _read(
                    dt + " Item",
                    {"parenttype": dt, source: ["in", list(references)]},
                    ["parent", source],
                ):
                    oid = references[item[source]]
                    key = oid, item["parent"]
                    if key not in seen:
                        seen.add(key)
                        names.append(item["parent"])
                        events[oid].append(
                            dict(
                                kind=kinds[view][0],
                                target_type=dt,
                                target=item["parent"],
                                state="",
                                creation="",
                            )
                        )
        if names:
            documents = {
                d["name"]: d
                for d in _read(dt, {"name": ["in", names]}, fields)
                if not d[CHANNEL] or d[CHANNEL] == "Website"
            }
    output = []
    for order in rows:
        group = events[order["order_id"]]
        receipts = defaultdict(list)
        for e in group:
            if (
                e["kind"] == "Return receipt"
                and e["target_type"] == "Delivery Note"
                and e["target"] in documents
                and documents[e["target"]]["customer"] == order["_buyer"]
            ):
                receipts[e["source_id"]].append(e["target"])
        for event in group:
            if event["kind"] == "Return receipt":
                continue
            row = {
                **order,
                "status": event["state"],
                "event_date": str(event["creation"])[:10],
            }
            if view in ("delivery", "invoices"):
                doc = documents.get(event["target"])
                if (
                    not doc
                    or event["target_type"] != dt
                    or doc["customer"] != order["_buyer"]
                ):
                    continue
                row.update(
                    document=doc["name"],
                    status=doc["status"],
                    event_date=str(doc["posting_date"]),
                )
                if view == "invoices" and doc["currency"] == "LKR":
                    row["invoice_total"] = doc["grand_total"]
                    if level in FINANCE:
                        row["outstanding"] = doc["outstanding_amount"]
            elif view == "returns":
                if (
                    event["target_type"] != "Sales Order"
                    or event["target"] != order["sales_order"]
                ):
                    continue
                data = _details(event)
                row.update(
                    return_id=event["source_id"],
                    requested=_units(data.get("requested")),
                    received=_units(data.get("received")),
                    receipts=", ".join(receipts[event["source_id"]]),
                )
            elif level in FINANCE:
                row["refund_id"] = event["source_id"]
                if event["currency"] == "LKR":
                    row["refund_amount"] = event["amount"]
            output.append(row)
    return output


def _enrich(rows, level, view):
    ids = [r["order_id"] for r in rows if r["order_id"]]
    if level in FINANCE and ids:
        from newsis_sidebar.retail_finance import summary

        balances = summary(ids)
        for row in rows:
            balance = balances.get(row["order_id"]) or {}
            row["can_reconcile"] = bool(balance)
            row["method"] = _label(balance.get("method"))
            row["settlement"] = _label(balance.get("status"))
            for key in AMOUNTS:
                row[key] = balance.get(key)
    if level != "inventory" and ids:
        payments = _events(ids, ["Payment"], level)
        for row in rows:
            if not row["payment_status"]:
                states = {p["state"] for p in payments[row["order_id"]] if p["state"]}
                row["payment_status"] = ", ".join(sorted(states))
    if rows:
        items = defaultdict(list)
        products = defaultdict(set)
        for line in _read(
            "Sales Order Item",
            {
                "parenttype": "Sales Order",
                "parent": ["in", [r["sales_order"] for r in rows]],
            },
            ["parent", "item_code", "qty", "uom", "warehouse"],
        ):
            products[line["parent"]].add(line["item_code"])
            items[line["parent"]].append(
                "{item_code} × {qty} {uom} · {warehouse}".format(**line)
            )
        for row in rows:
            row["product"] = sorted(products[row["sales_order"]])
            if view == "orders" and level != "support":
                row["items"] = ", ".join(items[row["sales_order"]])
    return _activity(view, rows, ids, level)


def _metrics(rows, level, view):
    if view == "customers":
        return {
            "customers": len(rows),
            "active": sum(r["status"] == "Active" for r in rows),
        }
    orders = {r["sales_order"]: r for r in rows}.values()
    result = {"orders": len(orders)}
    if view in ("delivery", "invoices", "returns", "refunds"):
        result[view] = len(rows)
    if level in SALES:
        active = [r for r in orders if r["erp_status"] not in ("Cancelled", "Draft")]
        result["total"] = sum(Decimal(str(r.get("total") or 0)) for r in active)
    if level in FINANCE:
        for field in AMOUNTS:
            result[field] = sum(Decimal(str(r.get(field) or 0)) for r in orders)
    return result


@frappe.whitelist(methods=["GET"])
def get_dashboard(
    view: str = "orders",
    search: str = "",
    start: str = "",
    end: str = "",
    product: str = "",
    city: str = "",
    district: str = "",
    status: str = "",
    fulfillment_status: str = "",
    payment_status: str = "",
    method: str = "",
    settlement: str = "",
    offset: int = 0,
):
    """Return one page and whole-filter metrics for the current Desk user."""
    level = access_level()
    if level not in (*SALES, "support", "inventory"):
        frappe.throw(_("Website Retail access required."), frappe.PermissionError)
    views = ["orders", "delivery", "returns"]
    if level != "inventory":
        views.extend(["customers", "refunds"])
    if level in SALES:
        views.append("invoices")
    if level in FINANCE:
        views.append("finance")
    views.append("reports")
    filters = dict(
        city=city,
        district=district,
        status=status,
        fulfillment_status=fulfillment_status,
        payment_status=payment_status,
        method=method,
        settlement=settlement,
    )
    if (
        any(
            type(x) is not str or len(x) > 140
            for x in (view, search, start, end, product, *filters.values())
        )
        or type(offset) is not int
        or offset < 0
    ):
        frappe.throw(_("Invalid dashboard filters."))
    if (
        view not in views
        or (level not in FINANCE and (method or settlement))
        or (level == "inventory" and payment_status)
    ):
        frappe.throw(_("This view or filter is restricted."), frappe.PermissionError)
    dates = _dates(start, end)
    rows = (
        list(_profiles(level, dates=dates).values())
        if view == "customers"
        else _enrich(_orders(level, dates), level, view)
    )
    if view == "finance":
        rows = [r for r in rows if r["order_id"]]
    options = {
        key: sorted({r[key] for r in rows if r.get(key)})
        for key in filters
        if any(key in r for r in rows)
    }
    if view != "customers":
        options["product"] = sorted({item for r in rows for item in r["product"]})
    for r in rows:
        r.pop("_buyer", None)
    needle = search.strip().casefold()
    rows = [
        r
        for r in rows
        if (not product or product in r.get("product", []))
        and all(not v or r.get(k) == v for k, v in filters.items())
        and (
            not needle
            or any(
                needle in str(value).casefold()
                for value in r.values()
                if value is not None
            )
        )
    ]
    metrics = _metrics(rows, level, view)
    if view == "reports":
        groups = defaultdict(list)
        by = ["status", "fulfillment_status"]
        if level != "inventory":
            by.append("payment_status")
        if level in FINANCE:
            by.extend(["method", "settlement"])
        for row in rows:
            groups[tuple(row.get(k) for k in by)].append(row)
        rows = [
            {**dict(zip(by, values)), **_metrics(group, level, view)}
            for values, group in groups.items()
        ]
    return dict(
        level=level,
        views=views,
        options=options,
        metrics=metrics,
        count=len(rows),
        rows=rows[offset : offset + PAGE_SIZE],
        page_size=PAGE_SIZE,
    )
