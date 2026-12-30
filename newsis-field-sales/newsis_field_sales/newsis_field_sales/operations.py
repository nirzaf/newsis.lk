import json
import math
from datetime import date

import frappe
from .access import (
    customer_id,
    gps,
    identity,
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
from .customer_scope import WEBSITE_GROUP, field_only, require_field_customer


def vehicle_transfer(ctx, p, record):
    from .stock import request_transfer

    return request_transfer(
        record.name,
        ctx.warehouse,
        text(p.get("destination")),
        text(p.get("sku")),
        integer(p.get("qty"), 1, 100000),
        text(p.get("reason"), 400),
        ctx.device,
    )


def checkin(ctx, p, record):
    from .tour import record_attendance

    gps(p)
    record_attendance(ctx, p, record)
    frappe.get_doc("Warehouse", ctx.warehouse, for_update=True)
    opening = inventory(ctx.warehouse, True, physical=True)
    from . import item_codes

    raw = p.get("stock")
    mapping = item_codes.aliases(raw) if isinstance(raw, dict) else {}
    counts = item_codes.keyed(raw, mapping)
    require(
        isinstance(counts, dict)
        and all(integer(q) >= 0 for q in counts.values())
        and all(sku in counts for sku, q in opening.items() if q)
        and all(sku in opening or q == 0 for sku, q in counts.items()),
        "Verify each vehicle stock quantity",
    )
    delta = {
        sku: counts.get(sku, 0) - q
        for sku, q in opening.items()
        if counts.get(sku, 0) != q
    }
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
        # An offline check-in can reach ERP after a rename. Keep the device's
        # original codes for this shift, without changing any physical quantities.
        opening=frappe.as_json(item_codes.keyed(opening, {v: k for k, v in mapping.items()})),
        hr_employee=frappe.db.get_value("Route Assignment", ctx.user, "employee"),
        hr_sync="Pending",
    )
    photo(p.get("photo"), day, "checkin")
    if delta:
        from .approvals import request

        request(
            "stock_discrepancy",
            day.name,
            "Opening stock difference. Review before any correction.",
            {"opening": True, "variance": delta},
            key=record.name,
        )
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


def _shift_cash(ctx, session):
    """Count submitted cash receipts for this shift, including split collections."""
    from .returns import reversed_sales

    rows = frappe.db.get_values(
        "Mobile Sync Transaction",
        dict(session_id=session, agent=ctx.user, warehouse=ctx.warehouse, state="Synced", cash=[">", 0]),
        ["name", "kind", "reference", "customer", "cash", "details"], as_dict=True, for_update=True,
    )
    receipts = {}
    legacy = {}
    for row in rows:
        key = row.reference if row.kind == "payment" else json.loads(row.details or "{}").get("cashPayment")
        if not key:
            # Older sale events do not identify their till voucher. Only
            # exclude a verified cancellation, never guess by amount.
            legacy[row.name] = cents(row.cash)
            continue
        require(key not in receipts, "Review duplicate cash receipts with Accounts.")
        receipts[key] = row
    total = 0
    if legacy:
        cancelled = {event for event, _, _ in reversed_sales(ctx, session)}
        total = sum(value for key, value in legacy.items() if key not in cancelled)
    if receipts:
        payments = frappe.db.get_values(
            "Payment Entry",
            dict(name=["in", sorted(receipts)], company=ctx.settings.company, payment_type="Receive",
                 mode_of_payment="Cash", party_type="Customer", paid_to_account_currency="LKR"),
            ["name", "party", "received_amount", "docstatus"], as_dict=True, for_update=True,
        )
        require(
            len(payments) == len(receipts) and all(
                p.docstatus in (1, 2) and p.party == receipts[p.name].customer
                and cents(p.received_amount) == cents(receipts[p.name].cash) for p in payments
            ),
            "Cash receipt changed. Ask Accounts to review the shift before handover.",
        )
        total += sum(cents(p.received_amount) for p in payments if p.docstatus == 1)
    return total


def checkout(ctx, p, record):
    from .tour import record_attendance

    gps(p)
    day = active_session(ctx, record)
    record_attendance(ctx, p, record, started_at=day.started_at)
    stock = inventory(ctx.warehouse, True, physical=True)
    counts = p.get("stock") or {}
    require(
        isinstance(counts, dict)
        and all(integer(q) >= 0 for q in counts.values())
        and (not counts or all(sku in counts for sku, q in stock.items() if q))
        and all(sku in stock or q == 0 for sku, q in counts.items()),
        "Count all vehicle stock",
    )
    variance = {
        sku: integer(counts[sku]) - qty
        for sku, qty in stock.items()
        if counts and counts.get(sku, 0) != qty
    }
    cash = integer(p.get("cash"))
    expected = _shift_cash(ctx, day.name)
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
    photo(p.get("photo"), day, "checkout")
    from .approvals import request

    if variance:
        request(
            "stock_discrepancy",
            day.name,
            "Closing stock difference. Verify the physical count.",
            dict(variance=variance),
            key=record.name,
        )
    request(
        "cash_handover",
        rec.name,
        f"Declared LKR {cash / 100:,.2f} · Expected LKR {expected / 100:,.2f}",
        dict(declared=cash, expected=expected),
    )

    day.update(
        dict(
            state="Closed",
            ended_at=record.occurred,
            active_vehicle=None,
            active_agent=None,
            pending_route=None,
        )
    )
    day.save(ignore_permissions=True)
    return rec.name


def _phone(value, *, mobile=False):
    import re

    number = text(value, 30).replace(" ", "").replace("-", "")
    match = re.fullmatch(r"(?:0|(?:\+|00)?94)([1-9][0-9]{8})", number)
    require(
        match and (not mobile or match[1].startswith("7")),
        "Enter a Sri Lankan phone number and check the optional mobile",
    )
    return "0" + match[1]


def _duplicate_outlet(name, phone, mobile, email):
    """Compare across routes without disclosing another agent's customer."""
    from pypika.functions import Lower

    # Match older imports with different spacing, prefixes and punctuation.
    sep = "[- ()]*"
    suffixes = [sep.join(n[1:]) for n in {phone, mobile} if n]
    pattern = (
        "^"
        + sep
        + "(0|[+]?94|0094)?"
        + sep
        + "("
        + "|".join(suffixes)
        + ")"
        + sep
        + "$"
    )
    stop = frappe.qb.DocType("Field Route Stop")
    if (
        frappe.qb.from_(stop)
        .select(stop.name)
        .where(field_only(stop.customer))
        .where((Lower(stop.shop_name) == name.lower()) | stop.phone.regexp(pattern))
        .limit(1)
        .run()
    ):
        return True
    shop = frappe.qb.DocType("Customer")
    contact = frappe.qb.DocType("Contact")
    duplicate = (
        (Lower(shop.customer_name) == name.lower())
        | shop.mobile_no.regexp(pattern)
        | contact.phone.regexp(pattern)
        | contact.mobile_no.regexp(pattern)
    )
    if email:
        duplicate |= (Lower(shop.email_id) == email.lower()) | (
            Lower(contact.email_id) == email.lower()
        )
    return bool(
        frappe.qb.from_(shop)
        .left_join(contact)
        .on(shop.customer_primary_contact == contact.name)
        .select(shop.name)
        .where(duplicate & field_only(shop.name))
        .limit(1)
        .run()
    )


def customer(ctx, p, record):
    from .access import consistent
    from .policy import choices, config
    from . import field_requests, locations

    if "request" in p:
        return field_requests.submit(ctx, p, record)
    require(
        p.keys()
        <= {
            "id",
            "name",
            "phone",
            "contactName",
            "mobile",
            "email",
            "address",
            "address2",
            "district",
            "town",
            "category",
            "channel",
            "latitude",
            "longitude",
            "accuracy",
            "photo",
            "creditLimit",
            "outstanding",
            "nic",
            "brNumber",
            "duplicateReason",
        },
        "Unsupported outlet fields",
    )
    lat, lng = gps(
        dict(
            latitude=p.get("latitude"),
            longitude=p.get("longitude"),
            accuracy=p.get("accuracy", 0),
        )
    )
    name = " ".join(text(p.get("name")).split())
    phone = _phone(p.get("phone"))
    mobile = _phone(p["mobile"], mobile=True) if "mobile" in p else ""
    contact_name = text(p.get("contactName"))
    options = config()
    identity = field_requests.identity_fields(p, options.get("identification") is True)
    review = text(p["duplicateReason"], 500) if "duplicateReason" in p else ""
    email = text(p["email"]) if "email" in p else ""
    if email:
        require(
            "," not in email and frappe.utils.validate_email_address(email) == email,
            "Check the outlet email",
        )
    line1 = text(p.get("address"))
    line2 = text(p["address2"]) if "address2" in p else ""
    masters = {}
    region = {}
    for field, source in (
        ("town", "towns"),
        ("category", "categories"),
        ("channel", "channels"),
    ):
        allowed = choices(source)
        if field == "town" and "district" in p:
            region = locations.validate(p["district"], p.get("town"), allowed)
            masters.update(town=p["town"], district=p["district"])
        elif allowed or field in p:
            consistent(
                p.get(field) in allowed,
                "Choose an outlet value from the current master list",
            )
            masters[field] = p[field]
    town = masters.get("town")
    # Serialize registrations across sellers in this single-company deployment.
    frappe.get_doc("Company", ctx.settings.company, for_update=True)
    duplicate = field_requests.matched_identity(identity) or _duplicate_outlet(
        name, phone, mobile, email
    )
    consistent(
        not (duplicate or review) or options.get("duplicateApproval") is True,
        "Check the existing outlet with management before continuing",
    )
    require(ctx.settings.customer_group != WEBSITE_GROUP, "Choose a field sales customer group")
    customer = insert(
        "Customer",
        customer_name=name,
        customer_type="Company",
        customer_group=ctx.settings.customer_group,
        territory=ctx.settings.territory,
    )
    require_field_customer(customer.name)
    if identity:
        insert(field_requests.IDENTITY, customer=customer.name, **identity)
    numbers = [
        dict(phone=phone, is_primary_phone=1, is_primary_mobile_no=int(phone == mobile))
    ]
    if mobile and mobile != phone:
        numbers.append(dict(phone=mobile, is_primary_mobile_no=1))
    contact = insert(
        "Contact",
        first_name=contact_name,
        phone_nos=numbers,
        email_ids=[dict(email_id=email, is_primary=1)] if email else [],
        links=[dict(link_doctype="Customer", link_name=customer.name)],
    )
    # Legacy registrations have no controlled city. Never invent one for Address.
    if town:
        address = insert(
            "Address",
            address_title=name,
            address_type="Billing",
            address_line1=line1,
            address_line2=line2,
            city=town,
            **region,
            country="Sri Lanka",
            is_primary_address=1,
            is_shipping_address=1,
            links=[dict(link_doctype="Customer", link_name=customer.name)],
        )
    customer.reload()
    customer.customer_primary_contact = contact.name
    if town:
        customer.customer_primary_address = address.name
    customer.save(ignore_permissions=True)
    stop = insert(
        "Field Route Stop",
        route=ctx.route,
        customer=customer.name,
        shop_name=name,
        phone=phone,
        address=", ".join(v for v in (line1, line2, town) if v),
        lat=lat,
        lng=lng,
    )
    photo(p.get("photo"), stop, "shop")
    # Keep the complete registration in ERP for the office. Disabled customers
    # are excluded by both catalogue filtering and every customer_id lookup.
    if duplicate or review or options.get("outletApproval") is True:
        from .approvals import request

        customer.reload()
        customer.disabled = 1
        customer.save(ignore_permissions=True)
        masters["awaitingApproval"] = True
        warning = (
            "Possible duplicate outlet"
            if duplicate or review
            else "Outlet registration"
        )
        request(
            "duplicate_customer",
            customer.name,
            f"{warning} · {ctx.route} · {review or 'Review before activation'}",
            dict(
                route=ctx.route,
                stop=stop.name,
                revision=field_requests.revision(customer),
            ),
            key=record.name,
        )
    record.customer = customer.name
    record.details = frappe.as_json(dict(latitude=lat, longitude=lng, **masters))
    return customer.name


def _visit_observations(p):
    from .policy import choices, config

    extra = {}
    if "competitor" in p:
        item = p["competitor"]
        require(
            config().get("competitor") is True
            and isinstance(item, dict)
            and item.keys() == {"brand", "product", "price", "stock", "promotion"}
            and p.get("photo"),
            "Check competitor observation settings and fields",
        )
        extra["competitor"] = dict(
            brand=text(item["brand"]),
            promotion=text(item["promotion"]),
            product=text(item["product"]),
            price=integer(item["price"], maximum=1_000_000_000),
            stock=integer(item["stock"], maximum=1_000_000_000),
        )
    if "survey" in p:
        questions = set(choices("surveys"))
        rows = p["survey"]
        require(isinstance(rows, list) and 0 < len(rows) <= len(questions))
        answers = []
        for row in rows:
            require(isinstance(row, dict) and row.keys() == {"question", "answer"})
            question = text(row["question"])
            require(question in questions, "Choose each configured question once")
            questions.remove(question)
            answers.append(dict(question=question, answer=text(row["answer"])))
        extra["survey"] = answers
    if "displays" in p:
        allowed = set(choices("displays"))
        items = p["displays"]
        require(isinstance(items, list) and 0 < len(items) <= len(allowed))
        checked = [text(item) for item in items]
        require(
            len(set(checked)) == len(checked) and set(checked) <= allowed,
            "Check the merchandising list",
        )
        extra["displays"] = checked
    return extra


def _visit_sales(ctx, record, shop):
    """Snapshot the ERP event IDs for this stop while the shift is locked.

    On mobile the rep can open the visit form *after* printing the receipt.
    Each departure (including an unsuccessful visit) closes a stop.
    """
    departure = timestamp(record.occurred)
    events = frappe.get_all(
        "Mobile Sync Transaction",
        filters=dict(
            session_id=record.session_id,
            agent=ctx.user,
            warehouse=ctx.warehouse,
            customer=shop,
            kind=["in", ["sale", "visit"]],
            state="Synced",
        ),
        fields=["name", "occurred", "kind", "source_route", "details"],
    )
    previous = None
    sales = []
    for event in events:
        if event.source_route and event.source_route != ctx.route:
            continue
        when = timestamp(event.occurred)
        if when > departure:
            continue
        if event.kind == "visit":
            if previous is None or when > previous:
                previous = when
        elif not json.loads(event.details or "{}").get("visitId"):
            sales.append((when, event.name))
    return sorted(key for when, key in sales if previous is None or when > previous)


def _stop(ctx, record, customer, stop_id):
    """The locked session and the first synced transaction own this stop."""
    anchor = frappe.db.get_value(
        "Mobile Sync Transaction",
        dict(name=identity(stop_id), agent=ctx.user, device=ctx.device,
             warehouse=ctx.warehouse, session_id=record.session_id,
             source_route=record.source_route, customer=customer, state="Synced",
             kind=["in", ["sale", "order", "payment"]]),
        ["details"], as_dict=True, for_update=True,
    )
    require(anchor, "Visit transaction is unavailable")
    details = json.loads(anchor.details)
    require(details.get("stopId") == stop_id and details.get("visitId"))
    doc = frappe.get_doc("Customer Visit", details["visitId"], for_update=True)
    require(doc.agent == ctx.user and doc.customer == customer and doc.workday == record.session_id)
    seconds = (timestamp(record.occurred) - timestamp(doc.departure)).total_seconds()
    require(0 <= seconds <= 3600, "Visit time is outside the current stop")
    return doc


def automatic_visit(ctx, record, payload, stop_id, point):
    # Keep the finance document as the sync reference. The visit and its link
    # commit in the same transaction and are skipped on exact digest replay.
    outcome = "collection" if record.kind == "payment" else "sale"
    if stop_id == record.name:
        doc = insert(
            "Customer Visit", agent=ctx.user, customer=record.customer,
            workday=record.session_id, arrival=record.occurred, departure=record.occurred,
            outcome=outcome, lat=point["latitude"], lng=point["longitude"],
        )
    else:
        doc = _stop(ctx, record, record.customer, stop_id)
        doc.departure = record.occurred
        if outcome == "sale":
            doc.outcome = outcome
        doc.save(ignore_permissions=True)
    details = json.loads(record.details or "{}")
    details.update(stopId=stop_id, visitId=doc.name)
    methods = [line["method"] for line in payload.get("payments") or []]
    if record.kind == "sale" and payload.get("cash"):
        methods.insert(0, "Cash")
    if record.kind == "payment" and not methods:
        methods.append(payload["method"])
    details["visitMethods"] = methods
    record.details = frappe.as_json(details)


def visit(ctx, p, record, stop_id=None):
    from .policy import choices
    from .tour import route_permissions, verify_sequence

    require(
        p.keys()
        <= {
            "customerId",
            "arrival",
            "outcome",
            "remark",
            "latitude",
            "longitude",
            "accuracy",
            "photo",
            "competitor",
            "survey",
            "displays",
            "sequenceReason",
            "reasonCode",
            "followUp",
        },
        "Unsupported visit fields",
    )
    key = text(p.get("customerId"))
    outside = False
    try:
        shop = customer_id(ctx, key)
    except frappe.PermissionError:
        # active_session is locked by push, serialising grant consumption.
        if key not in route_permissions(ctx)["approvedVisits"] or not frappe.db.exists(
            "Customer", dict(name=key, disabled=0)
        ):
            raise
        shop, outside = key, True
    existing = None
    if stop_id:
        require(not outside and p.get("outcome") in ("sale", "collection"))
        existing = _stop(ctx, record, shop, stop_id)
    elif not outside:
        verify_sequence(ctx, record, p, shop)
    located = bool({"latitude", "longitude", "accuracy"}.intersection(p))
    lat, lng = gps(p) if located else (0, 0)
    start = timestamp(p.get("arrival"))
    require(start <= timestamp(record.occurred))
    outcome = text(p.get("outcome"))
    if outcome in ("non_usable", "stock_available"):
        require(outcome in choices("outcomes"), "Visit outcome is unavailable")
    else:
        require(
            outcome in ("sale", "no_sale", "no_stock", "closed", "collection", "return")
        )
    require(isinstance(p.get("remark", ""), str))
    remark = text(p.get("remark"), 500, True)
    if p.get("competitor") or p.get("reasonCode") in ("debt", "no_demand"):
        require(remark, "Explain this visit outcome")
    if "reasonCode" in p:
        require(
            outcome == "no_sale"
            and p["reasonCode"] in ("competitor_stock", "owner_away", "debt", "no_demand", "other")
        )
        outcome = p["reasonCode"]
    extra = _visit_observations(p)
    if "followUp" in p:
        follow = text(p["followUp"], 10)
        try:
            require(date.fromisoformat(follow).isoformat() == follow)
        except ValueError:
            require(False, "Check the follow-up date")
        extra["followUp"] = follow
    if existing:
        extra["stopId"] = stop_id
    elif outcome == "sale":
        extra["saleEvents"] = _visit_sales(ctx, record, shop)
    if "sequenceReason" in p:
        extra["sequenceReason"] = text(p["sequenceReason"], 500)
    if outside:
        extra["outOfRoute"] = True
    stop = frappe.db.get_value(
        "Field Route Stop",
        dict(customer=shop, route=ctx.route),
        ["lat", "lng"],
        as_dict=True,
    )
    dist = 0
    if located and stop and (stop.lat or stop.lng):
        dlat, dlon = math.radians(lat - stop.lat), math.radians(lng - stop.lng)
        h = (
            math.sin(dlat / 2) ** 2
            + math.cos(math.radians(lat))
            * math.cos(math.radians(stop.lat))
            * math.sin(dlon / 2) ** 2
        )
        dist = round(12742000 * math.asin(min(1, math.sqrt(h))))
    fields = dict(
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
        remark=remark,
    )
    if existing:
        doc = existing
        doc.departure = record.occurred
        doc.remark = remark
        if located:
            doc.update({k: fields[k] for k in ("lat", "lng", "distance", "exception")})
        doc.save(ignore_permissions=True)
    else:
        doc = insert("Customer Visit", **fields)
    if "photo" in p:
        photo(p["photo"], doc, "visit")
    record.customer = shop
    if located:
        extra.update(latitude=lat, longitude=lng, accuracy=p["accuracy"])
    record.details = frappe.as_json(extra)
    return doc.name
