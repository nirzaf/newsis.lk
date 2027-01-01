"""Private SMS invoice layout. Only approved display fields enter the template."""

import base64
from decimal import Decimal
from io import BytesIO
from pathlib import Path

import frappe
from frappe.utils import formatdate, strip_html
from frappe.utils.pdf import get_pdf
from jinja2 import Environment, StrictUndefined
from PIL import Image

from .access import cents


def money(value):
    return f"{Decimal(cents(value)) / 100:,.2f}"


def address_text(value):
    return " ".join(strip_html((value or "").replace("<br>", ", ").replace("<br/>", ", ")).split())


def invoice_line(item):
    # ERP stores a post-discount unit rate. Never add free stock to sales value.
    free = bool(item.is_free_item)
    discount = Decimal(str(item.discount_amount or 0)) if not free else Decimal(0)
    unit = Decimal(str(item.rate)) + discount
    return dict(
        item=item, unit=unit, gross=unit * Decimal(str(item.qty)),
        discount=discount * Decimal(str(item.qty)),
        qty=0 if free else item.qty, free=item.qty if free else 0,
    )


def invoice_pdf(doc):
    company = frappe.get_cached_doc("Company", doc.company)
    total = doc.rounded_total or doc.grand_total
    lines = [invoice_line(item) for item in doc.items]
    root = Path(__file__).parent
    # Use the wordmark's alpha mask for monochrome output, including older PDF engines.
    with Image.open(root / "public/invoice-wordmark.png") as image:
        ink = Image.new("RGBA", image.size, "black")
        ink.putalpha(image.getchannel("A"))
        buffer = BytesIO()
        ink.save(buffer, format="PNG")
        logo = base64.b64encode(buffer.getvalue()).decode("ascii")
    template = Environment(autoescape=True, undefined=StrictUndefined).from_string(
        (root / "invoice_layout.html").read_text(encoding="utf-8")
    )
    html = template.render(
        logo=logo, doc=doc, lines=lines,
        address=address_text(doc.company_address_display),
        customer_address=address_text(doc.address_display),
        salesperson=", ".join(row.sales_person for row in doc.sales_team if row.sales_person),
        gross=sum(row["gross"] for row in lines),
        discount=sum(row["discount"] for row in lines),
        contact="  |  ".join(
            v for v in (company.phone_no, company.email) if v
        ),
        money=money, quantity=lambda qty: format(Decimal(str(qty)).normalize(), "f"),
        date=lambda d: formatdate(d, "dd MMM yyyy"),
        total=total, settled=Decimal(str(total)) - Decimal(str(doc.outstanding_amount)),
    )
    return get_pdf(html, options={
        "page-size": "A4", "margin-left": "15mm", "margin-right": "15mm",
    })
