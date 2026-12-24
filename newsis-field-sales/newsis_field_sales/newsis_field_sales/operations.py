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
    from .tour import record_attendance

    gps(p)
    record_attendance(ctx, p, record)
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
    from .tour import record_attendance

    gps(p)
    day = active_session(ctx, record)
    record_attendance(ctx, p, record, started_at=day.started_at)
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
    pattern = "^" + sep + "(0|[+]?94|0094)?" + sep + "(" + "|".join(suffixes) + ")" + sep + "$"
    stop = frappe.qb.DocType("Field Route Stop")
    if (
        frappe.qb.from_(stop)
        .select(stop.name)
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
        duplicate |= (Lower(shop.email_id) == email.lower()) | (Lower(contact.email_id) == email.lower())
    return bool(
        frappe.qb.from_(shop)
        .left_join(contact)
        .on(shop.customer_primary_contact == contact.name)
        .select(shop.name)
        .where(duplicate)
        .limit(1)
        .run()
    )


def customer(ctx, p, record):
    from .access import consistent
    from .policy import choices, config

    require(
        p.keys() <= {
            "id", "name", "phone", "contactName", "mobile", "email", "address",
            "address2", "town", "category", "channel", "latitude", "longitude",
            "accuracy", "photo", "creditLimit", "outstanding",
        },
        "Unsupported outlet fields. NIC and BR collection is disabled",
    )
    lat, lng = gps(
        dict(latitude=p.get("latitude"), longitude=p.get("longitude"), accuracy=0)
    )
    name = " ".join(text(p.get("name")).split())
    phone = _phone(p.get("phone"))
    mobile = _phone(p["mobile"], mobile=True) if "mobile" in p else ""
    contact_name = text(p["contactName"]) if "contactName" in p else name
    email = text(p["email"]) if "email" in p else ""
    if email:
        require(
            "," not in email and frappe.utils.validate_email_address(email) == email,
            "Check the outlet email",
        )
    line1 = text(p.get("address"))
    line2 = text(p["address2"]) if "address2" in p else ""
    masters = {}
    for field, source in (("town", "towns"), ("category", "categories"), ("channel", "channels")):
        allowed = choices(source)
        if allowed or field in p:
            consistent(p.get(field) in allowed, "Choose an outlet value from the current master list")
            masters[field] = p[field]
    town = masters.get("town")
    # Serialize registrations across sellers in this single-company deployment.
    frappe.get_doc("Company", ctx.settings.company, for_update=True)
    consistent(not _duplicate_outlet(name, phone, mobile, email), "Check for an existing customer")
    customer = insert(
        "Customer",
        customer_name=name,
        customer_type="Company",
        customer_group=ctx.settings.customer_group,
        territory=ctx.settings.territory,
    )
    numbers = [dict(phone=phone, is_primary_phone=1, is_primary_mobile_no=int(phone == mobile))]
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
    if config().get("outletApproval") is True:
        customer.reload()
        customer.disabled = 1
        customer.save(ignore_permissions=True)
        masters["awaitingApproval"] = True
    record.customer = customer.name
    record.details = frappe.as_json(dict(latitude=lat, longitude=lng, **masters))
    return customer.name


def _visit_observations(p):
    from .policy import choices, config

    extra = {}
    if "competitor" in p:
        item = p["competitor"]
        require(
            config().get("competitor") is True and isinstance(item, dict)
            and item.keys() == {"product", "price", "stock"},
            "Check competitor observation settings and fields",
        )
        extra["competitor"] = dict(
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
        require(len(set(checked)) == len(checked) and set(checked) <= allowed, "Check the merchandising list")
        extra["displays"] = checked
    return extra


def visit(ctx, p, record):
    from .policy import choices

    require(
        p.keys() <= {
            "customerId", "arrival", "outcome", "remark", "latitude", "longitude",
            "accuracy", "photo", "competitor", "survey", "displays",
        },
        "Unsupported visit fields",
    )
    shop = customer_id(ctx, p.get("customerId"))
    lat, lng = gps(p)
    start = timestamp(p.get("arrival"))
    require(start <= timestamp(record.occurred))
    outcome = text(p.get("outcome"))
    if outcome in ("non_usable", "stock_available"):
        require(outcome in choices("outcomes"), "Visit outcome is unavailable")
        require(isinstance(p.get("remark"), str) and p["remark"].strip(), "Explain this visit outcome")
    else:
        require(outcome in ("sale", "no_sale", "no_stock", "closed", "collection", "return"))
    require(isinstance(p.get("remark", ""), str))
    remark = text(p.get("remark"), 500, True)
    extra = _visit_observations(p)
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
        remark=remark,
    )
    photo(p.get("photo"), doc, "visit")
    record.customer = shop
    record.details = frappe.as_json(dict(latitude=lat, longitude=lng, accuracy=p["accuracy"], **extra))
    return doc.name
