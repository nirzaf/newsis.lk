import frappe
from newsis_field_sales.confidential import scope

no_cache = 1


def get_context(context):
    scope()
    context.no_cache = 1
    context.csrf = frappe.sessions.get_csrf_token()
