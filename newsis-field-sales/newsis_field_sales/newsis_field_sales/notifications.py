"""Optional SMS adapter. Providers must accept an Idempotency-Key header."""

from urllib.parse import urlsplit

import frappe
from frappe.utils import now_datetime, add_to_date
import requests


def retry_pending():
    settings = frappe.get_single("Field Sales Settings")
    config = frappe.conf.get("field_sales_sms") or {}
    if (
        not settings.sms_enabled
        or not config.get("token")
        or urlsplit(config.get("url", "")).scheme != "https"
    ):
        return
    for key in frappe.get_all(
        "Field Sales Notification",
        filters={"state": "Pending", "next_try": ["<=", now_datetime()]},
        pluck="name",
        limit=50,
    ):
        row = frappe.get_doc("Field Sales Notification", key, for_update=True)
        if row.state != "Pending":
            continue
        phone = frappe.db.get_value(
            "Field Route Stop", {"customer": row.customer}, "phone"
        )
        template = config.get("templates", {}).get(row.template)
        if not phone or not template:
            continue
        tx = frappe.get_doc("Mobile Sync Transaction", row.event_id)
        row.attempts += 1
        try:
            response = requests.post(
                config["url"],
                headers={
                    "Authorization": "Bearer " + config["token"],
                    "Idempotency-Key": key,
                },
                json={
                    "to": phone,
                    "message": template.format(
                        reference=tx.reference, amount=f"{tx.amount:.2f}"
                    ),
                },
                timeout=8,
                allow_redirects=False,
            )
            row.state = "Accepted" if 200 <= response.status_code < 300 else "Pending"
        except requests.RequestException:
            row.state = "Pending"
        if row.state == "Pending":
            row.state = "Review" if row.attempts >= 6 else "Pending"
            row.next_try = add_to_date(now_datetime(), hours=2**row.attempts)
        row.save()


def queue(key, customer, template):
    """Insert inside the voucher transaction so rolled-back sales never send."""
    from .access import insert
    from .customer_sms import enabled

    if not enabled() and frappe.db.get_single_value(
        "Field Sales Settings", "sms_enabled"
    ):
        insert(
            "Field Sales Notification",
            event_id=key,
            customer=customer,
            template=template,
            state="Pending",
            attempts=0,
            next_try=now_datetime(),
        )
