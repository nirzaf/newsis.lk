"""Field Sales Q96–Q108. Fold submitted, scoped ERP rows into integer-cent totals."""

from bisect import bisect_left
from collections import defaultdict
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from .access import cents

COLOMBO = ZoneInfo("Asia/Colombo")


def local_day(stamp):
    return datetime.fromisoformat(stamp).astimezone(COLOMBO).date().isoformat()


def ratio(value, total, scale=10000):
    """Percentages in basis points, undefined when the denominator is zero."""
    if total <= 0:
        return None
    rounded = (abs(value) * scale + total // 2) // total
    return -rounded if value < 0 else rounded


def _stop_links(stops, bills):
    """Resolve each sale UUID to at most one outcome on its original route."""
    stops.sort(key=lambda v: datetime.fromisoformat(v.occurred))
    departures = [datetime.fromisoformat(v.occurred) for v in stops]
    claims = defaultdict(set)
    legacy = []
    for stop, departure in zip(stops, departures):
        if stop.outcome != "sale":
            continue
        events = getattr(stop, "sale_events", None)
        if events is None:
            legacy.append((departure, stop.name))
        else:
            for event in events:
                claims[event].add(stop.name)

    historical = legacy and all(getattr(v, "sale_events", None) is None for v in stops)
    for bill in bills:
        issued = datetime.fromisoformat(bill.occurred)
        linked = claims.get(getattr(bill, "event_id", None))
        if linked:
            if len(linked) == 1:
                yield next(iter(linked)), bill
            # Conflicting links cannot be resolved by guessing the nearest visit.
            continue
        if historical:
            # Preserve the historical calculation only for pre-link shifts.
            _, name = min(
                legacy, key=lambda v: (abs(issued - v[0]), v[0] < issued, v[1])
            )
            yield name, bill
            continue
        # An offline receipt may reach ERP after the visit. Use the same
        # (previous departure, departure] interval as the locked write path.
        # Never override a known empty snapshot for a sale already on the server.
        i = bisect_left(departures, issued)
        if i == len(stops) or stops[i].outcome != "sale":
            continue
        stop = stops[i]
        # Automatic visits have exact transaction identities even after late sync.
        if getattr(stop, "automatic", False):
            continue
        if i + 1 < len(stops) and (
            departures[i] == departures[i + 1]
            or datetime.fromisoformat(stops[i + 1].arrival) <= issued
        ):
            continue
        if getattr(stop, "sale_events", None) is None or (
            getattr(bill, "synced_at", None) and bill.synced_at > stop.synced_at
        ):
            yield stop.name, bill


def match_calls(visits, sales):
    """Count the union of billed SKUs per productive visit, including split bills."""
    stops = defaultdict(list)
    receipts = defaultdict(list)
    for visit in visits:
        stops[visit.agent, visit.session_id, visit.route, visit.customer].append(visit)
    for sale in sales:
        if (
            sale.docstatus == 1
            and not sale.is_return
            and not getattr(sale, "is_replacement", False)
        ):
            receipts[sale.agent, sale.session_id, sale.route, sale.customer].append(
                sale
            )
    calls = defaultdict(set)
    for key, group in stops.items():
        for visit_id, bill in _stop_links(group, receipts[key]):
            calls[visit_id].update(
                line.item_code for line in bill.lines if billed(line)
            )
    return calls


def billed(line):
    return not line.is_free_item and line.stock_qty > 0 and line.net_amount > 0


def allocate(amount, lines):
    """Allocate collected cents by billed line value using largest remainders."""
    weights = [max(0, cents(line.net_amount)) for line in lines]
    total = sum(weights)
    if not total or amount <= 0:
        return []
    splits = [divmod(amount * weight, total) for weight in weights]
    order = sorted(range(len(lines)), key=lambda i: -splits[i][1])
    extra = set(order[: amount - sum(value for value, _ in splits)])
    return [(line, splits[i][0] + (i in extra)) for i, line in enumerate(lines)]


def _metrics():
    return dict(
        visits=0,
        calls=0,
        skuCount=0,
        buyers=set(),
        gross=0,
        discount=0,
        units=defaultdict(int),
    )


def measure(invoices, payments, visits, assigned, start, end):
    """Date sales by ERP posting date and visits by Colombo visit departure."""
    days = defaultdict(lambda: dict(sales=0, collections=0, invoices=0, cancelled=0))
    stats = defaultdict(_metrics)
    # Compact outlet keys let a device union across days without new customer data.
    buyers = {}
    calls = match_calls(visits, invoices)
    for visit in visits:
        day = local_day(visit.occurred)
        if start <= day <= end:
            data = stats[day]
            data["visits"] += 1
            if visit.name in calls:
                data["calls"] += 1
                data["skuCount"] += len(calls[visit.name])
    for invoice in invoices:
        day = str(invoice.posting_date)
        if not start <= day <= end:
            continue
        if invoice.docstatus == 2 and not invoice.is_return:
            days[day]["cancelled"] += 1
        if invoice.docstatus != 1:
            continue
        days[day]["sales"] += cents(invoice.net_total)
        if invoice.is_return:
            continue
        days[day]["invoices"] += 1
        # A replacement offsets its credit note in net sales and is an ERP
        # invoice for Q103. It does not represent another purchase or unit sold.
        if getattr(invoice, "is_replacement", False):
            continue
        data = stats[day]
        data["buyers"].add(buyers.setdefault(invoice.customer, len(buyers)))
        for line in invoice.lines:
            if not billed(line):
                continue
            net = cents(line.net_amount)
            gross = max(
                net,
                cents(Decimal(str(line.price_list_rate or 0)) * Decimal(str(line.qty))),
            )
            data["gross"] += gross
            data["discount"] += gross - net
            data["units"][line.item_code] += int(line.stock_qty)
    for payment in payments:
        day = str(payment.posting_date)
        if payment.docstatus == 1 and start <= day <= end:
            days[day]["collections"] += cents(payment.received_amount)
    metrics = []
    for day, row in sorted(stats.items()):
        row["buyers"] = sorted(row["buyers"])
        row["units"] = [
            dict(sku=sku, units=n) for sku, n in sorted(row["units"].items())
        ]
        metrics.append(dict(date=day, **row))
    return dict(
        days=[dict(date=day, **row) for day, row in sorted(days.items())],
        assigned=assigned,
        metrics=metrics,
    )


def indicators(report):
    """Period aggregation also used for the daily management report."""
    days, metrics = report["days"], report["metrics"]
    calls = sum(d["calls"] for d in metrics)
    outlets = len({key for d in metrics for key in d["buyers"]})
    cancelled = sum(d["cancelled"] for d in days)
    units = defaultdict(int)
    for day in metrics:
        for item in day["units"]:
            units[item["sku"]] += item["units"]
    return dict(
        visits=sum(d["visits"] for d in metrics),
        calls=calls,
        skuAverage=ratio(sum(d["skuCount"] for d in metrics), calls, 100),
        outlets=outlets,
        coverage=ratio(outlets, report["assigned"]),
        discount=ratio(
            sum(d["discount"] for d in metrics), sum(d["gross"] for d in metrics)
        ),
        cancellation=ratio(cancelled, cancelled + sum(d["invoices"] for d in days)),
        reach=dict(sorted(units.items())),
    )


def target_progress(targets, invoices, payments, start, end):
    """Never merge overlapping route, product, category and rep targets."""
    result = []
    for target in targets:
        month = target["month"]
        if not start[:7] <= month <= end[:7]:
            continue
        route = target.get("route", "")
        product = target.get("product", "")
        category = target.get("category", "")

        def matches(doc):
            return (
                doc.docstatus == 1
                and str(doc.posting_date)[:7] == month
                and str(doc.posting_date) <= end
                and (not route or doc.route == route)
            )

        def eligible(line):
            return (not product or line.item_code == product) and (
                not category or line.item_group == category
            )

        amounts = defaultdict(lambda: dict(sales=0, collections=0))
        for invoice in invoices:
            if matches(invoice):
                value = (
                    sum(
                        cents(line.net_amount)
                        for line in invoice.lines
                        if eligible(line)
                    )
                    if product or category
                    else cents(invoice.net_total)
                )
                amounts[str(invoice.posting_date)]["sales"] += value
        for payment in payments:
            if matches(payment):
                value = (
                    sum(n for line, n in payment.shares if eligible(line))
                    if product or category
                    else cents(payment.received_amount)
                )
                amounts[str(payment.posting_date)]["collections"] += value
        days = [dict(date=day, **row) for day, row in sorted(amounts.items())]
        result.append(
            dict(
                month=month,
                route=route,
                product=product,
                category=category,
                sales=target["sales"],
                collections=target["collections"],
                days=days,
            )
        )
    return result
