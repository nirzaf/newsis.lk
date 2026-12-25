"""Server-side authorization and human review. No decision tool exists."""

import re
import secrets
import time

from . import catalog
from .erp import Denied, require
from .policy import ADMIN, APPLY, PRICE, STATUS, STOCK, TOOLS
from .store import utc

TTL = 30 * 60


def description(ref, args, expires):
    if "new_cents" in args:
        effect = (
            f"Change general RETAIL for {args['sku']} per Pcs from LKR "
            f"{args['expected_cents'] / 100:.2f} to LKR {args['new_cents'] / 100:.2f}."
        )
    else:
        effect = (
            f"Create a stock reconciliation DRAFT for {args['sku']} in {args['warehouse']} "
            f"from {args['expected_qty']} to {args['counted_qty']} Pcs. No submission."
        )
    return (
        f"NEWSIS Codex request {ref}. {effect} Reason supplied by requester: "
        f"[{args['reason']}]. Expires {utc(expires)}. "
        f"As the assigned administrator, leave this ToDo open and add one comment: "
        f"APPROVE {ref} or REJECT {ref} followed by a reason. No OTP or credentials."
    )


def decision(erp, request):
    """Only accept a fresh signed-in review on the unchanged original ToDo."""
    ref = request["id"]
    todo = erp.get("ToDo", request["todo"])
    if (
        todo["owner"] != erp.actor
        or todo["allocated_to"] != erp.approver
        or todo.get("assigned_by") != erp.actor
        or todo["status"] != "Open"
        or todo["modified"] != request["todo_version"]
        or todo["description"] != description(ref, request["snapshot"]["args"], request["expires"])
    ):
        return "invalidated"
    comments = erp.rows(
        "Comment",
        "owner modified_by comment_email creation modified content",
        {
            "reference_doctype": "ToDo",
            "reference_name": todo["name"],
            "comment_type": "Comment",
            "owner": erp.approver,
        },
        21,
    )
    require(len(comments) < 21, "review_in_erp")
    approvals = 0
    for comment in comments:
        if (
            comment["owner"] != erp.approver
            or comment["modified_by"] != erp.approver
            or comment["comment_email"] != erp.approver
            or comment["creation"] < todo["creation"]
            or comment["creation"] != comment["modified"]
        ):
            return "invalidated"
        # Accept only plain text and Desk's ordinary rich-text paragraph wrappers.
        content = re.sub(
            r'</?p>|<br\s*/?>|<div class="ql-editor read-mode">|</div>', "", comment["content"]
        ).strip()
        if content == f"APPROVE {ref}":
            approvals += 1
        elif content == f"REJECT {ref}" or content.startswith(f"REJECT {ref} "):
            return "rejected"
        else:
            return "invalidated"
    return "approved" if approvals == 1 else "invalidated" if approvals else "pending"


def receipt(row, state=None):
    return {
        "request_id": row["id"],
        "operation": row["operation"],
        "state": state or row["state"],
        "expires_utc": utc(row["expires"]),
        "review_todo": row["todo"],
        "reviewer": row["reviewer"],
        "document": row["result"],
        "change": {k: v for k, v in row["snapshot"]["args"].items() if k != "reason"},
        "draft_only": row["operation"] == STOCK,
    }


class Service:
    def __init__(self, erp, journal):
        self.erp = erp
        self.log = journal

    def handle(self, name, args):
        # Never log unvalidated strings, exceptions, credentials or ERP response bodies.
        tool = name if name in TOOLS else "unknown"
        ref = None
        actor = self.erp.actor
        try:
            self.log.audit(actor, tool, "started")
            require(tool in TOOLS, "unknown_tool")
            spec = TOOLS[tool]
            spec.check(args)
            ref = args.get("request_id")
            roles = self.erp.roles()
            spec.authorize(roles)
            data = self._dispatch(tool, args, roles)
            outcome = "ok"
            if tool in (PRICE, STOCK, STATUS, APPLY):
                ref = data["request_id"]
                outcome = data["state"]
            self.log.audit(actor, tool, outcome, ref)
            if outcome == "uncertain":
                return {"ok": False, "error": "outcome_uncertain_check_erp", "data": data}
            return {"ok": True, "data": data}
        except Denied as e:
            error = str(e)
        except Exception:
            error = "service_unavailable"
        try:
            self.log.audit(actor, tool, error, ref)
        except Exception:
            error = "audit_unavailable"
        return {"ok": False, "error": error}

    def _dispatch(self, name, args, roles):
        if name == "connection_status":
            return {
                "account": self.erp.actor,
                "approver": self.erp.approver,
                "roles": sorted(roles & set.union(*(s.roles for s in TOOLS.values()))),
                "tools": sorted(k for k, t in TOOLS.items() if roles & t.roles),
                "approval_minutes": TTL // 60,
                "inventory_submission": False,
            }
        if name == "audit_history":
            return self.log.recent(args.get("limit", 20))
        if name in (PRICE, STOCK):
            self._reviewer()
            snap = catalog.snapshot(self.erp, args)
            return self._propose(name, snap)
        if name in (STATUS, APPLY):
            return self._review(args["request_id"], roles, name == APPLY)
        return catalog.read(self.erp, name, args)

    def _reviewer(self):
        require(
            self.erp.approver != self.erp.actor and bool(self.erp.roles(reviewer=True) & ADMIN),
            "independent_admin_required",
        )

    def _load(self, ref):
        return self.log.load(ref, self.erp.actor, self.erp.approver)

    def _propose(self, name, snap):
        ref = secrets.token_hex(12)
        expires = int(time.time()) + TTL
        actor = self.erp.actor
        existing = self.log.begin(
            ref, actor, name, snap["record"], snap, self.erp.approver, expires
        )
        if existing != ref:
            return receipt(self._load(existing))
        body = description(ref, snap["args"], expires)
        try:
            self.log.audit(actor, name, "creating", ref)
            doc = self.erp.insert(
                {
                    "doctype": "ToDo",
                    "description": body,
                    "status": "Open",
                    "allocated_to": self.erp.approver,
                    "assigned_by": actor,
                    "priority": "High",
                }
            )
            require(
                doc["description"] == body
                and doc["owner"] == actor
                and doc["allocated_to"] == self.erp.approver
                and doc["assigned_by"] == actor,
                "review_task_mismatch",
            )
            self.log.move(ref, "creating", "pending", todo=doc["name"], version=doc["modified"])
        except Exception:
            self.log.move(ref, "creating", "uncertain")
        return receipt(self._load(ref))

    def _review(self, ref, roles, execute):
        row = self._load(ref)
        TOOLS[row["operation"]].authorize(roles)
        if row["state"] != "pending":
            return receipt(row)
        if time.time() >= row["expires"]:
            self.log.move(ref, "pending", "expired")
            return receipt(row, "expired")
        self._reviewer()
        state = decision(self.erp, row)
        if state in ("rejected", "invalidated"):
            self.log.move(ref, "pending", state)
            return receipt(row, state)
        if state == "pending":
            require(not execute, "awaiting_independent_approval")
            return receipt(row)
        if not execute:
            return receipt(row, "approved")
        snap = row["snapshot"]
        require(catalog.snapshot(self.erp, snap["args"]) == snap, "target_changed_request_again")
        self.log.audit(self.erp.approver, row["operation"], "approved", ref)
        self.log.move(ref, "pending", "executing")
        try:
            result = catalog.apply(self.erp, snap)
            self.log.move(ref, "executing", "applied", result=result)
        except Exception:
            # A failed response does not prove ERPNext rolled back the write.
            self.log.move(ref, "executing", "uncertain")
        return receipt(self._load(ref))
