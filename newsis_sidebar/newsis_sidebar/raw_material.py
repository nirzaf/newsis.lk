"""Reserve sequential RM IDs for new raw materials, leaving existing items alone."""

import re

import frappe
from frappe.model.naming import getseries


def assign_code(doc, method=None):
    if doc.item_group != "Raw Material":
        return
    number = getseries("RM-", 4)
    if not re.fullmatch(r"[0-9]{4}", number):
        frappe.throw("Raw material numbering has reached RM-9999. Contact the administrator.")
    previous = doc.item_code
    doc.item_code = f"RM-{number}"
    if not doc.item_name or doc.item_name in (previous, "RM-AUTO"):
        doc.item_name = f"Raw Material {number}"
    if doc.description == "RM-AUTO":
        doc.description = doc.item_name


def validate_code(doc, method=None):
    if not doc.is_new():
        return
    numbered = bool(re.fullmatch(r"RM-[0-9]{4}", doc.item_code or "", re.IGNORECASE))
    if doc.item_group == "Raw Material":
        if not numbered or doc.name != doc.item_code:
            frappe.throw("Use automatic numbering for new Raw Material items.")
    elif numbered or doc.item_code == "RM-AUTO":
        frappe.throw("RM-0001 through RM-9999 are reserved for Raw Material items.")
