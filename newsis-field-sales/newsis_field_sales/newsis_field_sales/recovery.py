"""Scoped, encrypted outbox escrow. A backup never constitutes a financial posting."""

import hashlib
import json
from time import time

import frappe
from frappe.utils.password import decrypt, encrypt

from . import policy
from .customer_scope import require_field_customer
from .access import (
    FieldConflict,
    device_id,
    identity,
    insert,
    integer,
    require,
    scope,
    timestamp,
)

DEVICE = "Registered Mobile Device"
UPLOAD = "Field Pending Upload"


def _enabled(device):
    allowed = policy.choices("recoveryDevices")
    return policy.config().get("recovery", True) is True and (
        not allowed or device in allowed
    )


def _hours():
    hours = policy.config().get("offlineHours", 12)
    return hours if type(hours) is int and 1 <= hours <= 12 else 12


def registered(doc, settings):
    """Only an active device can mint a new working window or inspect its queue."""
    if doc.state == "Pending":
        active = frappe.db.get_value(
            DEVICE, {"agent": doc.agent, "state": "Active"}, "name"
        )
        if active:
            _replacement(doc, active)
    if doc.state != "Active":
        return {}
    issued = int(time())
    permit = encrypt(
        json.dumps([doc.agent, doc.name, issued, issued + 3600 * _hours()])
    )
    uploads = frappe.get_all(
        UPLOAD,
        filters={"agent": doc.agent, "device": doc.name},
        fields=["name", "state", "source_device"],
        order_by="creation asc, name asc",
    )
    from .stock import shift_reversals, shift_transfers, transfer_revision

    day = frappe.db.get_value(
        "Field Sales Session",
        dict(active_agent=doc.agent, agent=doc.agent, device=doc.name, state="Open"),
        ["name", "warehouse", "active_vehicle", "creation"],
        as_dict=True,
    )
    hint = {}
    if day and day.warehouse and day.active_vehicle == day.warehouse:
        transfers = shift_transfers(settings.company, day.warehouse, day.creation)
        reversals = shift_reversals(settings.company, day.warehouse, doc.agent, day.creation)
        hint["transferRevision"] = transfer_revision(transfers, reversals)
    return {
        **hint,
        "recovery": _enabled(doc.name),
        "offlinePermit": permit,
        "offlineHours": _hours(),
        "pendingIds": [r.name for r in uploads if r.source_device != doc.name],
        "approvedIds": [r.name for r in uploads if r.state == "Approved"],
        "openSession": day.name if day else None,
    }


def _replacement(doc, active):
    from . import approvals

    previous = frappe.db.get_value(
        "Field Approval",
        dict(kind="device_replacement", requester=doc.agent, subject=doc.name),
        ["state", "data"],
        order_by="creation desc",
        as_dict=True,
    )
    if (
        previous
        and previous.state in ("Pending", "Rejected")
        and json.loads(previous.data)["previous"] == active
    ):
        return
    approvals.request(
        "device_replacement",
        doc.name,
        "Verify the replacement with the salesperson. Approval revokes the old device and moves its backed-up queue and open shift.",
        {"previous": active, "revision": str(doc.modified)},
    )


def approve_device(doc):
    """A manual revoke followed by activation must close any pending replacement review."""
    from . import approvals

    if doc.state == "Pending":
        review = frappe.db.get_value(
            "Field Approval",
            dict(kind="device_replacement", subject=doc.name, requester=doc.agent),
            ["name", "state"],
            order_by="creation desc",
            as_dict=True,
            for_update=True,
        )
        if review:
            require(review.state == "Pending", "The replacement was already decided.")
            approvals.decide_request(review.name, "Approved")
            return
    activate(doc)


def activate(doc, previous=None):
    """Caller locks the device and route assignment. Never transfer between accounts."""
    require(
        doc.agent != frappe.session.user, "Ask another manager to approve the device."
    )
    if previous:
        require(
            previous.agent == doc.agent
            and previous.state in ("Active", "Revoked")
            and previous.name != doc.name
        )
        if previous.state == "Active":
            previous.state = "Revoked"
            previous.save(ignore_permissions=True)
    require(
        not frappe.db.get_value(
            DEVICE, dict(agent=doc.agent, state="Active"), for_update=True
        ),
        "Another device is active. Use the replacement approval.",
    )
    day_id = frappe.db.get_value(
        "Field Sales Session", dict(active_agent=doc.agent), for_update=True
    )
    if day_id:
        day = frappe.get_doc("Field Sales Session", day_id, for_update=True)
        require(day.agent == doc.agent and day.state == "Open")
        day.device = doc.name
        day.save(ignore_permissions=True)
    # Also handle a manager revoking a lost device before the replacement is registered.
    frappe.db.set_value(UPLOAD, {"agent": doc.agent}, "device", doc.name)
    doc.state = "Active"
    doc.save(ignore_permissions=True)


def decide(row, approved: bool, reason: str):
    """Called only from the role-checked, locked approval transaction."""
    require(frappe.session.user != row.requester)
    data = json.loads(row.data)
    if row.kind == "device_replacement":
        if not approved:
            return ""
        doc = frappe.get_doc(DEVICE, device_id(row.subject), for_update=True)
        old = frappe.get_doc(DEVICE, device_id(data["previous"]), for_update=True)
        frappe.get_doc("Route Assignment", row.requester, for_update=True)
        require(
            doc.agent == row.requester
            and doc.state == "Pending"
            and str(doc.modified) == data["revision"],
            "Device request changed. Refresh the devices list.",
        )
        activate(doc, old)
        return doc.name
    require(row.kind == "sync_conflict")
    pending = frappe.get_doc(UPLOAD, identity(row.subject), for_update=True)
    require(
        pending.agent == row.requester
        and pending.state == "Pending"
        and pending.review == row.name
        and pending.fingerprint == data["fingerprint"],
        "This conflict has changed.",
    )
    pending.state = "Approved" if approved else "Rejected"
    pending.save(ignore_permissions=True)
    return pending.name


def _body(event):
    # The approved replacement changes transport identity only. Every business field is immutable.
    data = json.dumps(
        {k: v for k, v in event.items() if k != "deviceId"},
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )
    require(len(data) <= 6000000)
    return data, hashlib.sha256(data.encode()).hexdigest()


def _lookup(ctx, event):
    name = identity(event.get("id"))
    if not frappe.db.exists(UPLOAD, name):
        return None
    pending = frappe.get_doc(UPLOAD, name, for_update=True)
    if pending.agent != ctx.user or pending.device != ctx.device:
        raise frappe.PermissionError
    require(
        pending.fingerprint == _body(event)[1],
        "Pending transaction changed. Contact support.",
    )
    return pending


def _save(ctx, event, with_body):
    data, fingerprint = _body(event)
    return insert(
        UPLOAD,
        event_id=identity(event["id"]),
        agent=ctx.user,
        device=ctx.device,
        source_device=ctx.device,
        fingerprint=fingerprint,
        sealed_event=encrypt(data) if with_body else None,
        state="Saved",
    )


def _offline(ctx, event, pending):
    if not event.get("offline") and not event["payload"].get("offline"):
        return
    if event["type"] in ("sale", "order"):
        require(
            event["payload"].get("offline") is True, "Missing offline credit indicator."
        )
    token = event.get("offlinePermit")
    require(
        isinstance(token, str) and 0 < len(token) <= 2048,
        "Reconnect to renew offline permission.",
    )
    user, device, start, end = json.loads(decrypt(token))
    occurred = timestamp(event["createdAt"]).timestamp()
    require(
        user == ctx.user
        and device == (pending.source_device if pending else ctx.device)
        and start - 300 <= occurred < end
        and 0 < end - start <= 12 * 3600,
        "Offline working period expired. Ask your supervisor to review this transaction.",
    )
    limit = policy.config().get("offlineTransactionLimit", 0)
    if limit and event["type"] in ("sale", "order", "payment"):
        field = "amount" if event["type"] == "payment" else "total"
        require(
            integer(event["payload"].get(field)) <= integer(limit),
            "Offline transaction limit exceeded.",
        )


@frappe.whitelist(methods=["POST"])
def backup_pending(event: dict, conflict: bool = False):
    """Idempotent checkpoint independent from the subsequent posting transaction."""
    from .api.v1 import HANDLERS

    require(isinstance(event, dict) and isinstance(event.get("payload"), dict))
    ctx = scope(event.get("deviceId"), lock=True)
    key = identity(event.get("id"))
    identity(event.get("sessionId"))
    timestamp(event.get("createdAt"))
    require(isinstance(event.get("type"), str) and event["type"] in HANDLERS)
    pending = _lookup(ctx, event)
    if not pending:
        posted = frappe.db.get_value(
            "Mobile Sync Transaction", key, ["agent", "device", "state"], as_dict=True
        )
        if posted and not conflict:
            if posted.agent != ctx.user or posted.device != ctx.device:
                raise frappe.PermissionError
            # A lost response must still go through push and its exact digest check.
            return {"state": "Recorded"}
        # Checkpointing carries no financial authority. A new limit or expired grant
        # must not prevent preserving this event and the dependent tail.
        if not _enabled(ctx.device) and not conflict:
            return {"state": "Disabled"}
        pending = _save(ctx, event, _enabled(ctx.device))
    if conflict and pending.state == "Saved":
        _review(ctx, event, pending)
    return {"state": pending.state, "review": pending.review}


@frappe.whitelist(methods=["POST"])
def restore_pending(deviceId: str, eventId: str):
    """Return one bounded record to its owner after manager-approved transfer."""
    ctx = scope(deviceId, lock=True)
    pending = frappe.get_doc(UPLOAD, identity(eventId), for_update=True)
    if (
        pending.agent != ctx.user
        or pending.device != ctx.device
        or pending.source_device == ctx.device
        or not _enabled(ctx.device)
        or not pending.sealed_event
    ):
        raise frappe.PermissionError
    event = json.loads(decrypt(pending.sealed_event))
    require(event["id"] == pending.name and _body(event)[1] == pending.fingerprint)
    payload = event["payload"]
    customer = payload.get("customerId")
    if payload.get("request") in ("shared_customer", "out_of_route", "customer_change"):
        customer = payload.get("target")
    if isinstance(customer, str) and customer.strip():
        require_field_customer(customer.strip())
    event["deviceId"] = ctx.device
    return {"event": event, "state": pending.state}


def _review(ctx, event, pending, cause="Review the original record in ERPNext."):
    from . import approvals

    pending.review = approvals.request(
        "sync_conflict",
        pending.name,
        f"{cause[:350]} Review the {event['type']} from {event['createdAt']} before allowing an exact retry.",
        {
            "fingerprint": pending.fingerprint,
            "eventType": event["type"],
            "sessionId": event["sessionId"],
        },
    )
    pending.state = "Pending"
    pending.save(ignore_permissions=True)


def _conflict(pending):
    message = frappe.db.get_value("Field Approval", pending.review, "reason")
    return {"conflict": pending.review, "state": pending.state, "reason": message}


def deliver(ctx, event, execute):
    """A retry grant never bypasses normal ERPNext checks or the original UUID guard."""
    pending = _lookup(ctx, event)
    if pending and pending.state in ("Pending", "Rejected"):
        return _conflict(pending)
    # The committed receipt binds the entire original event (including its old
    # permit) by digest. A replacement replay must reach that idempotency check.
    if not pending and frappe.db.exists(
        "Mobile Sync Transaction", identity(event["id"])
    ):
        return execute()
    _offline(ctx, event, pending)
    frappe.db.savepoint("field_delivery")
    try:
        result = execute()
    except FieldConflict as conflict:
        frappe.db.rollback(save_point="field_delivery")
        # Legacy direct callers still receive a validation error. HTTP and managed outboxes
        # need a committed review request, so return the conflict as a durable outcome.
        if not pending and not getattr(frappe.local, "request", None):
            raise
        pending = pending or _save(ctx, event, _enabled(ctx.device))
        # FieldConflict messages are explicit public business-rule explanations.
        _review(ctx, event, pending, str(conflict))
        return _conflict(pending)
    if pending:
        require(result.get("reference"), "Missing ERPNext receipt")
        frappe.db.delete(
            UPLOAD, {"name": pending.name, "agent": ctx.user, "device": ctx.device}
        )
    return result
