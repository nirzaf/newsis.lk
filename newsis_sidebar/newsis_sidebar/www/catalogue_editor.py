import frappe
from frappe.sessions import get_csrf_token

no_cache = 1


def get_context(context):
    context.no_cache = 1
    if frappe.session.user == "Guest":
        frappe.redirect("/login?redirect-to=/catalogue_editor")
    context.editor_token = get_csrf_token()
