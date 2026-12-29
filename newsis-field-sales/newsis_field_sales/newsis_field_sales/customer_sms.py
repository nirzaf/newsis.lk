"""Transactional Text.lk outbox. The private order worker supplies retail numbers at send time."""

import base64
import hashlib
import hmac
import io
import json
import re
import secrets
from datetime import timedelta
from decimal import Decimal

import frappe
import requests
from frappe.desk.query_report import run
from frappe.utils import get_datetime, now_datetime, today
from frappe.utils.password import decrypt, encrypt
from pypdf import PdfWriter

from .access import cents, require
from .customer_scope import require_field_customer

TABLE = "NEWSIS Customer SMS"
WEB_PARTY = "NEWSIS Website Retail"
ENDPOINT = "https://app.text.lk/api/v3/sms/send"
ROLES = ("Accounts User", "Accounts Manager", "System Manager")


def enabled():
    config = frappe.conf.get("newsis_sms") or {}
    return config.get("enabled") is True and bool(
        config.get("token") and config.get("company")
    )


def configured_for(company):
    return enabled() and company == frappe.conf.newsis_sms["company"]


def mobile(value):
    if not isinstance(value, str):
        return ""
    number = re.sub(r"[ ()-]", "", value or "")
    match = re.fullmatch(r"(?:0|\+?94)(7[0-9]{8})", number)
    return "94" + match[1] if match else ""


def web_recipient(reference, phone):
    """Bind one order to its original phone without keeping a buyer directory."""
    number = mobile(phone)
    if not number:
        return ""
    # Bind to this site and order. Never reuse a party-level contact for web orders.
    key = frappe.conf.encryption_key or frappe.conf.newsis_sms["token"]
    data = json.dumps(["website-order-sms", reference, number]).encode()
    return "web:" + hmac.new(key.encode(), data, hashlib.sha256).hexdigest()


def contact(customer):
    saved = frappe.db.get_value("Customer", customer, "mobile_no")
    if saved:
        return mobile(saved)
    phones = {
        mobile(p)
        for p in frappe.get_all(
            "Field Route Stop", filters={"customer": customer}, pluck="phone"
        )
        if p
    }
    return phones.pop() if len(phones) == 1 else ""


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def amount_text(amount):
    return f"LKR {Decimal(amount) / 100:,.2f}"


def event_key(kind, company, customer, ref):
    return digest(json.dumps([kind, company, customer, ref]))


def queue(kind, company, customer, ref, amount, phone, *, label=None, history=None):
    # The unique primary key survives webhook retries and repeated report clicks.
    key = event_key(kind, company, customer, ref)
    existing = frappe.db.get_value(TABLE, key, ["state", "mobile"], as_dict=True)
    if existing:
        require(
            phone == existing.mobile,
            "Already requested for another number. Check the SMS log.",
        )
        return existing.state
    row = frappe.get_doc(
        doctype=TABLE,
        event_id=key,
        # The existing Payment outbox family carries private invoice PDFs.
        # Keep distinct event keys even if the two voucher numbers coincide.
        kind="Payment" if kind == "Invoice" else kind,
        company=company,
        customer=customer,
        reference=ref,
        amount=Decimal(amount) / 100,
        mobile=phone,
        requested_by=frappe.session.user,
        order_number=label,
        admin_history=history,
        state="Pending" if phone else "Review",
        reason=None if phone else "Missing or invalid customer mobile",
    )
    row.insert(ignore_permissions=True)
    return row.state


def invoice_total(doc):
    return cents(doc.rounded_total or doc.grand_total)


def eligible_invoice(doc):
    if (
        doc.docstatus != 1
        or doc.is_return
        or doc.is_opening == "Yes"
        or doc.currency != "LKR"
        or doc.customer == WEB_PARTY
        or invoice_total(doc) <= 0
    ):
        return False
    try:
        require_field_customer(doc.customer)
    except frappe.PermissionError:
        return False
    return True


def invoice_submitted(doc, method=None):
    if configured_for(doc.company) and eligible_invoice(doc):
        queue(
            "Invoice", doc.company, doc.customer, doc.name,
            invoice_total(doc), contact(doc.customer),
        )


def invoice_notice(row):
    return row.kind == "Payment" and row.name == event_key(
        "Invoice", row.company, row.customer, row.reference
    )


def checked_invoice(row):
    doc = frappe.get_doc("Sales Invoice", row.reference)
    require(
        doc.company == row.company
        and doc.customer == row.customer
        and eligible_invoice(doc)
        and invoice_total(doc) == cents(row.amount)
    )
    return doc


def payment_received(doc, method=None):
    if (
        configured_for(doc.company)
        and doc.docstatus == 1
        and doc.party_type == "Customer"
        and doc.party != WEB_PARTY
        and doc.payment_type == "Receive"
        and doc.paid_from_account_currency == "LKR"
        and cents(doc.paid_amount) > 0
    ):
        queue(
            "Payment",
            doc.company,
            doc.party,
            doc.name,
            cents(doc.paid_amount),
            contact(doc.party),
        )


def website_order(order, phone, display_id):
    if (
        configured_for(order.company)
        and order.docstatus == 1
        and order.currency == "LKR"
    ):
        label = (
            str(display_id)
            if re.fullmatch(r"[0-9]{1,18}", str(display_id))
            else order.name
        )
        queue(
            "Order",
            order.company,
            order.customer,
            order.name,
            cents(order.grand_total),
            web_recipient(order.name, phone)
            if order.customer == WEB_PARTY
            else (mobile(phone) if phone else contact(order.customer)),
            label=label,
        )


def current_balance(company, customer):
    report = run(
        "Accounts Receivable",
        filters={
            "company": company,
            "party_type": "Customer",
            "party": [customer],
            "report_date": today(),
            "ageing_based_on": "Due Date",
            "calculate_ageing_with": "Report Date",
        },
        ignore_prepared_report=True,
    )
    return sum(
        cents(line.get("outstanding"))
        for line in report["result"]
        if isinstance(line, dict) and line.get("party") == customer
    )


@frappe.whitelist(methods=["POST"])
def balance(
    company: str, customer: str, phone: str | None = None, expected: str | None = None
):
    frappe.only_for(ROLES)
    require(configured_for(company), "Customer SMS is disabled for this company.")
    for dt, name in (("Customer", customer), ("Company", company)):
        require(name and isinstance(name, str))
        frappe.get_doc(dt, name).check_permission("read")
    require(frappe.get_cached_value("Company", company, "default_currency") == "LKR")
    require_field_customer(customer)
    total = current_balance(company, customer)
    require(total > 0, "This customer has no outstanding balance.")
    if phone is None:
        return dict(
            mobile=contact(customer),
            amount=amount_text(total),
            expected=str(total),
            date=today(),
        )
    require(mobile(phone), "Enter one valid Sri Lankan mobile number.")
    require(
        expected == str(total), "Balance changed. Refresh and confirm the new amount."
    )
    return queue(
        "Balance", company, customer, today() + "-" + str(total), total, mobile(phone)
    )


def invoices(row):
    payment = frappe.get_doc("Payment Entry", row.reference)
    require(
        payment.docstatus == 1
        and payment.party == row.customer
        and payment.company == row.company
        and payment.party_type == "Customer"
        and payment.payment_type == "Receive"
        and payment.paid_from_account_currency == "LKR"
        and cents(payment.paid_amount) == cents(row.amount)
    )
    names = sorted(
        {
            item.reference_name
            for item in payment.references
            if item.reference_doctype == "Sales Invoice"
            and cents(item.allocated_amount) > 0
        }
    )
    for name in names:
        require(
            frappe.db.exists(
                "Sales Invoice",
                {
                    "name": name,
                    "company": row.company,
                    "customer": row.customer,
                    "docstatus": 1,
                    "is_return": 0,
                },
            )
        )
    return names


def render(names):
    writer = PdfWriter()
    for name in names:
        # Use the engine installed in the ERP image. A background job must not
        # attempt a browser download in order to issue the receipt.
        pdf = frappe.get_print(
            "Sales Invoice", name, as_pdf=True, pdf_generator="wkhtmltopdf"
        )
        writer.append(io.BytesIO(pdf))
    result = io.BytesIO()
    writer.write(result)
    return encrypt(base64.b64encode(result.getvalue()).decode())


def prepare(row, order_phone=None):
    if row.customer == WEB_PARTY:
        require(
            row.kind == "Order"
            and row.mobile
            and hmac.compare_digest(
                web_recipient(row.reference, order_phone), row.mobile
            )
        )
    else:
        require(mobile(row.mobile) == row.mobile and row.mobile)
    amount = cents(row.amount)
    price = amount_text(amount)
    if row.kind == "Balance":
        require(
            row.reference == today() + "-" + str(amount)
            and current_balance(row.company, row.customer) == amount
        )
        return f"NEWSIS: Your outstanding balance as of {today()} is {price}."
    if row.kind == "Order":
        order = frappe.get_doc("Sales Order", row.reference)
        require(
            order.docstatus == 1
            and order.customer == row.customer
            and order.company == row.company
            and order.currency == "LKR"
            and cents(order.grand_total) == amount
        )
        if row.customer == WEB_PARTY:
            require(
                not order.shipping_address_name
                and order.status not in ("Closed", "Cancelled", "On Hold")
            )
        elif order.shipping_address_name:
            phone = frappe.db.get_value("Address", order.shipping_address_name, "phone")
            require((mobile(phone) if phone else contact(row.customer)) == row.mobile)
        return f"NEWSIS: Website order #{row.order_number} confirmed. Total {price}. Thank you."
    require(row.kind == "Payment" and contact(row.customer) == row.mobile)
    if invoice_notice(row):
        doc = checked_invoice(row)
        names = [doc.name]
        message = f"NEWSIS: Invoice {doc.name} dated {doc.posting_date}. Total {price}."
    else:
        names = invoices(row)
        message = f"NEWSIS: Payment received {price}. Ref {row.reference}."
    if names:
        token = secrets.token_urlsafe(32)
        row.invoice_pdf = render(names)
        row.invoice_names = json.dumps(names)
        row.token_digest = digest(token)
        row.expires_at = now_datetime() + timedelta(hours=24)
        message += (
            f" Invoice PDF (24h): https://portal.newsis.lk/newsis-receipt#{token}"
        )
    return message


def clear_pdf():
    return dict(
        invoice_pdf=None, invoice_names=None, token_digest=None, expires_at=None
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
def invoice_pdf(token: str):
    if (
        not enabled()
        or not isinstance(token, str)
        or not re.fullmatch(r"[a-zA-Z0-9_-]{43}", token)
    ):
        raise frappe.PermissionError
    key = frappe.db.get_value(
        TABLE,
        {"kind": "Payment", "state": "Accepted", "token_digest": digest(token)},
        "name",
    )
    if not key:
        raise frappe.PermissionError
    row = frappe.get_doc(TABLE, key)
    if (
        not configured_for(row.company)
        or not row.invoice_pdf
        or get_datetime(row.expires_at) <= now_datetime()
    ):
        raise frappe.PermissionError
    try:
        require(
            ([checked_invoice(row).name] if invoice_notice(row) else invoices(row))
            == json.loads(row.invoice_names)
            and contact(row.customer) == row.mobile
        )
    except (frappe.ValidationError, frappe.DoesNotExistError):
        raise frappe.PermissionError from None
    frappe.local.response_headers["Cache-Control"] = "private, no-store"
    frappe.local.response.update(
        filename="NEWSIS-invoice.pdf",
        type="pdf",
        filecontent=base64.b64decode(decrypt(row.invoice_pdf)),
    )


def dispatch_web_order(order, phone):
    """Private sync worker only. Called after the order transaction commits."""
    if order.customer != WEB_PARTY or not configured_for(order.company):
        return
    key = event_key("Order", order.company, WEB_PARTY, order.name)
    if frappe.db.get_value(TABLE, key, "state") == "Pending":
        send_one(key, order_phone=mobile(phone))


def send_one(key, *, order_phone=None):
    row = frappe.get_doc(TABLE, key, for_update=True)
    if row.state != "Pending" or not configured_for(row.company):
        return
    try:
        message = prepare(row, order_phone)
        recipient = order_phone if row.customer == WEB_PARTY else row.mobile
    except Exception:
        frappe.db.set_value(
            TABLE,
            key,
            dict(state="Review", reason="Verify source, recipient and PDF generation"),
        )
        return
    row.state = "Sending"
    row.attempts = (row.attempts or 0) + 1
    row.last_attempt = now_datetime()
    row.save()
    # Text.lk does not promise idempotent retries. Never replay an uncertain send.
    frappe.db.commit()
    values = dict(state="Review", reason="Check Text.lk delivery log", **clear_pdf())
    try:
        response = requests.post(
            ENDPOINT,
            headers={
                "Authorization": "Bearer " + frappe.conf.newsis_sms["token"],
                "Accept": "application/json",
            },
            json=dict(
                recipient=recipient, sender_id="NEWSIS", type="plain", message=message
            ),
            timeout=8,
            allow_redirects=False,
        )
        payload = response.json()
        data = payload.get("data")
        data = data if isinstance(data, dict) else {}
        uid = provider_id(data)
        status = payload.get("status")
        if 200 <= response.status_code < 300 and (
            status is True or status == "success"
        ):
            values = dict(state="Accepted", reason=None, provider_uid=uid)
            if row.kind == "Order" and uid:
                values.update(delivery_result(data, uid, recipient))
        elif (
            row.kind == "Order"
            and (status is False or status == "error")
            and (
                200 <= response.status_code < 300
                or response.status_code in (400, 401, 403, 422)
            )
            and not payload.get("data")
            and not provider_id(payload)
        ):
            values = dict(state="Failed", reason="Text.lk rejected the request")
    except (requests.RequestException, ValueError, AttributeError):
        pass
    frappe.db.set_value(TABLE, key, values)


def provider_id(data):
    uid = str(data.get("uid") or data.get("sms_id") or "")
    return uid if re.fullmatch(r"[A-Za-z0-9_-]{1,120}", uid) else None


def delivery_result(data, uid, recipient, reference=None):
    if provider_id(data) != uid:
        return {}
    # Text.lk uses from/to on delivery reports and recipient on send responses.
    if any(data.get(field, "NEWSIS") != "NEWSIS" for field in ("from", "sender_id")):
        return {}
    for field in ("to", "recipient"):
        if field in data:
            number = mobile(str(data[field]))
            if reference:
                number = web_recipient(reference, number)
            if not number or number != recipient:
                return {}
    status = str(data.get("delivery_status") or data.get("status")).strip().lower()
    if status == "delivered":
        return dict(state="Delivered")
    if status in ("failed", "undelivered", "rejected", "expired"):
        return dict(state="Failed", reason="Text.lk reported unsuccessful delivery")
    return {}


def _lookup_delivery(row):
    try:
        response = requests.get(
            ENDPOINT.rsplit("/", 1)[0] + "/" + row.provider_uid,
            headers={
                "Authorization": "Bearer " + frappe.conf.newsis_sms["token"],
                "Accept": "application/json",
            },
            timeout=5,
            allow_redirects=False,
        )
        if response.status_code != 200:
            return {}
        result = response.json()
        if result.get("status") is not True and result.get("status") != "success":
            return {}
        return delivery_result(
            result.get("data"),
            row.provider_uid,
            row.mobile,
            row.reference if row.customer == WEB_PARTY else None,
        )
    except (requests.RequestException, ValueError, AttributeError):
        return {}


def check_delivery(key):
    # A lookup is read-only. Lock only to apply the result, never during HTTP.
    row = frappe.get_doc(TABLE, key)
    now = now_datetime()
    if (
        row.kind != "Order"
        or row.state != "Accepted"
        or not configured_for(row.company)
        or not row.provider_uid
        or provider_id({"uid": row.provider_uid}) != row.provider_uid
        or (
            row.delivery_checked_at
            and get_datetime(row.delivery_checked_at) > now - timedelta(minutes=5)
        )
    ):
        return
    values = _lookup_delivery(row)
    current = frappe.db.get_value(
        TABLE,
        key,
        ["state", "provider_uid", "attempts"],
        as_dict=True,
        for_update=True,
    )
    if (
        current
        and current.state == "Accepted"
        and current.provider_uid == row.provider_uid
        and current.attempts == row.attempts
    ):
        frappe.db.set_value(TABLE, key, dict(delivery_checked_at=now, **values))


def dispatch():
    for key in frappe.get_all(
        TABLE, filters={"expires_at": ["<=", now_datetime()]}, pluck="name", limit=100
    ):
        frappe.db.set_value(TABLE, key, clear_pdf())
    for key in frappe.get_all(
        TABLE,
        filters={
            "state": "Sending",
            "modified": ["<", now_datetime() - timedelta(minutes=15)],
        },
        pluck="name",
        limit=50,
    ):
        # A crashed worker may have reached the provider. Require manual reconciliation.
        if frappe.db.get_value(TABLE, key, "state", for_update=True) == "Sending":
            frappe.db.set_value(
                TABLE,
                key,
                dict(
                    state="Review",
                    reason="Interrupted delivery. Check Text.lk log.",
                    **clear_pdf(),
                ),
            )
    if not enabled():
        return
    pending = frappe.get_all(
        TABLE,
        filters={
            "state": "Pending",
            "company": frappe.conf.newsis_sms["company"],
            "customer": ["!=", WEB_PARTY],
        },
        order_by="creation asc",
        pluck="name",
        limit=20,
    )
    now = now_datetime()
    reports = frappe.get_all(
        TABLE,
        filters={
            "kind": "Order",
            "state": "Accepted",
            "company": frappe.conf.newsis_sms["company"],
            "provider_uid": ["is", "set"],
            "last_attempt": [">", now - timedelta(days=2)],
        },
        or_filters=[
            [TABLE, "delivery_checked_at", "is", "not set"],
            [TABLE, "delivery_checked_at", "<", now - timedelta(minutes=5)],
        ],
        order_by="delivery_checked_at asc",
        pluck="name",
        limit=10,
    )
    # Give each outbox item its own transaction, including any status lock.
    for action, keys in ((send_one, pending), (check_delivery, reports)):
        for key in keys:
            action(key)
            frappe.db.commit()


def boot(bootinfo):
    bootinfo.newsis_customer_sms = enabled() and bool(
        set(ROLES).intersection(frappe.get_roles())
    )
