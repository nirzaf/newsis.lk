"""Website retail policy and document boundaries. Installation is an operator step."""

import frappe
from frappe import _

GROUP = "Website Retail"
CHANNEL = "custom_newsis_channel"
CHANNELS = ("Website", "Field Sales", "Direct Wholesale", "Distribution")
DOCUMENTS = (
    "Customer",
    "Sales Order",
    "Delivery Note",
    "Sales Invoice",
    "Payment Entry",
)
POLICY = "NEWSIS Retail Policy"
ROLES = {
    "System Manager": "admin",
    "Accounts Manager": "accounts",
    "Website Order Manager": "manager",
    "Website Customer Support": "support",
    "Website Inventory Officer": "inventory",
}
DEFAULTS = dict(allow_cash=1, allow_cod=1, allow_card=1, return_days=7, refund_days=7)


def access_level(user=None):
    user = user or frappe.session.user
    if user == "Administrator":
        return "admin"
    if not user or user == "Guest":
        return None
    roles = set(frappe.get_roles(user))
    return next((level for role, level in ROLES.items() if role in roles), None)


def settings():
    return {
        **DEFAULTS,
        **(
            frappe.db.get_value(
                POLICY, {}, list(DEFAULTS), as_dict=True, order_by="creation desc"
            )
            or {}
        ),
    }


@frappe.whitelist(methods=["GET"])
def policy():
    if access_level() != "admin":
        frappe.throw(
            _("Only system managers can configure website retail."),
            frappe.PermissionError,
        )
    return dict(settings=settings(), revision=frappe.db.count(POLICY))


@frappe.whitelist(methods=["POST"])
def update_policy(values: str, reason: str, revision: int):
    if access_level() != "admin":
        frappe.throw(
            _("Only system managers can configure website retail."),
            frappe.PermissionError,
        )
    values = frappe.parse_json(values)
    if (
        not isinstance(values, dict)
        or values.keys() != DEFAULTS.keys()
        or any(
            type(value) is not int
            or not (1 <= value <= 365 if key.endswith("_days") else value in (0, 1))
            for key, value in values.items()
        )
        or not any(values[key] for key in ("allow_cash", "allow_cod", "allow_card"))
        or not reason.strip()
        or len(reason) > 300
    ):
        frappe.throw(
            _("Choose at least one payment method, valid periods and a reason.")
        )
    frappe.db.get_value("Customer Group", GROUP, "name", for_update=True)
    if revision != frappe.db.count(POLICY):
        frappe.throw(_("Settings changed. Reopen and review the latest revision."))
    if settings() != values:
        frappe.get_doc(doctype=POLICY, reason=reason.strip(), **values).insert(
            ignore_permissions=True
        )
    return policy()


def website(customer):
    if not customer:
        return False
    group, channel = frappe.db.get_value(
        "Customer", customer, ["customer_group", CHANNEL]
    ) or (None, None)
    return group == GROUP or channel == "Website"


def _origin(doc):
    # Derive the channel from the originating voucher when the source was a field sale.
    parents = set()
    if doc.get("return_against"):
        parents.add((doc.doctype, doc.return_against))
    for row in doc.get("items") or []:
        order = row.get("sales_order") or row.get("against_sales_order")
        if order:
            parents.add(("Sales Order", order))
        if row.get("delivery_note"):
            parents.add(("Delivery Note", row.delivery_note))
    for row in doc.get("references") or []:
        if row.reference_doctype in ("Sales Order", "Sales Invoice"):
            parents.add((row.reference_doctype, row.reference_name))
    channels = set()
    for dt in ("Sales Order", "Delivery Note", "Sales Invoice"):
        names = [name for kind, name in parents if kind == dt]
        if names:
            values = frappe.get_all(dt, filters={"name": ["in", names]}, pluck=CHANNEL)
            channels.update(value for value in values if value)
    return channels


def classify(doc, method=None):
    if not doc.meta.has_field(CHANNEL):
        return
    original = doc.get_doc_before_save()
    previous = original.get(CHANNEL) if original else None
    if doc.doctype == "Customer":
        retail = doc.customer_group == GROUP
        if (
            original
            and (original.customer_group == GROUP) != retail
            and not doc.flags.newsis_verified_retail
        ):
            frappe.throw(_("Channel changes require verified customer migration."))
        if retail and not doc.flags.newsis_verified_retail and not original:
            frappe.throw(_("Create website customers through the website sync."))
        group = doc.customer_group
    else:
        if doc.doctype == "Payment Entry" and doc.party_type != "Customer":
            doc.set(CHANNEL, None)
            return
        customer = doc.party if doc.doctype == "Payment Entry" else doc.customer
        if not customer:
            return
        group, source = frappe.db.get_value(
            "Customer", customer, ["customer_group", CHANNEL]
        ) or (None, None)
        retail = group == GROUP or source == "Website"
    if retail:
        if doc.flags.newsis_field_sale:
            frappe.throw(_("Website customers cannot be used in Field Sales."))
        channel = "Website"
    else:
        if doc.get(CHANNEL) == "Website" or previous == "Website":
            frappe.throw(_("Use the original website customer."))
        channel = previous or (
            "Field Sales"
            if doc.flags.newsis_field_sale
            else "Distribution"
            if group == "Distributors"
            else "Direct Wholesale"
        )
    if doc.doctype != "Customer":
        parents = _origin(doc)
        if (retail and parents - {"Website"}) or (not retail and "Website" in parents):
            frappe.throw(_("Website and wholesale transactions cannot be combined."))
        if (
            not previous
            and len(parents) == 1
            and not retail
            and not doc.flags.newsis_field_sale
        ):
            channel = next(iter(parents))
    if previous and previous != channel:
        frappe.throw(_("A saved transaction cannot change sales channel."))
    doc.set(CHANNEL, channel)
    if not retail:
        return
    if (
        doc.doctype in ("Sales Invoice", "Sales Order", "Delivery Note")
        and doc.get("selling_price_list") != "RETAIL"
    ):
        frappe.throw(_("Use the RETAIL price list for website orders."))
    if (
        doc.doctype == "Sales Invoice"
        and not doc.is_return
        and doc.due_date
        and frappe.utils.getdate(doc.due_date) > frappe.utils.getdate(doc.posting_date)
    ):
        frappe.throw(_("Website invoices are payable on receipt. Remove credit terms."))
    if doc.doctype == "Payment Entry":
        key = {
            "Cash": "allow_cash",
            "Cash on Delivery": "allow_cod",
            "Credit Card": "allow_card",
            "Card": "allow_card",
            "PayHere": "allow_card",
        }.get(doc.mode_of_payment)
        if not key or not settings()[key]:
            frappe.throw(
                _(
                    "Select an enabled website payment method. Cheques are for wholesale only."
                )
            )


def restricted(user):
    if access_level(user) in ("admin", "accounts"):
        return False
    roles = set(frappe.get_roles(user))
    return bool(
        roles.intersection(
            {
                "Sales User",
                "Sales Manager",
                "Field Salesperson",
                "Field Sales Manager",
                "Field Accounts Officer",
                "Field Warehouse Officer",
                "Website Order Manager",
                "Website Customer Support",
                "Website Inventory Officer",
            }
        )
    )


_LOOKUPS = frozenset(
    {
        "frappe.desk.search.search_link",
        "frappe.desk.search.search_widget",
        "erpnext.controllers.queries.party_query",
        "frappe.desk.reportview.get",
        "frappe.desk.reportview.get_list",
        "frappe.desk.reportview.get_count",
        "frappe.client.get_list",
        "frappe.client.get_count",
    }
)


def _desk_lookup():
    # v1 sets cmd, whereas v2 dispatches directly from the RPC path.
    request = getattr(frappe.local, "request", None)
    if request and request.path.startswith("/api/v2/method/"):
        return request.path.removeprefix("/api/v2/method/") in _LOOKUPS
    return (frappe.form_dict or {}).get("cmd") in _LOOKUPS


def conditions(user=None, doctype=None):
    # Hide retail identities in ordinary Desk lookups even for managers.
    # Keep internal accounting queries and direct document permissions intact.
    lookup = doctype in ("Customer", "Address", "Contact") and _desk_lookup()
    # Keep the standard Insights Selling dashboard business-only even for
    # staff who can also reconcile website orders in Accounts.
    args = frappe.form_dict or {}
    selling = (
        doctype == "Sales Order"
        and str(args.get("cmd") or "").startswith("insights.api.view.")
        and (
            args.get("dashboard") == "selling"
            or str(args.get("chart", "")).startswith("selling-")
        )
    )
    if not lookup and not selling and not restricted(user):
        return ""
    if not frappe.db.has_column("Customer", CHANNEL):
        return ""
    if doctype == "QTS Sync Record":
        return "1=0"
    return _outside_retail(doctype)


def _outside_retail(doctype):
    customer = frappe.qb.DocType("Customer")
    buyers = (
        frappe.qb.from_(customer)
        .select(customer.name)
        .where(
            (customer.customer_group == GROUP)
            | (customer.custom_newsis_channel == "Website")
        )
    )
    table = frappe.qb.DocType(doctype)
    if doctype == "Customer":
        return table.name.notin(buyers)
    if doctype in ("Address", "Contact"):
        link = frappe.qb.DocType("Dynamic Link")
        private = (
            frappe.qb.from_(link)
            .select(link.parent)
            .where(
                (link.parenttype == doctype)
                & (link.link_doctype == "Customer")
                & link.link_name.isin(buyers)
            )
        )
        return table.name.notin(private)
    if doctype == "Payment Entry":
        return (
            (table.party_type != "Customer")
            | table.party.notin(buyers)
            | table.party.isnull()
        )
    return table.customer.notin(buyers)


@frappe.whitelist(methods=["GET", "POST"])
def global_search(text: str, start: int = 0, limit: int = 20, doctype: str = ""):
    # The global index uses document access, not list query conditions. Filter
    # only the matches Frappe has already authorized, preserving their ranking.
    from frappe.utils.global_search import search

    rows = search(text, start=start, limit=limit, doctype=doctype)
    if not rows or not frappe.db.has_column("Customer", CHANNEL):
        return rows
    hidden = set()
    for dt in (*DOCUMENTS, "Contact", "Address"):
        names = {row.name for row in rows if row.doctype == dt}
        if not names:
            continue
        table = frappe.qb.DocType(dt)
        visible = (
            frappe.qb.from_(table)
            .select(table.name)
            .where(table.name.isin(names) & _outside_retail(dt))
            .run(pluck=True)
        )
        hidden.update((dt, name) for name in names.difference(visible))
    return [row for row in rows if (row.doctype, row.name) not in hidden]


def allowed(doc, user=None, **kwargs):
    if not restricted(user) or not frappe.db.has_column("Customer", CHANNEL):
        return True
    if doc.doctype == "QTS Sync Record":
        return False
    if doc.doctype == "Customer":
        return doc.customer_group != GROUP and doc.get(CHANNEL) != "Website"
    if doc.doctype in ("Address", "Contact"):
        return not any(
            website(link.link_name)
            for link in doc.links
            if link.link_doctype == "Customer"
        )
    if doc.doctype == "Payment Entry":
        return doc.party_type != "Customer" or not website(doc.party)
    return not website(doc.customer)


WHOLESALE_ROLES = (
    "System Manager",
    "Sales Manager",
    "Sales User",
    "Accounts Manager",
    "Accounts User",
)


def boot(bootinfo):
    pages = []
    if access_level() and frappe.db.exists("Page", "website-retail", cache=True):
        pages.append(("website-retail", "Website Retail", "shopping-cart"))
    if set(WHOLESALE_ROLES).intersection(frappe.get_roles()) and frappe.db.exists(
        "Page", "wholesale-desk", cache=True
    ):
        pages.append(("wholesale-desk", "Wholesale & Distribution", "store"))
    for name in ("Selling", "Accounts", "Stock"):
        sidebar = (bootinfo.get("module_sidebars") or {}).get(name)
        if not sidebar or not sidebar.get("items"):
            continue
        for route, label, icon in pages:
            if not any(row.get("link_to") == route for row in sidebar["items"]):
                sidebar["items"].insert(
                    1,
                    dict(
                        key="Link|Page|" + route + "||",
                        label=label,
                        type="Link",
                        link_type="Page",
                        link_to=route,
                        icon=icon,
                        indent=0,
                        child=0,
                    ),
                )
