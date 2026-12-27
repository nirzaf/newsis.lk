"""Manager-only configuration for the single field sales company."""

import json
from collections import Counter
import frappe
from .access import assigned_routes

from .access import authorized, configuration, insert, integer, require, text
from .customer_scope import WEBSITE_GROUP, field_only, route_stops
from .install import MANAGER, REP

FIELDS = ("cash_account", "bank_account", "damaged", "territory", "customer_group")


def _settings(lock=False):
    authorized(MANAGER)
    if lock:
        frappe.get_doc("Company", configuration().company, for_update=True)
    return configuration()


def _choices(s):
    def names(dt, **filters):
        return frappe.get_all(dt, filters=filters, pluck="name", order_by="name asc")

    common = dict(company=s.company, disabled=0, is_group=0)
    excluded = {s.finished, s.vehicle_one, s.vehicle_two, "FINISHED GOODS STORES - NCH"}
    return dict(
        cash_account=names(
            "Account", account_type="Cash", account_currency="LKR", **common
        ),
        bank_account=names(
            "Account", account_type="Bank", account_currency="LKR", **common
        ),
        damaged=[w for w in names("Warehouse", **common) if w not in excluded],
        customer_group=names("Customer Group", is_group=0, name=["!=", WEBSITE_GROUP]),
        territory=names("Territory", is_group=0),
    )


def _sellers(s):
    employees = {
        d.name: d.user_id
        for d in frappe.get_all(
            "Employee",
            filters=dict(status="Active", company=s.company),
            fields=["name", "user_id"],
        )
        if d.user_id and d.user_id not in ("Administrator", "Guest")
    }
    users = set(frappe.get_all("User", filters=dict(enabled=1), pluck="name", order_by="name asc"))
    users.intersection_update(
        frappe.get_all(
            "Has Role", filters={"parenttype": "User", "role": REP}, pluck="parent"
        )
    )
    return {
        d.name: dict(employee=d.employee, user=employees[d.employee])
        for d in frappe.get_all(
            "Sales Person",
            filters=dict(enabled=1, is_group=0),
            fields=["name", "employee"],
            order_by="name asc",
        )
        if employees.get(d.employee) in users
    }


def portfolios():
    return {
        d.agent: dict(routes=assigned_routes(d), revision=str(d.modified),
                      vehicle=frappe.db.get_value("Vehicle Assignment", d.agent, "warehouse"))
        for d in frappe.get_all(
            "Route Assignment", filters={"enabled": 1},
            fields=["agent", "route", "additional_routes", "modified"],
        )
    }


def _customers(filters):
    # Retain ERPNext's own Customer read and user permissions as well.
    customer = frappe.qb.DocType("Customer")
    return (
        frappe.qb.get_query(
            "Customer",
            filters=filters,
            fields=["name", "customer_name"],
            order_by="customer_name asc",
            ignore_permissions=False,
        )
        .where(field_only(customer.name))
        .run(as_dict=True)
    )


def options():
    s = _settings()
    return dict(
        company=s.company,
        priceList=s.price_list,
        revision=str(s.modified),
        choices=_choices(s),
        values={key: s.get(key) for key in FIELDS},
        discount=s.max_discount_bps or 0,
        free=bool(s.free_issue_allowed),
        sellers=_sellers(s),
        assignments=portfolios(),
        routeCounts=dict(Counter(s.route for s in route_stops())),
        vehicles=[w for w in (s.vehicle_one, s.vehicle_two) if w],
        routes=frappe.get_all(
            "Field Sales Route", filters=dict(enabled=1), pluck="name"
        ),
        customers=_customers(dict(disabled=0))
        if frappe.has_permission("Customer", "read")
        else [],
        posting=bool(
            frappe.conf.field_sales_pilot or frappe.conf.field_sales_posting == 1
        ),
    )


def save(values, revision, discount, free):
    s = _settings(lock=True)
    require(str(s.modified) == revision, "Settings changed. Refresh before saving.")
    require(isinstance(values, dict) and set(values) == set(FIELDS))
    choices = _choices(s)
    # Incomplete setup may be saved while posting is off. Never clear an existing mapping.
    for key in FIELDS:
        if values[key] in ("", None):
            require(not s.get(key) and not frappe.conf.field_sales_posting)
            values[key] = None
        else:
            require(values[key] in choices[key])
    require(
        not frappe.db.exists("Field Sales Session", {"active_agent": ["is", "set"]}),
        "Close all shifts before changing settings",
    )
    s.update({key: values[key] for key in FIELDS})
    s.max_discount_bps = integer(discount, 0, 10000)
    s.free_issue_allowed = integer(free, 0, 1)
    s.save(ignore_permissions=True)
    s.add_comment("Comment", f"Field settings saved by {frappe.session.user}")
    return {"saved": True}


def assign(seller, vehicle, route, customers, create, additional=None, revision=""):
    from .access import check_vehicle

    s = _settings(lock=True)
    check_vehicle(s, text(vehicle))
    route = text(route)
    link = _sellers(s).get(text(seller))
    require(
        link and link["user"] != frappe.session.user,
        "Choose another active salesperson",
    )
    user = link["user"]
    require(
        not set(frappe.get_roles(user)).intersection(
            {
                "System Manager",
                "Sales Manager",
                MANAGER,
                "Field Accounts Officer",
                "Field Warehouse Officer",
            }
        )
    )
    integer(create, 0, 1)
    require(isinstance(customers, list) and all(isinstance(x, str) for x in customers))
    extra = [] if additional is None else additional
    require(isinstance(extra, list) and len(extra) <= 200)
    chosen = [route, *(text(r) for r in extra)]
    require(len(set(chosen)) == len(chosen), "Choose each route only once.")
    assigned = portfolios()
    taken = {r for agent, data in assigned.items() if agent != user for r in data["routes"]}
    require(not taken.intersection(chosen), "One of these routes already has a salesperson.")
    if user in assigned:
        current = frappe.get_doc("Route Assignment", user, for_update=True)
        van = frappe.get_doc("Vehicle Assignment", user, for_update=True)
        require(not create and current.enabled and current.sales_person == seller
                and current.employee == link["employee"] and van.enabled and van.warehouse == vehicle,
                "Use the current salesperson and vehicle.")
        require(revision == str(current.modified), "Assignments changed. Refresh before editing.")
        require(not frappe.db.exists("Field Sales Session", {"active_agent": user}),
                "Check out before changing this salesperson's routes.")
    else:
        require(
            not revision and not frappe.db.exists("Route Assignment", user)
            and not frappe.db.exists("Vehicle Assignment", user)
            and not frappe.db.exists("Vehicle Assignment", dict(warehouse=vehicle, enabled=1)),
            "Review existing assignments before replacing them",
        )
    if create:
        require(customers and not frappe.db.exists("Field Sales Route", route))
        shops = _customers(dict(disabled=0, name=["in", customers]))
        require(len(shops) == len(customers))
    else:
        require(not customers)
    existing = chosen[1:] if create else chosen
    stops = route_stops(existing) if existing else []
    if existing:
        enabled = frappe.get_all(
            "Field Sales Route", filters={"name": ["in", existing], "enabled": 1}, pluck="name"
        )
        require(set(existing) == set(enabled) == {s.route for s in stops},
                "Each route must be enabled and contain customers.")
    # Never let new assignments bypass the shared-customer review. Existing
    # portfolios may already contain approved shared stops and must remain usable.
    added = set(chosen) - set(assigned.get(user, {}).get("routes", []))
    if taken and added:
        candidates = set(customers)
        candidates.update(s.customer for s in stops if s.route in added)
        if candidates:
            require(not frappe.db.exists("Field Route Stop", {
                "route": ["in", sorted(taken)], "customer": ["in", sorted(candidates)],
            }), "Assign unshared outlets first. The salesperson must request approval to share an outlet.")
    if create:
        route = insert("Field Sales Route", route_name=route, enabled=1).name
        for shop in shops:
            insert(
                "Field Route Stop",
                route=route,
                customer=shop.name,
                shop_name=shop.customer_name,
            )
    encoded = json.dumps(chosen[1:], ensure_ascii=False)
    if user in assigned:
        if assigned_routes(current) != chosen:
            current.route = route
            current.additional_routes = encoded
            current.save(ignore_permissions=True)
        return {"assigned": user}
    insert(
        "Route Assignment",
        agent=user,
        employee=link["employee"],
        sales_person=seller,
        route=route,
        enabled=1,
        target=0,
        additional_routes=encoded,
    )
    insert("Vehicle Assignment", agent=user, warehouse=vehicle, enabled=1)
    return {"assigned": user}
