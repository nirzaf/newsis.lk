"""Restrict the standard records read by ERPNext's Payment Entry validator."""

import frappe
from .customer_scope import route_stops
from .install import REP, ACCOUNTS


def scope(user):
    user = user or frappe.session.user
    roles = frappe.get_roles(user)
    if "System Manager" in roles or (REP not in roles and ACCOUNTS not in roles):
        return None
    if not frappe.db.get_single_value("Field Sales Settings", "enabled"):
        return []
    routes = None
    if ACCOUNTS not in roles:
        route = frappe.db.get_value(
            "Route Assignment", dict(agent=user, enabled=1), "route"
        )
        if (
            not route
            or not frappe.db.get_value("Field Sales Route", route, "enabled")
            or not frappe.db.exists(
                "Registered Mobile Device", dict(agent=user, state="Active")
            )
        ):
            return []
        active = frappe.db.get_value("Field Sales Session", {"active_agent": user}, "route")
        if active and active != route:
            from .access import assigned_routes

            if active not in assigned_routes(frappe.get_doc("Route Assignment", user)):
                return []
            if not frappe.db.get_value("Field Sales Route", active, "enabled"):
                return []
        routes = [active or route]
    return [stop.customer for stop in route_stops(routes)]


def allowed(doc, user=None, permission_type=None, **kwargs):
    names = scope(user)
    if names is None:
        # Let native ERP role and document permissions decide for non-field users.
        return True
    if doc.doctype == "Customer":
        return doc.name in names
    return doc.customer in names and doc.company == frappe.db.get_single_value(
        "Field Sales Settings", "company"
    )


def conditions(user, column, company=False):
    names = scope(user)
    if names is None:
        return ""
    if not names:
        return "1=0"
    condition = column + " IN (" + ",".join(frappe.db.escape(n) for n in names) + ")"
    if company:
        condition += " AND `tabSales Invoice`.`company` = " + frappe.db.escape(
            frappe.db.get_single_value("Field Sales Settings", "company")
        )
    return condition


def customers(user=None, **kwargs):
    return conditions(user, "`tabCustomer`.`name`")


def invoices(user=None, **kwargs):
    return conditions(user, "`tabSales Invoice`.`customer`", True)
