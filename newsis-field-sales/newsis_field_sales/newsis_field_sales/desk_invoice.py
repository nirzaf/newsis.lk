"""Explicit site operator action. No migration, automatic installs or core edits."""

import base64
from pathlib import Path

import frappe

ROOT = Path(__file__).parent
DEFAULTS = {"Sales Invoice": "Wide", "POS Invoice": "Narrow"}
PAPERS = {"Wide": "A4", "Narrow": "Receipt 80 mm"}


def template(size):
    logo = base64.b64encode((ROOT / "public/invoice-wordmark.png").read_bytes()).decode("ascii")
    body = (ROOT / "desk_invoice.html").read_text(encoding="utf-8")
    return ("{% set narrow = " + ("true" if size == "Narrow" else "false") + " %}\n"
            + body.replace("NEWSIS_WORDMARK", logo))


def configure(apply=False):
    """Install both choices only over the reviewed Classic defaults, in one transaction."""
    frappe.only_for("System Manager")
    pending = []
    defaults = []
    for dt, default in DEFAULTS.items():
        setting = frappe.get_doc("Property Setter", dt + "-main-default_print_format", for_update=True)
        expected = f"NEWSIS {dt} {default}"
        if (setting.doc_type != dt or setting.property != "default_print_format"
                or setting.value not in (dt + " Classic", expected)):
            frappe.throw("Review changed invoice print preferences first.")
        if setting.value != expected:
            setting.value = expected
            defaults.append(setting)

        for size, paper in PAPERS.items():
            name = f"NEWSIS {dt} {size}"
            markup = template(size)
            if frappe.db.exists("Print Format", name):
                existing = frappe.get_doc("Print Format", name)
                if (existing.doc_type != dt or existing.disabled or existing.html != markup
                        or existing.paper_size != paper or not existing.custom_format):
                    frappe.throw("Review existing NEWSIS invoice formats before replacing them.")
                continue
            margin = 3 if size == "Narrow" else 12
            pending.append(frappe.get_doc(dict(
                doctype="Print Format", name=name, doc_type=dt, module="Accounts",
                standard="No", custom_format=1, print_format_for="DocType",
                print_format_type="Jinja", pdf_generator="chrome", html=markup,
                paper_size=paper, margin_top=margin, margin_bottom=margin,
                margin_left=margin, margin_right=margin,
            )))
    if apply is True:
        for fmt in pending:
            fmt.insert()
        for setting in defaults:
            setting.save()
    return {"formats": len(pending), "defaults": len(defaults), "apply": apply is True}
