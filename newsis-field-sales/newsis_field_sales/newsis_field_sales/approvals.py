"""One permission boundary for Field Sales decisions. Executions share the request transaction."""

import json
from uuid import uuid4
import frappe
from . import item_codes

from .access import authorized, configuration, insert, require, text
from .customer_scope import website_customers
from .install import ACCOUNTS, MANAGER, STOCK

DT = "Field Approval"
ROLES = {
    "duplicate_customer": [MANAGER],
    "customer_change": [MANAGER],
    "shared_customer": [MANAGER],
    "out_of_route": [MANAGER],
    "route_change": [MANAGER],
    "vehicle_load": [STOCK],
    "stock_transfer": [MANAGER],
    "stock_discrepancy": [MANAGER],
    "cash_handover": [ACCOUNTS],
    "discount": [MANAGER],
    "overdue": [MANAGER, ACCOUNTS],
    "special_order": [MANAGER],
    "cancel_invoice": [MANAGER],
    "cancel_order": [MANAGER],
    "bounced_cheque": [ACCOUNTS],
    "return_inspection": [MANAGER, STOCK],
    "return_without_invoice": [MANAGER],
    "return_refund": [MANAGER, STOCK],
    "return_disbursement": [ACCOUNTS],
    "device_replacement": [MANAGER],
    "sync_conflict": [MANAGER],
}


def _effective_roles():
    from .policy import config

    configured = config().get("approvalRoles", {})
    return {
        k: [r for r in roles if r in configured.get(k, roles)]
        for k, roles in ROLES.items()
    }


def _log(actor, state, reason):
    return dict(
        actor=actor, state=state, reason=reason, at=str(frappe.utils.now_datetime())
    )


def request(kind, subject, reason, data, *, key=None):
    require(kind in ROLES and kind != "special_order" and isinstance(data, dict))
    user = frappe.session.user
    require(user and user != "Guest")
    key = text(key or str(uuid4()))
    subject = text(subject)
    reason = text(reason, 1000)
    # Compare canonical JSON: Python treats True and 1 as equal.
    encoded = frappe.as_json(item_codes.normalize(data))
    if frappe.db.get_value(DT, key, for_update=True):
        prev = frappe.get_doc(DT, key, for_update=True)
        require(
            (
                prev.requester,
                prev.kind,
                prev.subject,
                prev.reason,
                frappe.as_json(item_codes.normalize(json.loads(prev.data))),
            )
            == (user, kind, subject, reason, encoded),
            "Approval reference already in use",
        )
        return prev.name
    doc = insert(
        DT,
        request_id=key,
        kind=kind,
        subject=subject,
        reason=reason,
        requester=user,
        state="Pending",
        data=encoded,
        history=frappe.as_json([_log(user, "Pending", reason)]),
    )
    # Persisted inbox is authoritative. This message contains no customer or document details.
    for role in _effective_roles()[kind]:
        frappe.publish_realtime(
            "field_approval",
            {"state": "Pending"},
            room=f"role:{role}",
            after_commit=True,
        )
    return doc.name


def _field_approvals():
    """Resolve subjects by kind before paging. Refunds have their own request ID."""
    approval = frappe.qb.DocType(DT)
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    receipt = frappe.qb.DocType("Cheque Register")
    web = website_customers()
    events = frappe.qb.from_(tx).select(tx.name).where(tx.customer.isin(web))
    cheques = frappe.qb.from_(receipt).select(receipt.name).where(receipt.customer.isin(web))
    customer_kinds = [
        "customer_change", "shared_customer", "duplicate_customer", "out_of_route",
        "discount", "overdue",
    ]
    return (
        frappe.qb.from_(approval)
        .where(approval.kind.notin(customer_kinds) | approval.subject.notin(web))
        .where(approval.name.notin(events))
        .where((approval.kind != "return_disbursement") | approval.subject.notin(events))
        .where((approval.kind != "bounced_cheque") | approval.subject.notin(cheques))
    )


def _check_approval(row):
    approval = frappe.qb.DocType(DT)
    if not _field_approvals().where(approval.name == row.name).select(approval.name).run():
        raise frappe.PermissionError


def notices(user):
    approval = frappe.qb.DocType(DT)
    return [
        dict(
            id=r.name,
            kind=r.kind,
            state=r.state,
            **({"result": r.result or ""} if r.kind == "vehicle_load" else {}),
            reason=r.resolution or "",
            at=str(r.modified),
        )
        for r in (
            _field_approvals()
            .where(approval.requester == user)
            .select("name", "kind", "state", "resolution", "result", "modified")
            .orderby(approval.modified, order=frappe.qb.desc)
            .limit(40)
            .run(as_dict=True)
        )
    ]


@frappe.whitelist(methods=["GET", "POST"])
def approval_inbox(status: str = "Pending", start: int = 0):
    user = authorized(MANAGER, ACCOUNTS, STOCK)
    from .access import integer

    require(status in ("Pending", "Approved", "Rejected"))
    integer(start, 0, 1000000)
    allowed = _effective_roles()
    roles = set(frappe.get_roles(user))
    if user == "Administrator" or (
        frappe.conf.field_sales_pilot and "System Manager" in roles
    ):
        roles.update([MANAGER, ACCOUNTS, STOCK])
    elif not frappe.conf.field_sales_pilot and roles.intersection(
        {MANAGER, "Sales Manager"}
    ):
        roles = {MANAGER}
    kinds = [k for k, rs in allowed.items() if roles.intersection(rs)]
    approval = frappe.qb.DocType(DT)
    rows = (
        _field_approvals()
        .where(approval.kind.isin(kinds) & (approval.state == status))
        .select("name", "kind", "subject", "requester", "reason", "creation",
                "state", "history", "result", "data")
        .orderby(approval.creation, approval.name)
        .offset(start)
        .limit(51)
        .run(as_dict=True)
        if kinds
        else []
    )
    return dict(
        more=len(rows) > 50,
        rows=[
            dict(
                id=r.name,
                kind=r.kind,
                subject=r.subject,
                requester=r.requester,
                reason=r.reason,
                submitted=str(r.creation),
                roles=allowed[r.kind],
                state=r.state,
                history=json.loads(r.history),
                result=r.result or "",
                summary=_summary(r),
                evidence=r.kind
                in (
                    "duplicate_customer",
                    "return_inspection",
                    "return_without_invoice",
                    "return_refund",
                ),
                canDecide=r.requester != user
                and status == "Pending"
                and not (
                    r.kind == "stock_discrepancy"
                    and not json.loads(r.data).get("opening")
                    and not frappe.conf.field_sales_pilot
                    and user != "Administrator"
                ),
            )
            for r in rows[:50]
        ],
    )


def _summary(row):
    # Never expose the full request. It can contain confidential evidence or device metadata.
    data = json.loads(row.data)
    if row.kind == "vehicle_load":
        lines = ", ".join(f"{i['sku']} × {i['qty']}" for i in data["lines"])
        return f"{data['source']} → {data['destination']} · {lines}"
    if row.kind == "stock_transfer":
        return (
            f"{data['source']} → {data['destination']} · {data['sku']} × {data['qty']}"
        )
    if row.kind == "stock_discrepancy":
        return ", ".join(
            f"{sku} {delta:+d}" for sku, delta in data.get("variance", {}).items()
        )
    if row.kind == "duplicate_customer":
        from .field_requests import masked_identity

        masked = masked_identity(row.subject)
        return " · ".join(f"{k.upper()} {v}" for k, v in masked.items() if v)
    return ""


@frappe.whitelist(methods=["POST"])
def approval_evidence(id: str):
    import base64

    authorized(MANAGER, STOCK)
    row = frappe.get_doc(DT, text(id))
    authorized(*_effective_roles()[row.kind])
    _check_approval(row)
    if row.kind == "duplicate_customer":
        dt, name, label = "Field Route Stop", json.loads(row.data)["stop"], "shop"
    else:
        require(
            row.kind in ("return_inspection", "return_without_invoice", "return_refund")
        )
        dt, name, label = "Mobile Sync Transaction", row.subject, "return"
    file = frappe.db.get_value(
        "File",
        dict(
            attached_to_doctype=dt,
            attached_to_name=name,
            is_private=1,
            file_name=f"{label}-{name}.jpg",
        ),
    )
    if not file:
        return {"photo": None}
    content = frappe.get_doc("File", file).get_content()
    return {"photo": "data:image/jpeg;base64," + base64.b64encode(content).decode()}


def _execute(row, approved, reason):
    if row.kind in ("device_replacement", "sync_conflict"):
        from .recovery import decide
    elif row.kind.startswith("return_"):
        from .returns import decide
    elif row.kind == "bounced_cheque":
        from .payments import decide
    elif row.kind in (
        "discount",
        "overdue",
        "special_order",
        "cancel_invoice",
        "cancel_order",
    ):
        from .sales_approval import decide
    elif row.kind in ("vehicle_load", "stock_transfer", "stock_discrepancy", "cash_handover"):
        from .stock import decide
    else:
        from .field_requests import decide
    return decide(row, approved, reason)


@frappe.whitelist(methods=["POST"])
def decide_request(id: str, decision: str, reason: str = ""):
    user = authorized(MANAGER, ACCOUNTS, STOCK)
    require(decision in ("Approved", "Rejected"))
    reason = text(reason, 500, decision == "Approved")
    row = frappe.get_doc(DT, text(id), for_update=True)
    authorized(*_effective_roles()[row.kind])
    _check_approval(row)
    if row.requester == user:
        raise frappe.PermissionError("A different officer must review this request.")
    if row.state != "Pending":
        require(
            row.state == decision
            and row.reviewer == user
            and (row.resolution or "") == reason,
            "Request already decided",
        )
        return dict(state=row.state, result=row.result or "")
    if decision == "Approved" and row.kind not in (
        "device_replacement",
        "sync_conflict",
    ):
        from .api.v1 import _posting_ready

        _posting_ready(configuration())
    result = _execute(row, decision == "Approved", reason)
    row.update(
        dict(
            state=decision,
            reviewer=user,
            resolution=reason,
            result=str(result or ""),
            history=frappe.as_json(
                [*json.loads(row.history), _log(user, decision, reason)]
            ),
        )
    )
    row.save(ignore_permissions=True)
    frappe.publish_realtime(
        "field_approval", {"state": decision}, user=row.requester, after_commit=True
    )
    return dict(state=row.state, result=row.result or "")
