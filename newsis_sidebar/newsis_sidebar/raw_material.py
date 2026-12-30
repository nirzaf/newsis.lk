"""Reserve raw material IDs and validate new numbered product codes."""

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


def validate_new_sku(sku: str):
    if not re.fullmatch(r"[NT](?!0000)[0-9]{4}", sku):
        frappe.throw(frappe._("Use N or T followed by four digits from 0001 to 9999."))
    # Reserve the padded code while the corresponding legacy Item still exists.
    codes = [sku]
    if sku[1] == "0":
        codes.append(sku[0] + sku[2:])
    if frappe.db.exists("Item", {"name": ["in", codes]}) or frappe.db.exists(
        "Item", {"item_code": ["in", codes]}
    ):
        frappe.throw(frappe._("This SKU or its three-digit equivalent is already in use."))


def validate_code(doc, method=None):
    if not doc.is_new():
        return
    numbered = bool(re.fullmatch(r"RM-[0-9]{4}", doc.item_code or "", re.IGNORECASE))
    if doc.item_group == "Raw Material":
        if not numbered or doc.name != doc.item_code:
            frappe.throw("Use automatic numbering for new Raw Material items.")
    elif numbered or doc.item_code == "RM-AUTO":
        frappe.throw("RM-0001 through RM-9999 are reserved for Raw Material items.")
    elif not doc.has_variants and any(
        re.fullmatch(r"[NTnt][0-9]+", (value or "").strip()) for value in (doc.item_code, doc.name)
    ):
        if doc.name != doc.item_code:
            frappe.throw(frappe._("The Item ID must match the product SKU."))
        validate_new_sku(doc.item_code)
