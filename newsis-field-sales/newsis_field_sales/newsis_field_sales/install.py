import frappe

REP = "Field Salesperson"
MANAGER = "Field Sales Manager"
ACCOUNTS = "Field Accounts Officer"
STOCK = "Field Warehouse Officer"


def configure_roles():
    """Create roles without granting access to any user or standard DocType."""
    for name in (REP, MANAGER, ACCOUNTS, STOCK):
        if not frappe.db.exists("Role", name):
            frappe.get_doc(doctype="Role", role_name=name, desk_access=0).insert()


def confidential_profile():
    """Explicit operator step. Never alters an existing role/profile or user."""
    from .confidential import ROLE, PROFILE, POSTING_ROLE
    if not frappe.db.exists("Role", ROLE):
        frappe.get_doc(doctype="Role", role_name=ROLE, desk_access=0).insert()
    if not frappe.db.exists("Role", POSTING_ROLE):
        frappe.get_doc(doctype="Role", role_name=POSTING_ROLE, desk_access=0).insert()
    if not frappe.db.exists("Role Profile", PROFILE):
        frappe.get_doc(doctype="Role Profile", role_profile=PROFILE, roles=[dict(role=ROLE)]).insert()

    # Never overwrite an existing profile; force an operator to review drift.
    if sorted(row.role for row in frappe.get_doc("Role Profile", PROFILE).roles) != [ROLE]:
        raise frappe.ValidationError("Confidential profile differs from the reviewed role.")
