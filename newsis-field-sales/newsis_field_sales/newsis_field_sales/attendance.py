"""Scheduled HR reconciliation and evidence retention for the Field Sales site."""

import json
from datetime import timedelta
from zoneinfo import ZoneInfo

import frappe

from .access import timestamp
from .install import MANAGER
from .policy import config

SESSION = "Field Sales Session"
TX = "Mobile Sync Transaction"
STOP = "Field Route Stop"
VISIT = "Customer Visit"
LOCATION = ("latitude", "longitude", "accuracy", "distance")
BATCH = 500


def _scheduler():
    # Both jobs span representatives and access private data. No desk or mobile RPC.
    if frappe.session.user != "Administrator":
        raise frappe.PermissionError


def _hr_available():
    return frappe.db.exists("DocType", "Attendance")


def _hr_records(employee, date):
    return frappe.db.get_values(
        "Attendance",
        dict(employee=employee, attendance_date=date),
        ["name", "docstatus", "status", "company"],
        as_dict=True,
        for_update=True,
    )


def _submit_hr(employee, company, date):
    doc = frappe.get_doc(
        doctype="Attendance",
        employee=employee,
        company=company,
        attendance_date=date,
        status="Present",
    )
    doc.insert()
    doc.submit()
    return doc.name


def _attendance(day, company):
    # Use the check-in's employee snapshot, even if the route/device later changed.
    # The employee lock serialises different shifts for the same employee/day.
    if not day.hr_employee or not company:
        return "Review", None
    employee = frappe.db.get_value(
        "Employee",
        day.hr_employee,
        ["name", "company", "user_id", "status"],
        as_dict=True,
        for_update=True,
    )
    if not employee or (employee.company, employee.user_id, employee.status) != (
        company,
        day.agent,
        "Active",
    ):
        return "Review", None
    if not frappe.db.exists(
        TX,
        dict(
            session_id=day.name,
            agent=day.agent,
            kind="checkin",
            state="Synced",
            reference=day.name,
            occurred=day.started_at,
        ),
    ):
        return "Review", None
    date = timestamp(day.started_at).astimezone(ZoneInfo("Asia/Colombo")).date()
    records = _hr_records(employee.name, date)
    if records:
        active = [r for r in records if r.docstatus != 2]
        # Never silently replace a cancellation, draft, leave or conflicting shift.
        if len(active) != 1 or active[0].company != company:
            return "Review", None
        row = active[0]
        if row.docstatus == 1 and row.status == "Present":
            return "Synced", row.name
        return "Review", row.name
    return "Synced", _submit_hr(employee.name, company, date)


def sync_hr():
    """Retry hour by hour. HRMS can be installed later without losing any shifts."""
    _scheduler()
    settings = frappe.get_single("Field Sales Settings")
    if not settings.enabled or config().get("hrAttendance") is not True:
        return
    waiting = ("Pending", "Retry", "Review")
    names = frappe.get_all(
        SESSION,
        filters={"hr_sync": ["in", waiting]},
        pluck="name",
        order_by="modified asc, name asc",
        limit=100,
    )
    if not names:
        return
    changes = set()
    if not _hr_available():
        # Leave the queue pending. No attendance or employee data in notifications.
        changes.add("HRMS unavailable")
    else:
        for name in names:
            day = frappe.get_doc(SESSION, name, for_update=True)
            if day.hr_sync not in waiting:
                continue
            frappe.db.savepoint("field_hr")
            try:
                status, ref = _attendance(day, settings.company)
            except Exception:
                # Roll back an inserted draft on failed submission, never persist
                # raw HR errors. Lost transaction/savepoint errors propagate.
                frappe.db.rollback(save_point="field_hr")
                status, ref = "Retry", None
            if day.hr_sync != status:
                changes.add(status)
            frappe.db.set_value(
                SESSION, day.name, dict(hr_sync=status, attendance_reference=ref)
            )
    if changes:
        frappe.publish_realtime(
            "field_hr",
            {"states": sorted(changes)},
            room=f"role:{MANAGER}",
            after_commit=True,
        )


def _delete_photos(doctype, name, label):
    # File.on_trash defers disk cleanup until commit and checks shared content.
    for file in frappe.get_all(
        "File",
        filters=dict(
            attached_to_doctype=doctype,
            attached_to_name=name,
            is_private=1,
            file_name=f"{label}-{name}.jpg",
        ),
        pluck="name",
    ):
        frappe.delete_doc("File", file, delete_permanently=True)


def _remove_location(details):
    return {k: v for k, v in details.items() if k not in LOCATION}


def _redact_versions(doctype, name):
    # track_changes also stores old and new values. Keep each audit row, actor,
    # time and business change, including amount/line changes embedded in details.
    for row in frappe.db.get_values(
        "Version",
        dict(ref_doctype=doctype, docname=name),
        ["name", "data"],
        as_dict=True,
        for_update=True,
    ):
        data = json.loads(row.data or "{}")
        changed = False
        for diff in data.get("changed", []):
            if diff[0] in ("lat", "lng", "distance"):
                diff[1:3] = [None, None]
                changed = True
            elif doctype == TX and diff[0] == "details":
                for index in (1, 2):
                    value = diff[index]
                    if not value:
                        continue
                    # Frappe formats Long Text diffs using HTML line breaks.
                    try:
                        details = json.loads(value)
                    except json.JSONDecodeError:
                        details = json.loads(value.replace("<br>", "\n"))
                    if any(k in details for k in LOCATION):
                        diff[index] = frappe.as_json(
                            _remove_location(details), indent=None
                        )
                        changed = True
        if changed:
            frappe.db.set_value(
                "Version", row.name, "data", frappe.as_json(data), update_modified=False
            )


def _expire_related(tx, details):
    # Frappe Float fields are NOT NULL. The catalogue and route distance
    # logic both treat (0, 0) as an absent fix.
    if tx.kind in ("checkin", "checkout"):
        if frappe.db.exists(SESSION, dict(name=tx.session_id, agent=tx.agent)):
            _delete_photos(SESSION, tx.session_id, tx.kind)
    elif (tx.kind == "visit" and tx.reference) or details.get("visitId"):
        visit_id = details.get("visitId") or tx.reference
        if frappe.db.get_value(
            VISIT,
            dict(
                name=visit_id,
                agent=tx.agent,
                workday=tx.session_id,
                customer=tx.customer,
            ),
            for_update=True,
        ):
            _delete_photos(VISIT, visit_id, "visit")
            _redact_versions(VISIT, visit_id)
            frappe.db.set_value(
                VISIT,
                visit_id,
                dict(lat=0, lng=0, distance=0, exception=0),
            )
    elif tx.kind == "customer" and tx.customer and tx.reference == tx.customer:
        # Customer edits change modified; shared assignments copy the same point
        # to newer stops. Match the original fix, leaving a newer fix intact.
        frappe.db.get_value("Customer", tx.customer, for_update=True)
        for stop in frappe.db.get_values(
            STOP,
            {"customer": tx.customer},
            ["name", "lat", "lng"],
            as_dict=True,
            for_update=True,
        ):
            _delete_photos(STOP, stop.name, "shop")
            _redact_versions(STOP, stop.name)
            if all(
                a is not None and b is not None and abs(float(a) - float(b)) < 0.0000001
                for a, b in (
                    (stop.lat, details.get("latitude")),
                    (stop.lng, details.get("longitude")),
                )
            ):
                frappe.db.set_value(STOP, stop.name, dict(lat=0, lng=0))


def _eligible(cutoff):
    # Exclude held rows before applying the batch size, otherwise they starve
    # all later records. Some approval kinds use the event UUID as request ID.
    tx = frappe.qb.DocType(TX)
    review = frappe.qb.DocType("Field Approval")
    upload = frappe.qb.DocType("Field Pending Upload")
    return (
        frappe.qb.from_(tx)
        .left_join(upload)
        .on(upload.name == tx.name)
        .left_join(review)
        .on(
            (review.state == "Pending")
            & (
                (review.name == tx.name)
                | (review.subject == tx.name)
                | (review.subject == tx.session_id)
                | (review.subject == tx.reference)
            )
        )
        .where(
            (tx.state == "Synced")
            & (tx.creation < cutoff)
            & ((tx.evidence_expired == 0) | tx.evidence_expired.isnull())
            & upload.name.isnull()
            & review.name.isnull()
        )
        .select(tx.name)
        .orderby(tx.creation, tx.name)
        .limit(BATCH)
        .run(pluck=True)
    )


def expire_evidence():
    """Age from first server receipt. Never expire an unconfirmed mobile event."""
    _scheduler()
    policy = config()
    site = frappe.conf.get("field_sales_mobile")
    if policy.get("legalHold") or (isinstance(site, dict) and site.get("legalHold")):
        return
    cutoff = frappe.utils.now_datetime() - timedelta(days=policy["retentionDays"])
    names = _eligible(cutoff)
    for name in names:
        tx = frappe.get_doc(TX, name, for_update=True)
        if tx.state != "Synced" or tx.evidence_expired or tx.creation >= cutoff:
            continue
        details = json.loads(tx.details or "{}")
        _expire_related(tx, details)
        _redact_versions(TX, name)
        # Do not change the digest, idempotency key, accounting data or references.
        frappe.db.set_value(
            TX,
            name,
            dict(details=frappe.as_json(_remove_location(details)), evidence_expired=1),
            update_modified=False,
        )
    if len(names) == BATCH:
        frappe.enqueue(
            "newsis_field_sales.attendance.expire_evidence", enqueue_after_commit=True
        )
