"""One administrator approval for one saved ERPNext stock voucher transition."""

import hashlib
import hmac
import json
import secrets
import time

import frappe
from frappe import _

from . import stock_notice
from .access import ADMIN, login_host

_FORMS = ("Stock Entry", "Stock Reconciliation")
_STATUS = {"submit": 0, "cancel": 1}
_CODE_SECONDS = 600
_RESEND_SECONDS = 60
_MAX_TRIES = 5
_POST_SECONDS = 45


def _stop(message):
    frappe.throw(_(message), frappe.PermissionError)


def _recipient():
    admin = frappe.conf.get("newsis_erp_admin_user")
    if not admin or admin in ("Administrator", "Guest") or login_host(admin) != ADMIN:
        _stop("The inventory approver is unavailable. Contact the site administrator.")
    if frappe.get_cached_value("User", admin, "email") != admin:
        _stop("The inventory approver's email needs attention.")
    return admin


def _exempt_site():
    # Unconfigured, isolated training fixtures have no live approval mailbox.
    return not frappe.conf.get("newsis_erp_admin_user") and (
        frappe.conf.get("field_sales_pilot") or frappe.session.user == "Administrator"
    )


def _document(document_type, document_name, operation):
    if (
        document_type not in _FORMS
        or not isinstance(document_name, str)
        or not document_name
        or not isinstance(operation, str)
        or operation not in _STATUS
        or not frappe.session.user
        or frappe.session.user == "Guest"
    ):
        _stop("Invalid inventory approval request.")
    # The document row serializes issuance, attempts, resends and native posting.
    doc = frappe.get_doc(document_type, document_name, for_update=True)
    doc.check_permission("read")
    doc.check_permission(operation)
    if operation == "submit":
        doc.check_permission("write")
    if doc.docstatus != _STATUS[operation]:
        _stop("This stock document has already changed. Reload it.")
    return doc


def _digest(data):
    return hashlib.sha256(json.dumps(data, default=str, sort_keys=True).encode()).hexdigest()


def _intent(doc):
    """Compare the inbound form with its saved server copy before ERP recomputes costs."""
    fields = (
        "name",
        "company",
        "purpose",
        "stock_entry_type",
        "from_warehouse",
        "to_warehouse",
        "set_warehouse",
        "is_opening",
        "project",
        "expense_account",
        "cost_center",
        "work_order",
        "bom_no",
        "remarks",
        "amended_from",
    )
    row_fields = (
        "name",
        "item_code",
        "warehouse",
        "s_warehouse",
        "t_warehouse",
        "uom",
        "stock_uom",
        "item_name",
        "serial_no",
        "current_serial_no",
        "batch_no",
        "serial_and_batch_bundle",
        "current_serial_and_batch_bundle",
        "expense_account",
        "cost_center",
        "bom_no",
        "original_item",
        "project",
        "against_stock_entry",
        "ste_detail",
        "secondary_item_type",
    )
    amounts = (
        "qty",
        "conversion_factor",
        "transfer_qty",
        "current_qty",
        "use_serial_batch_fields",
        "reconcile_all_serial_batch",
        "basic_rate",
        "set_basic_rate_manually",
        "valuation_rate",
        "current_valuation_rate",
        "allow_zero_valuation_rate",
        "is_finished_item",
        "is_scrap_item",
    )
    posting = None
    if doc.get("set_posting_time"):
        posting = (
            str(doc.posting_date),
            str(frappe.utils.get_time(str(doc.posting_time or "00:00:00"))),
        )
    rows = [
        ([row.get(f) or "" for f in row_fields], [frappe.utils.flt(row.get(f)) for f in amounts])
        for row in doc.items
    ]
    switches = ("is_return", "from_bom", "fg_completed_qty", "add_to_transit", "apply_putaway_rule")
    return _digest(
        (
            [doc.get(f) or "" for f in fields],
            [frappe.utils.flt(doc.get(f)) for f in switches],
            posting,
            rows,
        )
    )


def _key(doc, operation):
    return "newsis:adjust:" + _digest([frappe.session.user, doc.doctype, doc.name, operation])


def _read(key):
    # A local cache hit must never resurrect a consumed or expired approval.
    return frappe.cache.get_value(key, expires=True, use_local_cache=False) or {}


def _store(key, record, ttl):
    frappe.cache.set_value(key, record, expires_in_sec=ttl)
    if _read(key) != record:
        _stop("Could not save the approval. Request another code.")


def _take(key):
    # All writers hold the voucher row lock. Redis DEL must also confirm the
    # single consumption, including if an expiry races with the database lock.
    record = _read(key)
    if record and frappe.cache.delete(frappe.cache.make_key(key)) == 1:
        return record
    return {}


def _bundles(doc):
    names = {
        row.get(field)
        for row in doc.items
        for field in ("serial_and_batch_bundle", "current_serial_and_batch_bundle")
        if row.get(field)
    }
    if not names:
        return []
    entry = frappe.qb.DocType("Serial and Batch Entry")
    return (
        frappe.qb.from_(entry)
        .select(entry.parent, entry.serial_no, entry.batch_no, entry.qty, entry.warehouse)
        .where(entry.parent.isin(sorted(names)))
        .orderby(entry.parent, entry.idx)
        .for_update()
        .run()
    )


def _binding(doc, operation, recipient, before, *, queued=False):
    # ERPNext saves reconciliations over 100 lines again before queueing. The
    # worker has no browser session, but must match the same user and exact rows.
    revision = None if queued else (frappe.session.sid, str(doc.modified))
    return _digest(
        [
            recipient,
            frappe.session.user,
            doc.doctype,
            doc.name,
            operation,
            revision,
            _intent(doc),
            _bundles(doc),
            [(k, str(v)) for k, v in before.items()],
        ]
    )


def _proof(reference, binding, password):
    key = frappe.conf.get("encryption_key")
    if not key:
        _stop("The inventory approval service is not configured.")
    return hmac.digest(key.encode(), f"{reference}:{binding}:{password}".encode(), "sha256").hex()


def _issue(doc, operation, recipient, before, resend=False):
    key = _key(doc, operation)
    bound = _binding(doc, operation, recipient, before)
    now = int(time.time())
    existing = _read(key)
    age = now - existing.get("issued", 0)
    if (
        existing.get("binding") == bound
        and existing.get("tries")
        and not resend
        and age < _CODE_SECONDS
    ):
        return {"required": True, "reference": existing["reference"], "sent": False}
    if age < _RESEND_SECONDS:
        _stop("Wait one minute after the last request before requesting another code.")
    # Bound the number of emails even if a requester keeps creating new drafts.
    rate = frappe.cache.make_key(
        "newsis:adjust:rate:" + _digest([frappe.session.user, now // 3600])
    )
    requests = frappe.cache.incr(rate)
    if requests == 1:
        frappe.cache.expire(rate, 3600)
    if requests > 20:
        _stop("Too many stock approvals requested. Try again next hour.")
    reference = secrets.token_hex(6).upper()
    password = f"{secrets.randbelow(1_000_000):06d}"
    record = {
        "issued": now,
        "binding": bound,
        "reference": reference,
        "tries": _MAX_TRIES,
        "proof": _proof(reference, bound, password),
    }
    proposed = stock_notice.projection(doc, operation, before)
    body = stock_notice.message(doc, operation, before, proposed, reference, approval=True)
    frappe.cache.delete(frappe.cache.make_key(key), frappe.cache.make_key(key + ":post"))
    stock_notice.send_code(recipient, body, password)
    _store(key, record, _CODE_SECONDS)
    return {"required": True, "reference": reference, "sent": True}


@frappe.whitelist(methods=["POST"])
def request_code(document_type: str, document_name: str, operation: str, resend: int = 0):
    doc = _document(document_type, document_name, operation)
    if _exempt_site():
        return {"required": False}
    recipient = _recipient()
    if frappe.session.user in ("Administrator", recipient):
        return {"required": False}
    before = stock_notice.balances(stock_notice.movements(doc, operation))
    return _issue(doc, operation, recipient, before, bool(resend))


@frappe.whitelist(methods=["POST"])
def verify_code(document_type: str, document_name: str, operation: str, password: str):
    frappe.form_dict.pop("password", None)
    doc = _document(document_type, document_name, operation)
    key = _key(doc, operation)
    record = _take(key)
    remaining = record.get("issued", 0) + _CODE_SECONDS - int(time.time())
    if remaining <= 0 or not record.get("tries"):
        _stop("This code is expired or used. Request a new one.")
    before = stock_notice.balances(stock_notice.movements(doc, operation))
    recipient = _recipient()
    bound = _binding(doc, operation, recipient, before)
    if record["binding"] != bound:
        _stop("The document, session or stock changed. Reload and request a new code.")
    proof = _proof(record["reference"], bound, password)
    if not hmac.compare_digest(record["proof"], proof):
        record["tries"] -= 1
        # Redis attempts survive the failed HTTP transaction's database rollback.
        _store(key, record, remaining)
        if not record["tries"]:
            _stop("Attempt limit reached. Request a new code.")
        _stop("The approval code is incorrect.")
    grant = {"binding": bound, "reference": record["reference"]}
    lifetime = min(remaining, _POST_SECONDS)
    if doc.doctype == "Stock Reconciliation" and len(doc.items) > 100:
        grant["queued"] = _binding(doc, operation, recipient, before, queued=True)
        lifetime = remaining
    _store(key + ":post", grant, lifetime)
    return {"approved": True}


def _internal_transfer(doc, operation):
    # Only the exact Python object constructed by the vehicle allocation service.
    return (
        operation == "submit"
        and doc.doctype == "Stock Entry"
        and doc.stock_entry_type == "Material Transfer"
        and frappe.flags.get("newsis_vehicle_transfer") is doc
    )


def before_adjustment(doc, method):
    operation = "cancel" if method == "before_cancel" else "submit"
    if method == "before_validate" and doc._action != "submit":
        return
    if _exempt_site() or _internal_transfer(doc, operation):
        return
    recipient = _recipient()
    changes = stock_notice.movements(doc, operation)
    reference = "Direct administrator action"
    if frappe.session.user in ("Administrator", recipient):
        before = stock_notice.balances(changes, lock=True)
    else:
        saved = doc.get_doc_before_save()
        if not saved or saved.docstatus != _STATUS[operation] or _intent(saved) != _intent(doc):
            _stop("Save the exact stock change as a draft before requesting approval.")
        saved.check_permission("read")
        saved.check_permission(operation)
        key = _key(saved, operation)
        grant = _take(key + ":post")
        if not grant:
            # Do not hold warehouse balance locks during a call to the mail relay.
            _issue(saved, operation, recipient, stock_notice.balances(changes))
            _stop(
                "Administrator approval required. Check the code with your administrator and try again."
            )
        before = stock_notice.balances(changes, lock=True)
        job = getattr(frappe.local, "job", None)
        queued = bool(
            job and job.method == "frappe.model.document.execute_action" and "queued" in grant
        )
        if grant["queued" if queued else "binding"] != _binding(
            saved, operation, recipient, before, queued=queued
        ):
            _stop("Stock or document changed after approval. Reload and request a new code.")
        reference = grant["reference"]
    # Never use doc.flags or any payload field as proof of authorization.
    frappe.flags.setdefault("newsis_adjustments", {})[id(doc)] = (
        doc,
        operation,
        before,
        recipient,
        reference,
    )


def after_adjustment(doc, method):
    operation = "cancel" if method == "on_cancel" else "submit"
    if _exempt_site() or _internal_transfer(doc, operation):
        return
    record = frappe.flags.get("newsis_adjustments", {}).pop(id(doc), None)
    if not record or record[0] is not doc or record[1] != operation:
        _stop("No verified inventory approval. The change was stopped.")
    _, _, before, recipient, reference = record
    if set(before) != set(stock_notice.movements(doc, operation)):
        _stop("The stock items or warehouses changed during posting. Review and try again.")
    after = stock_notice.balances(before, lock=True)
    body = stock_notice.message(doc, operation, before, after, reference)
    stock_notice.queue_receipt(doc, recipient, body)
