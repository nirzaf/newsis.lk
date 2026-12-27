"""Field Sales customer boundary, including sites without the optional commerce app."""

import frappe
from frappe import _
from pypika.functions import Concat

WEBSITE_GROUP = "Website Retail"
SYNC = "QTS Sync Record"


def website_customers():
    """Build a subquery so linked records are filtered before pagination or aggregation."""
    customer = frappe.qb.DocType("Customer")
    website = customer.customer_group == WEBSITE_GROUP
    if frappe.db.has_column("Customer", "custom_newsis_channel"):
        website |= customer.custom_newsis_channel == "Website"
    if frappe.db.exists("DocType", SYNC):
        # Legacy website profiles have a canonical link and a separate email alias.
        link = frappe.qb.DocType(SYNC)
        linked = (
            frappe.qb.from_(link)
            .select(link.target)
            .where(
                (link.kind == "Customer")
                & (link.name == link.sync_key)
                & (link.name == Concat("customer-", link.source_id))
                & (link.state == "Linked")
                & (link.target_type == "Customer")
                & (link.source_id != "")
                & (link.target != "")
            )
        )
        website |= customer.name.isin(linked)
    return frappe.qb.from_(customer).select(customer.name).where(website)


def field_only(column):
    # Check-ins, stock movements and other customerless events remain visible.
    return column.isnull() | column.notin(website_customers())


def require_field_customer(name: str):
    customer = frappe.qb.DocType("Customer")
    if website_customers().where(customer.name == name).limit(1).run():
        raise frappe.PermissionError(_("Customer is not assigned to your route"))


def route_stops(routes=None):
    """Internal stop list for authorised route, dashboard and report queries."""
    stop = frappe.qb.DocType("Field Route Stop")
    query = (
        frappe.qb.from_(stop)
        .select(stop.route, stop.customer)
        .where(field_only(stop.customer))
    )
    if routes is not None:
        query = query.where(stop.route.isin(routes))
    return query.run(as_dict=True)
