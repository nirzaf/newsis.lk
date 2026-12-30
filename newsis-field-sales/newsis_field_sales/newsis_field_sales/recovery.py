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
REVIEW_FIELDS = ["name", "kind", "subject", "requester", "reviewer", "state", "data", "result"]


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
    # A review-only marker has no encrypted body. Advertising it for restore
    # would strand the entire replacement queue behind a guaranteed 403.
    upload = frappe.qb.DocType(UPLOAD)
    uploads = (
        frappe.qb.from_(upload)
        .select(
            upload.name, upload.agent, upload.source_device, upload.state, upload.review,
            upload.fingerprint,
            frappe.qb.terms.Case().when(upload.sealed_event != "", 1).else_(0).as_("backed_up"),
        )
        .where((upload.agent == doc.agent) & (upload.device == doc.name))
        .orderby(upload.creation, upload.name)
        .run(as_dict=True)
    )
    approvals = _latest_reviews(doc.agent, [r.name for r in uploads if r.state == "Approved" and r.review])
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
        "pendingIds": [r.name for r in uploads if r.source_device != doc.name and r.backed_up],
        "approvedIds": [r.name for r in uploads if _approved(r, approvals.get(r.name))],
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


def _encoded(event):
    data = json.dumps(event, sort_keys=True, separators=(",", ":"), allow_nan=False)
    require(len(data) <= 6000000)
    return data, hashlib.sha256(data.encode()).hexdigest()


def event_digest(event):
    """Keep the original full-event digest format for all previously posted receipts."""
    return _encoded(event)[1]


def _body(event):
    # An approved replacement changes transport identity only.
    return _encoded({k: v for k, v in event.items() if k != "deviceId"})


def _review_data(review):
    try:
        data = json.loads(review.data)
    except (ValueError, TypeError):
        return {}
    return data if isinstance(data, dict) else {}


def _latest_reviews(agent, events, *, lock=False):
    """Every conflict for the same event has the same fingerprint. Only the latest review can release it."""
    latest = {}
    if events:
        for review in frappe.db.get_values(
            "Field Approval",
            dict(subject=["in", events], kind="sync_conflict", requester=agent),
            [*REVIEW_FIELDS, "creation"], as_dict=True, order_by="creation asc", for_update=lock,
        ):
            prior = latest.get(review.subject)
            if prior and prior.creation == review.creation:
                # Ambiguous ordering cannot prove which grant is current.
                review.state = None
            latest[review.subject] = review
    return latest


def _approved(pending, review):
    if not review or pending.state != "Approved":
        return False
    return (
        review.name == pending.review
        and review.kind == "sync_conflict"
        and review.state == "Approved"
        and review.subject == review.result == pending.name
        and review.requester == pending.agent
        and review.reviewer not in (None, "", "Guest", pending.agent)
        and _review_data(review).get("fingerprint") == pending.fingerprint
    )


def _handoff(ctx, original):
    """A new registration alone is not authority to recover an old receipt."""
    if not _enabled(ctx.device) or not frappe.db.exists(
        DEVICE, dict(name=original, agent=ctx.user, state="Revoked")
    ):
        return False
    review = frappe.db.get_value(
        "Field Approval",
        dict(kind="device_replacement", requester=ctx.user, subject=ctx.device, state="Approved"),
        ["reviewer", "result", "data"],
        order_by="creation desc",
        as_dict=True,
    )
    return (
        review and review.reviewer not in (None, "", "Guest", ctx.user)
        and review.result == ctx.device and _review_data(review).get("previous") == original
    )


def _posted(ctx, event):
    # A request can establish a repeatable-read snapshot before waiting on the
    # device lock. An ordinary exists() here could miss the just-committed UUID.
    row = frappe.db.get_value(
        "Mobile Sync Transaction", identity(event["id"]),
        ["agent", "device", "digest", "state", "reference", "customer"],
        as_dict=True, for_update=True,
    )
    if not row:
        return None
    if row.agent != ctx.user or (row.device != ctx.device and not _handoff(ctx, row.device)):
        raise frappe.PermissionError
    require(
        row.state == "Synced"
        and isinstance(row.reference, str) and row.reference.strip()
        and row.digest == event_digest(dict(event, deviceId=row.device)),
        "Transaction ID conflict. Keep the original transaction and contact support.",
    )
    if row.customer:
        require_field_customer(row.customer)
    return row.reference


def _lookup(ctx, event):
    name = identity(event.get("id"))
    if not frappe.db.get_value(UPLOAD, name, for_update=True):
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


def _unseal(value, message):
    # Frappe's decryption errors include site configuration guidance for admins.
    messages = len(frappe.local.message_log)
    try:
        return json.loads(decrypt(value))
    except (frappe.ValidationError, ValueError, TypeError):
        del frappe.local.message_log[messages:]
        raise frappe.ValidationError(frappe._(message)) from None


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
    message = "Cannot verify offline permission. Preserve the original and contact support."
    permit = _unseal(token, message)
    require(isinstance(permit, list) and len(permit) == 4, message)
    user, device, start, end = permit
    require(type(start) is int and type(end) is int, message)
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
    identity(event.get("id"))
    identity(event.get("sessionId"))
    timestamp(event.get("createdAt"))
    require(isinstance(event.get("type"), str) and event["type"] in HANDLERS)
    # Late conflict reports must never recreate a review after a lost receipt.
    if _posted(ctx, event):
        return {"state": "Recorded"}
    pending = _lookup(ctx, event)
    if not pending:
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
    message = "Cannot verify this saved transaction. Preserve both devices and contact support."
    event = _unseal(pending.sealed_event, message)
    require(
        isinstance(event, dict)
        and isinstance(event.get("payload"), dict)
        and event.get("id") == pending.name
        and _body(event)[1] == pending.fingerprint,
        message,
    )
    payload = event["payload"]
    customer = payload.get("customerId")
    if payload.get("request") in ("shared_customer", "out_of_route", "customer_change"):
        customer = payload.get("target")
    if isinstance(customer, str) and customer.strip():
        require_field_customer(customer.strip())
    event["deviceId"] = ctx.device
    return {"event": event, "state": pending.state}


_GENERIC_REASON = "Review the original record in ERPNext."
# Only explicit business text can cross the supervisor/device boundary.
# A controller exception, document name or historic reason is not safe display text.
_PUBLIC_REASONS = frozenset({
    "Attendance requires a selfie",
    "Missing transaction GPS. Preserve the original and contact your supervisor.",
    "Review delivery date",
    "Insufficient stock for this Pre Order. Reduce quantities or replenish stock.",
    "Replenish vehicle stock before retrying.",
    "Credit sales are disabled. Cover the full invoice amount.",
    "ERP invoice differs from submitted pricing",
    "Unsupported product. Review serial, batch, price and unit requirements.",
    "Pricing changed or requires review",
    "Invoice balance changed or a payment is pending finance review",
    "Case size changed",
    "ERPNext blocked negative stock. Replenish the vehicle or review item stock settings and retry.",
    "Refresh approved towns",
    "Check the existing outlet with management before continuing",
    "Choose an outlet value from the current master list",
    "Review the default sales tax template before field posting.",
    "Review fractional returns in ERPNext.",
    "Return exceeds remaining quantity",
    "Return credit changed. Refresh and review the allocation.",
    "Review complex invoice tax rows in ERPNext.",
    "Review missing item tax allocation.",
    "Return tax allocation changed. Reject and resubmit after review.",
    "Review duplicate sales tax accounts.",
    "Approval was used or the basket changed. Request a new review.",
    "Bounced cheque. Finance must release this customer's credit hold.",
    "Offline credit exceeded. Ask a supervisor to review the queued transaction.",
    "Discount exceeds the item limit. Review the price.",
    "Depot or assigned vehicle changed. Contact the warehouse.",
    "Load contains an unavailable or unsupported item.",
    "Insufficient unreserved depot stock. Ask the warehouse to replenish stock.",
})


def _review(ctx, event, pending, cause=_GENERIC_REASON):
    from . import approvals

    reason = cause if cause in _PUBLIC_REASONS else _GENERIC_REASON
    pending.review = approvals.request(
        "sync_conflict",
        pending.name,
        reason,
        {
            "fingerprint": pending.fingerprint,
            "eventType": event["type"],
            "occurred": timestamp(event["createdAt"]).isoformat(),
            "sessionId": event["sessionId"],
        },
    )
    pending.state = "Pending"
    pending.save(ignore_permissions=True)


def _conflict(pending):
    message = frappe.db.get_value(
        "Field Approval",
        dict(name=pending.review, kind="sync_conflict", subject=pending.name, requester=pending.agent),
        "reason",
    )
    cause = (message or "").partition(" Review the ")[0]
    return {"conflict": pending.review, "state": pending.state,
            "reason": cause if cause in _PUBLIC_REASONS else _GENERIC_REASON}


def _acknowledge(ctx, pending, result):
    if pending:
        require(result.get("reference"), "Missing ERPNext receipt")
        frappe.db.delete(UPLOAD, {
            "name": pending.name, "agent": ctx.user, "device": ctx.device,
            "fingerprint": pending.fingerprint,
        })
    return result


def deliver(ctx, event, execute):
    """A retry grant never bypasses normal ERPNext checks or the original UUID guard."""
    reference = _posted(ctx, event)
    pending = _lookup(ctx, event)
    if pending and pending.state in ("Pending", "Rejected"):
        return _conflict(pending)
    if pending and (pending.state != "Saved" or pending.review):
        review = _latest_reviews(pending.agent, [pending.name], lock=True).get(pending.name)
        require(_approved(pending, review), "Check the original sync approval with your supervisor.")
    if reference:
        # A legacy checkpoint may have arrived after posting. Retire only an
        # exact match, leaving unapproved or rejected reviews untouched.
        return _acknowledge(ctx, pending, {"reference": reference})
    frappe.db.savepoint("field_delivery")
    messages = len(frappe.local.message_log)
    try:
        _offline(ctx, event, pending)
        result = execute()
    except frappe.ValidationError as conflict:
        frappe.db.rollback(save_point="field_delivery")
        # A business rejection during an authorised HTTP retry consumes
        # that grant. Transport, permission and system errors still propagate.
        http = getattr(frappe.local, "request", None)
        if isinstance(conflict, FieldConflict):
            if not pending and not http:
                raise
        elif not (http and pending and pending.state == "Approved"):
            raise
        del frappe.local.message_log[messages:]
        pending = pending or _save(ctx, event, _enabled(ctx.device))
        _review(ctx, event, pending, str(conflict))
        return _conflict(pending)
    return _acknowledge(ctx, pending, result)
