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
