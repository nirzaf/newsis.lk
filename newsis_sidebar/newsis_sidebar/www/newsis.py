"""Menu selection is presentation only. Frappe enforces document permissions."""
import frappe
from frappe.sessions import get_csrf_token
from frappe.utils import get_url_to_form, get_url_to_list, pretty_date
from urllib.parse import urlencode

from newsis_sidebar.access import is_portal

no_cache = 1

# Priority determines landing tab. Users can switch between all assigned areas.
AREAS = (
    ("management", "Management", "System Manager|Analytics", "Sales Order|Sales Invoice|Purchase Order|Item|User|Role|Warehouse"),
    ("sales", "Sales", "Sales Manager|Sales User|Sales Master Manager", "Sales Order|Quotation|Customer|Delivery Note|Sales Invoice|Item|Item Price"),
    ("crm", "Customer relations", "Marketing Manager|Sales Manager|Sales User", "Lead|Opportunity|Contact|Campaign|Customer"),
    ("inventory", "Inventory", "Stock Manager|Stock User", "Stock Entry|Material Request|Warehouse|Item|Stock Reconciliation|Delivery Note|Purchase Receipt"),
    ("catalog", "Catalogue", "QTS Catalog Reader|Item Manager", "Item|Item Price|Item Group|Price List|Warehouse"),
    ("accounts", "Accounts", "Accounts Manager|Accounts User|Auditor", "Sales Invoice|Purchase Invoice|Payment Entry|Journal Entry|Account|Cost Center"),
    ("buying", "Purchasing", "Purchase Manager|Purchase User|Purchase Master Manager", "Purchase Order|Purchase Receipt|Supplier|Material Request|Supplier Quotation|Request for Quotation"),
    ("factory", "Manufacturing", "Manufacturing Manager|Manufacturing User", "Work Order|Production Plan|Job Card|BOM|Workstation|Stock Entry"),
    ("quality", "Quality", "Quality Manager", "Quality Inspection|Quality Review|Quality Goal|Quality Procedure"),
    ("delivery", "Delivery", "Delivery Manager|Delivery User|Fulfillment User|Fleet Manager", "Delivery Note|Delivery Trip|Shipment|Driver|Vehicle"),
    ("hr", "People", "HR Manager|HR User", "Employee|Department|Designation|Branch|Employment Type|Employee Onboarding"),
    ("leave", "Leave", "HR Manager|HR User|Leave Approver", "Leave Application|Leave Allocation|Leave Policy Assignment|Leave Type|Leave Policy|Leave Period|Holiday List|Holiday List Assignment"),
    ("attendance", "Attendance", "HR Manager|HR User|Shift Request Approver", "Attendance|Attendance Request|Employee Checkin|Shift Assignment|Shift Request|Shift Type"),
    ("payroll", "Payroll", "HR Manager|HR User|Payroll Manager|Payroll User", "Payroll Entry|Salary Slip|Salary Structure Assignment|Salary Structure|Salary Component|Payroll Period|Additional Salary"),
    ("projects", "Projects", "Projects Manager|Projects User", "Project|Task|Timesheet|Activity Type"),
    ("support", "Support", "Support Team|Maintenance Manager|Maintenance User", "Issue|Maintenance Visit|Maintenance Schedule|Warranty Claim"),
    ("web", "Website", "Website Manager|Newsletter Manager", "Web Page|Blog Post|Newsletter|Email Group"),
    ("work", "My work", "Desk User|Employee|System Manager", "ToDo|Event|Note|Workflow Action"),
)


def build_areas(roles, desk, portal_items, readable, employee=False):
    areas = []
    if desk:
        for key, title, required, documents in AREAS:
            if roles.isdisjoint(required.split("|")):
                continue
            links = [dict(title=dt, url=get_url_to_list(dt), dt=dt)
                     for dt in documents.split("|") if readable(dt)]
            if links:
                areas.append(dict(key=key, title=title, links=links))
    if employee:
        personal = dict(key="employee", title="My HR", links=[
            dict(title="My leave", url="/hrms/dashboard/leaves"),
            dict(title="My attendance", url="/hrms/dashboard/attendance"),
            dict(title="My payslips", url="/hrms/dashboard/salary-slips"),
            dict(title="Employee self-service", url="/hrms"),
        ])
        pos = next((i for i, a in enumerate(areas) if a["key"] == "work"), len(areas))
        areas.insert(pos, personal)
    for role in ("Customer", "Supplier"):
        if role not in roles:
            continue
        links = [dict(title=item.title, url=item.route) for item in portal_items
                 if item.enabled and item.role == role and item.route
                 and item.route.startswith("/") and not item.route.startswith("//")]
        if links:
            areas.append(dict(key=role.lower(), title=role, links=links))
    if not areas:
        areas.append(dict(key="account", title="My account", links=[dict(title="Profile", url="/me")]))
    return areas


def get_context(context):
    context.no_cache = 1
    if not is_portal():
        frappe.throw("Use the Newsis portal.", frappe.PermissionError)
    if frappe.session.user == "Guest":
        frappe.redirect("/login?redirect-to=/newsis")
    roles = set(frappe.get_roles())
    desk = frappe.session.data.user_type == "System User"
    settings = frappe.get_cached_doc("Portal Settings")
    menu = ([] if settings.hide_standard_menu else list(settings.menu or [])) + list(settings.custom_menu or [])

    def readable(dt):
        return frappe.db.exists("DocType", dt, cache=True) and frappe.has_permission(dt, "read")

    employee = (roles.intersection({"Employee", "Employee Self Service"}) and "hrms" in frappe.get_installed_apps()
                and frappe.db.exists("Employee", {"user_id": frappe.session.user, "status": "Active"}))
    areas = build_areas(roles, desk, menu, readable, employee)
    if desk:
        from newsis_sidebar.retail import access_level, WHOLESALE_ROLES
        if roles.intersection(WHOLESALE_ROLES) and frappe.db.exists("Page", "wholesale-desk"):
            areas.insert(1, dict(key="wholesale", title="Wholesale & Distribution", links=[
                dict(title="Open Wholesale & Distribution", url="/desk/wholesale-desk")
            ]))
        if access_level() and frappe.db.exists("Page", "website-retail"):
            areas.insert(1, dict(key="retail", title="Website Retail", links=[
                dict(title="Open Website Retail", url="/desk/website-retail")
            ]))
    active = next((a for a in areas if a["key"] == frappe.form_dict.get("area")), areas[0])
    stats, recent = [], []
    for link in active["links"][:3]:
        dt = link.get("dt")
        if not dt:
            continue
        try:
            filters = {"allocated_to": frappe.session.user, "status": "Open"} if dt == "ToDo" else {}
            count = frappe.get_list(dt, fields=[{"COUNT": "name", "as": "total"}],
                                    filters=filters, order_by=None)[0].total
            url = link["url"] + ("?" + urlencode(filters) if filters else "")
            stats.append(dict(title="My open tasks" if dt == "ToDo" else dt, count=count, url=url))
            if count and not recent:
                rows = frappe.get_list(dt, fields=["name","modified"], filters=filters,
                                       order_by="modified desc", limit_page_length=5)
                recent = [dict(name=row.name, dt=dt, when=pretty_date(row.modified),
                               url=get_url_to_form(dt, row.name)) for row in rows]
        except frappe.PermissionError:
            continue
    context.update(dict(areas=areas, active=active, stats=stats, recent=recent, desk=desk,
                        first_name=frappe.get_cached_value("User", frappe.session.user, "first_name"),
                        csrf_token=get_csrf_token()))
