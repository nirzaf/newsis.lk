"""Private SMS invoice layout. Only approved display fields enter the template."""

import base64
from decimal import Decimal
from pathlib import Path

import frappe
from frappe.utils import formatdate, strip_html
from frappe.utils.pdf import get_pdf
from jinja2 import Environment, StrictUndefined

from .access import cents


def money(value):
    return f"{Decimal(cents(value)) / 100:,.2f}"


def invoice_pdf(doc):
    company = frappe.get_cached_doc("Company", doc.company)
    total = doc.rounded_total or doc.grand_total
    address = " ".join(strip_html((doc.company_address_display or "").replace("<br>", ", ")).split())
    root = Path(__file__).parent
    logo = base64.b64encode((root / "public/invoice-wordmark.png").read_bytes()).decode()
    template = Environment(autoescape=True, undefined=StrictUndefined).from_string(
        (root / "invoice_layout.html").read_text(encoding="utf-8")
    )
    html = template.render(
        logo=logo, doc=doc, address=address, contact="  |  ".join(
            v for v in (company.phone_no, company.email) if v
        ),
        money=money, quantity=lambda qty: format(Decimal(str(qty)).normalize(), "f"),
        date=lambda d: formatdate(d, "dd MMM yyyy"),
        total=total, settled=Decimal(str(total)) - Decimal(str(doc.outstanding_amount)),
    )
    return get_pdf(html, options={
        "page-size": "A4", "margin-left": "15mm", "margin-right": "15mm",
    })
