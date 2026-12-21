"""Authenticated invoice handoff only. Never put a bearer value in an HTTP path or query."""

import hashlib
import re
import secrets
import frappe
from frappe.utils import add_days, now_datetime, get_datetime

from .access import configuration, insert, integer, require, text


def enabled():
    require(
        frappe.conf.get("field_sales_invoice_downloads") is True
        or frappe.conf.get("field_sales_invoice_downloads") == 1,
        "Invoice downloads are disabled",
    )


def can_print(invoice):
    settings = configuration()
    require(
        frappe.db.exists(
            "Mobile Sync Transaction",
            dict(kind="sale", reference=invoice, state="Synced"),
        )
    )
    doc = frappe.get_doc("Sales Invoice", invoice)
    require(
        doc.company == settings.company and doc.docstatus == 1 and not doc.is_return
    )
    doc.check_permission("read")
    doc.check_permission("print")
    return doc


def issue(invoice, days):
    enabled()
    doc = can_print(text(invoice))
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    expires = add_days(now_datetime(), integer(days, 1, 90))
    row = insert(
        "Digital Invoice Link",
        token_digest=digest,
        invoice=doc.name,
        expires_at=expires,
        revoked=0,
    )
    return dict(linkId=row.name, token=token, expiresAt=expires)


def revoke(key):
    require(re.fullmatch("[0-9a-f]{64}", key))
    row = frappe.get_doc("Digital Invoice Link", key, for_update=True)
    if not row.revoked:
        row.revoked = 1
        row.save(ignore_permissions=True)
    return {"revoked": True}


def redeem(token):
    enabled()
    require(isinstance(token, str) and len(token) == 43)
    digest = hashlib.sha256(token.encode()).hexdigest()
    row = frappe.db.get_value(
        "Digital Invoice Link",
        digest,
        ["invoice", "expires_at", "revoked"],
        as_dict=True,
    )
    if not row or row.revoked or get_datetime(row.expires_at) <= now_datetime():
        raise frappe.PermissionError
    return can_print(row.invoice)


def download(token):
    doc = redeem(token)
    pdf = frappe.get_print("Sales Invoice", doc.name, doc=doc, as_pdf=True)
    frappe.local.response.update(
        dict(filename="invoice.pdf", filecontent=pdf, type="pdf")
    )
