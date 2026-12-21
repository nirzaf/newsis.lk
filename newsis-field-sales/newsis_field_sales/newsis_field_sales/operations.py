import math
import frappe
from .access import (
    customer_id,
    gps,
    insert,
    integer,
    money,
    photo,
    require,
    text,
    timestamp,
    cents,
)
from .catalog import inventory


def checkin(ctx, p, record):
    gps(p)
    frappe.get_doc("Warehouse", ctx.warehouse, for_update=True)
    opening = inventory(ctx.warehouse, True)
    require(
        isinstance(p.get("stock"), dict)
        and all(integer(i) >= 0 for i in p["stock"].values())
        and {sku: q for sku, q in opening.items() if q}
        == {sku: q for sku, q in p["stock"].items() if q},
        "Opening stock differs from the vehicle",
    )
    day = insert(
        "Field Sales Session",
        session_id=record.session_id,
        agent=ctx.user,
        device=ctx.device,
        route=ctx.route,
        warehouse=ctx.warehouse,
        started_at=record.occurred,
        state="Open",
        active_vehicle=ctx.warehouse,
        active_agent=ctx.user,
        opening=frappe.as_json(opening),
    )
    if p.get("photo") not in (None, ""):
        photo(p["photo"], day, "checkin")
    return day.name


def active_session(ctx, record):
    day = frappe.get_doc("Field Sales Session", record.session_id, for_update=True)
    if (day.agent, day.device, day.route, day.warehouse) != (
        ctx.user,
        ctx.device,
        ctx.route,
        ctx.warehouse,
    ):
        raise frappe.PermissionError
    require(
        day.state == "Open" and timestamp(day.started_at) <= timestamp(record.occurred),
        "Check in before selling",
    )
    return day


def checkout(ctx, p, record):
    gps(p)
    day = active_session(ctx, record)
    stock = inventory(ctx.warehouse, True)
    counts = p.get("stock")
    require(
        isinstance(counts, dict)
        and all(integer(q) >= 0 for q in counts.values())
        and all(sku in counts for sku, q in stock.items() if q)
        and all(sku in stock or q == 0 for sku, q in counts.items()),
        "Count all vehicle stock",
    )
    variance = {
        sku: integer(counts[sku]) - qty
        for sku, qty in stock.items()
        if counts.get(sku, 0) != qty
    }
    cash = integer(p.get("cash"))
    expected = sum(
        cents(v)
        for v in frappe.get_all(
            "Mobile Sync Transaction",
            filters=dict(session_id=day.name, agent=ctx.user, state="Synced"),
            pluck="cash",
        )
    )
    rec = insert(
        "Field Sales Settlement",
        agent=ctx.user,
        workday=day.name,
        declared=money(cash),
        expected=money(expected),
        difference=(cash - expected) / 100,
        variance=frappe.as_json(variance),
        expected_stock=frappe.as_json(stock),
        state="Review" if variance or cash != expected else "Balanced",
        remark=text(p.get("remark"), 500, True),
    )
    if p.get("photo") not in (None, ""):
        photo(p["photo"], day, "checkout")
    day.update(
        dict(
            state="Closed",
            ended_at=record.occurred,
            active_vehicle=None,
            active_agent=None,
        )
    )
    day.save(ignore_permissions=True)
    return rec.name


def customer(ctx, p, record):
    lat, lng = gps(
        dict(latitude=p.get("latitude"), longitude=p.get("longitude"), accuracy=0)
    )
    name = text(p.get("name"))
    phone = text(p.get("phone"), 30)
    require(
        not frappe.db.exists("Customer", {"customer_name": name})
        and not frappe.db.exists("Field Route Stop", {"phone": phone}),
        "Check for an existing customer",
    )
    customer = insert(
        "Customer",
        customer_name=name,
        customer_type="Company",
        customer_group=ctx.settings.customer_group,
        territory=ctx.settings.territory,
    )
    contact_name = text(p.get("contactName"), 140, True)
    mobile = text(p.get("mobile"), 30, True)
    email = text(p.get("email"), 140, True)
    if contact_name or mobile or email:
        numbers = [
            dict(
                phone=phone,
                is_primary_phone=1,
                is_primary_mobile_no=int(phone == mobile),
            )
        ]
        if mobile and mobile != phone:
            numbers.append(dict(phone=mobile, is_primary_mobile_no=1))
        contact = insert(
            "Contact",
            first_name=contact_name or name,
            phone_nos=numbers,
            email_ids=[dict(email_id=email, is_primary=1)] if email else [],
            links=[dict(link_doctype="Customer", link_name=customer.name)],
        )
        customer.reload()
        customer.customer_primary_contact = contact.name
        customer.save(ignore_permissions=True)
    stop = insert(
        "Field Route Stop",
        route=ctx.route,
        customer=customer.name,
        shop_name=name,
        phone=phone,
        address=text(p.get("address"), 500),
        lat=lat,
        lng=lng,
    )
    photo(p.get("photo"), stop, "shop")
    record.customer = customer.name
    return customer.name


def visit(ctx, p, record):
    shop = customer_id(ctx, p.get("customerId"))
    lat, lng = gps(p)
    start = timestamp(p.get("arrival"))
    require(start <= timestamp(record.occurred))
    outcome = p.get("outcome")
    require(
        outcome in ("sale", "no_sale", "no_stock", "closed", "collection", "return")
    )
    stop = frappe.db.get_value(
        "Field Route Stop",
        dict(customer=shop, route=ctx.route),
        ["lat", "lng"],
        as_dict=True,
    )
    dlat, dlon = math.radians(lat - stop.lat), math.radians(lng - stop.lng)
    h = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat))
        * math.cos(math.radians(stop.lat))
        * math.sin(dlon / 2) ** 2
    )
    dist = round(12742000 * math.asin(min(1, math.sqrt(h))))
    doc = insert(
        "Customer Visit",
        agent=ctx.user,
        customer=shop,
        workday=record.session_id,
        arrival=p["arrival"],
        departure=record.occurred,
        outcome=outcome,
        lat=lat,
        lng=lng,
        distance=dist,
        exception=int(dist > ctx.settings.tolerance),
        remark=text(p.get("remark"), 500, True),
    )
    photo(p.get("photo"), doc, "visit")
    record.customer = shop
    return doc.name
