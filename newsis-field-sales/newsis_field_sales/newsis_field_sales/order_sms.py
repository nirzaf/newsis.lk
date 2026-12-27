"""Order confirmation status and guarded requeue for the Medusa admin API."""

import json
import re

import frappe
from frappe.utils import now_datetime

from . import customer_sms as sms
from .access import FieldConflict, cents, require


def _summary(state, row=None, *, suffix=None, revision=None, block=None):
    return dict(
        state=state,
        suffix=suffix,
        attempts=(row.attempts or 0) if row else 0,
        updated=str(row.modified)[:19] if row else None,
        revision=revision,
        block=block,
    )


def _order_link(order_id):
    return frappe.db.get_value(
        "QTS Sync Record",
        dict(
            name="order-" + order_id,
            kind="Order",
            source_id=order_id,
            order_id=order_id,
            target_type="Sales Order",
        ),
        ["target", "state"],
        as_dict=True,
    )


@frappe.whitelist(methods=["POST"])
def confirmation(
    order_id: str,
    display_id: str,
    actor: str,
    phone: str,
    total: str,
    status: str,
    revision: str | None = None,
):
    """Only the server bridge supplies order fields and the authenticated staff ID."""
    config = frappe.conf.get("newsis_sms") or {}
    if frappe.session.user in (
        "Guest",
        "Administrator",
    ) or frappe.session.user != config.get("commerce_user"):
        raise frappe.PermissionError
    # Medusa serializes prices as padded decimals. Only zeros may follow the cents.
    require(
        re.fullmatch(r"order_[a-zA-Z0-9_-]{1,90}", order_id)
        and re.fullmatch(r"[0-9]{1,18}", display_id)
        and re.fullmatch(r"user_[a-zA-Z0-9_-]{1,90}", actor)
        and re.fullmatch(r"[0-9]{1,15}(?:\.[0-9]{1,2}0{0,30})?", total)
    )
    sending = revision is not None
    allowed = config.get("resend_users")
    can_send = isinstance(allowed, list) and actor in allowed
    if sending and not can_send:
        raise frappe.PermissionError
    if not sms.enabled():
        if sending:
            raise FieldConflict
        return _summary("Disabled")

    try:
        return _confirmation(
            order_id, display_id, actor, phone, total, status, revision, can_send
        )
    except (frappe.QueryDeadlockError, frappe.QueryTimeoutError) as exc:
        # MariaDB snapshot isolation can reject the losing concurrent writer.
        # Roll back the request. The caller must fetch a new status before retrying.
        if not sending:
            raise
        raise FieldConflict("Order changed. Refresh the SMS status.") from exc


def _confirmation(
    order_id, display_id, actor, phone, total, status, revision, can_send
):
    sending = revision is not None
    link = _order_link(order_id)
    if not link or not link.target:
        if sending:
            raise FieldConflict
        return _summary("Awaiting sync")
    # Serialize even first sends for older orders that have no outbox row.
    order = frappe.db.get_value(
        "Sales Order",
        link.target,
        [
            "name",
            "po_no",
            "company",
            "customer",
            "shipping_address_name",
            "grand_total",
            "docstatus",
            "currency",
            "status",
        ],
        as_dict=True,
        for_update=sending,
    )
    if not order or order.po_no != order_id or not sms.configured_for(order.company):
        raise frappe.PermissionError
    key = sms.event_key("Order", order.company, order.customer, order.name)
    row = frappe.db.get_value(
        sms.TABLE,
        key,
        [
            "state",
            "mobile",
            "attempts",
            "modified",
            "amount",
            "order_number",
            "provider_uid",
            "admin_history",
            "reason",
        ],
        as_dict=True,
        for_update=sending,
    )
    state = row.state if row else "Not sent"
    address = order.shipping_address_name
    if order.customer == sms.WEB_PARTY:
        # Only a committed order with a matching original recipient can be retried.
        number = sms.mobile(phone)
        matches = (
            row and not address and row.mobile == sms.web_recipient(order.name, number)
        )
        destination = number if matches else ""
    else:
        number = (
            sms.mobile(frappe.db.get_value("Address", address, "phone"))
            if address
            else ""
        )
        destination = row.mobile if row else number
    amount = cents(order.grand_total)
    block = None
    if (
        status not in ("pending", "completed")
        or link.state not in ("pending", "completed")
        or order.docstatus != 1
        or order.status in ("Closed", "Cancelled", "On Hold")
    ):
        block = "inactive"
    elif (
        order.currency != "LKR"
        or amount != cents(total)
        or (row and (cents(row.amount) != amount or row.order_number != display_id))
    ):
        block = "changed"
    elif not number or number != sms.mobile(phone) or destination != number:
        block = "recipient"
    elif not can_send:
        block = "permission"

    current = None
    if not block and state in ("Not sent", "Failed"):
        current = sms.digest(
            json.dumps(
                [
                    key,
                    display_id,
                    amount,
                    number,
                    actor,
                    state,
                    str(row.modified) if row else None,
                    row.attempts if row else 0,
                ]
            )
        )
    suffix = destination[-4:] if sms.mobile(destination) else None
    if not sending:
        return _summary(state, row, suffix=suffix, revision=current, block=block)
    if not current or current != revision:
        raise FieldConflict("Refresh the order before requesting another confirmation.")

    history = json.loads(row.admin_history or "[]") if row else []
    history.append(
        dict(
            at=str(now_datetime()),
            actor=actor,
            previous_state=state,
            previous_uid=row.provider_uid if row else None,
            reason=row.reason if row else None,
        )
    )
    if row:
        frappe.db.set_value(
            sms.TABLE,
            key,
            dict(
                state="Pending",
                reason=None,
                admin_history=json.dumps(history),
                provider_uid=None,
                delivery_checked_at=None,
            ),
        )
    else:
        sms.queue(
            "Order",
            order.company,
            order.customer,
            order.name,
            amount,
            number,
            label=display_id,
            history=json.dumps(history),
        )
    return _summary(
        "Pending",
        frappe.db.get_value(sms.TABLE, key, ["modified", "attempts"], as_dict=True),
        suffix=suffix,
    )
