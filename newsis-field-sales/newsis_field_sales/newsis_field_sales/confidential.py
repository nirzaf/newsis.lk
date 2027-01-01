"""Dedicated receivables workspace. All raw ERP access stays outside this role.

The site's operator supplies a reviewed per-actor scope; no default customer or
account access is inferred. Access is disabled until separately provisioned.
"""

import json
from decimal import Decimal, InvalidOperation
from datetime import datetime, timezone
from functools import wraps
from contextlib import contextmanager
from uuid import UUID

import frappe
from frappe.utils import today

ROLE = "NEWSIS Customer Sales & Receivables"
PROFILE = "NEWSIS Sales & Receivables - No Cost"
JOURNAL = "Confidential Sales Request"
CONFIG = "newsis_confidential_sales"
POSTING_ROLE = "NEWSIS Confidential Posting Service"
PAGE = "/confidential-sales"
API = "/api/method/newsis_field_sales.confidential."
GET = ("workspace", "receivables", "history", "open_request", "printable")
POST = ("save_draft", "submit_draft", "prepare_receivables")
BASE_ROLES = {ROLE, "Prepared Report User", "All", "Desk User", "Guest"}
POSTING_ROLES = {
    POSTING_ROLE,
    "Accounts User",
    "Sales User",
    "Stock User",
    "All",
    "Desk User",
    "Guest",
}


class ScopeDenied(frappe.PermissionError):
    pass


class RetryConflict(frappe.ValidationError):
    http_status_code = 409


def fail():
    raise ScopeDenied(
        "Access denied or the confidential sales workspace is not configured."
    )


def invalid():
    raise frappe.ValidationError(
        "Check the requested customer, item, amount or current draft. Nothing was posted."
    )


def config_entry(user):
    config = frappe.conf.get(CONFIG)
    return config.get(user) if isinstance(config, dict) else None


def restricted(user):
    # Administrator has every role implicitly. Never intercept ordinary administrators.
    return bool(
        user
        and user not in ("Guest", "Administrator")
        and (ROLE in frappe.get_roles(user) or config_entry(user) is not None)
    )


def request_guard():
    """Enforced after Frappe identifies the HTTP actor, including API-token auth."""
    user = frappe.session.user
    if user not in ("Guest", "Administrator") and POSTING_ROLE in frappe.get_roles(
        user
    ):
        fail()
    if not restricted(user):
        return
    frappe.flags.confidential_response = True
    req = frappe.local.request
    if not req:
        return
    path, method = req.path, req.method
    # Legacy cmd dispatch has priority over URL dispatch in Frappe.
    if frappe.form_dict.get("cmd"):
        req.environ["HTTP_ACCEPT"] = "application/json"
        fail()
    if path == "/api/method/login" and method == "POST":
        frappe.local.response["home_page"] = PAGE
        return
    if path == "/api/method/logout" and method == "POST":
        return
    if path == PAGE and method == "GET":
        return
    if path.startswith(API) and (
        (method == "GET" and path[len(API) :] in GET)
        or (method == "POST" and path[len(API) :] in POST)
    ):
        return
    if path in ("/", "/login", "/newsis", "/desk", "/app", "/apps") and method == "GET":
        # Keep the standard login destination usable, but do not run native Desk.
        frappe.flags.confidential_redirect = True
    req.environ["HTTP_ACCEPT"] = "application/json"
    fail()


def after_response(request, response):
    if not frappe.flags.get("confidential_response"):
        return
    response.headers["Cache-Control"] = "private, no-store"
    if frappe.flags.get("confidential_redirect"):
        response.status_code = 303
        response.headers["Location"] = PAGE
        response.set_data(b"")
    elif response.status_code == 409:
        response.set_data(
            json.dumps({"error": "Busy. Retry the same request.", "retry": True})
        )
        response.content_type = "application/json"
    elif response.status_code >= 400:
        # Do not serialize Frappe exceptions, messages, or internal ERP document data.
        response.set_data(
            json.dumps(
                {"error": "Request rejected. Review the form or ask your manager."}
            )
        )
        response.content_type = "application/json"


def scope():
    user = frappe.session.user
    roles = set(frappe.get_roles(user))
    cfg = config_entry(user)
    if (
        user in ("Guest", "Administrator")
        or not frappe.db.get_value("User", user, "enabled")
        or ROLE not in roles
        or roles - BASE_ROLES
        or not isinstance(cfg, dict)
        or set(cfg)
        != {
            "company",
            "warehouse",
            "price_list",
            "customers",
            "payment_modes",
            "posting_user",
            "expires_at",
        }
    ):
        fail()
    try:
        deadline = datetime.fromisoformat(cfg["expires_at"])
        if deadline.tzinfo is None or deadline <= datetime.now(timezone.utc):
            fail()
    except (TypeError, ValueError):
        fail()
    if not all(
        isinstance(cfg[k], str) and cfg[k]
        for k in ("company", "warehouse", "price_list")
    ):
        fail()
    if (
        not isinstance(cfg["customers"], list)
        or not 0 < len(cfg["customers"]) <= 1000
        or not isinstance(cfg["payment_modes"], dict)
        or not 0 < len(cfg["payment_modes"]) <= 20
    ):
        fail()
    if any(
        not isinstance(x, str) or not x or len(x) > 140 for x in cfg["customers"]
    ) or any(
        not isinstance(k, str) or not isinstance(v, str) or not k or not v
        for k, v in cfg["payment_modes"].items()
    ):
        fail()
    if (
        not frappe.db.exists(
            "Company", {"name": cfg["company"], "default_currency": "LKR"}
        )
        or not frappe.db.exists(
            "Warehouse",
            {
                "name": cfg["warehouse"],
                "company": cfg["company"],
                "disabled": 0,
                "is_group": 0,
            },
        )
        or not frappe.db.exists(
            "Price List",
            {"name": cfg["price_list"], "currency": "LKR", "selling": 1, "enabled": 1},
        )
        or not frappe.db.table_exists(JOURNAL)
    ):
        fail()
    posting = cfg["posting_user"]
    if (
        not isinstance(posting, str)
        or not posting
        or posting in (user, "Administrator", "Guest")
        or frappe.db.get_value("User", posting, "enabled") != 0
        or POSTING_ROLE not in frappe.get_roles(posting)
        or set(frappe.get_roles(posting)) - POSTING_ROLES
    ):
        fail()
    return user, cfg


@contextmanager
def posting_authority(cfg):
    """Only the two concretely built vouchers enter the disabled internal identity."""
    # v16 set_user resets the session ID/data and several request caches.
    # Restore those originals, not just the user name; the browser's real
    # authenticated session and CSRF token must not be modified.
    session = frappe.local.session
    original = session.copy()
    names = (
        "cache",
        "form_dict",
        "jenv_restricted",
        "jenv_unrestricted",
        "role_permissions",
        "new_doc_templates",
        "user_perms",
    )
    missing = object()
    saved = {name: getattr(frappe.local, name, missing) for name in names}
    frappe.set_user(cfg["posting_user"])
    try:
        yield
    finally:
        session.clear()
        session.update(original)
        frappe.local.session = session
        for name, value in saved.items():
            if value is missing:
                if hasattr(frappe.local, name):
                    delattr(frappe.local, name)
            else:
                setattr(frappe.local, name, value)


def rollback_command():
    try:
        frappe.db.rollback(save_point="confidential_command")
    except Exception:
        # MariaDB may already have released savepoints after a deadlock.
        # Abort the entire restricted HTTP operation; never commit partial work.
        frappe.db.rollback()


def protected(fn):
    """Suppress unexpected native errors (costs/ledger paths), roll back on failure."""

    @wraps(fn)
    def wrapped(*args, **kwargs):
        frappe.db.savepoint("confidential_command")
        try:
            return fn(*args, **kwargs)
        except ScopeDenied:
            rollback_command()
            frappe.clear_messages()
            fail()
        except frappe.ValidationError:
            rollback_command()
            frappe.clear_messages()
            # All errors from native controllers are potentially confidential.
            invalid()
        except Exception as exc:
            rollback_command()
            if (
                isinstance(exc, frappe.QueryDeadlockError)
                or type(exc).__name__ == "QueryTimeoutError"
            ):
                frappe.clear_messages()
                raise RetryConflict("Request busy. Retry the same request.") from None
            frappe.logger("confidential_sales").error(
                "Internal rejection %s (%s)", fn.__name__, type(exc).__name__
            )
            frappe.clear_messages()
            invalid()
        finally:
            frappe.clear_messages()

    return wrapped


def key(value):
    try:
        if str(UUID(value)) == value:
            return value
    except (ValueError, TypeError, AttributeError):
        pass
    invalid()


def integer(value, low=0, high=100000000):
    if type(value) is not int or not low <= value <= high:
        invalid()
    return value


def text(value):
    if (
        not isinstance(value, str)
        or not value.strip()
        or len(value) > 140
        or "\0" in value
    ):
        invalid()
    return value.strip()


def cents(value):
    try:
        n = Decimal(str(value))
        if not n.is_finite():
            invalid()
        return int((n * 100).quantize(Decimal("1")))
    except (InvalidOperation, TypeError, ValueError):
        invalid()


def cash(value):
    return integer(value, 1, 10**11) / 100


def customer(cfg, value, lock=False):
    cid = text(value)
    if cid not in cfg["customers"]:
        fail()
    row = frappe.db.get_value(
        "Customer", cid, ["customer_name", "disabled"], as_dict=True, for_update=lock
    )
    if not row or row.disabled:
        fail()
    return cid


def invoice_rows(cfg, cid):
    rows = frappe.get_all(
        "Sales Invoice",
        filters={
            "company": cfg["company"],
            "customer": cid,
            "docstatus": 1,
            "currency": "LKR",
            "is_return": 0,
            "outstanding_amount": [">", 0],
        },
        fields=[
            "name",
            "posting_date",
            "due_date",
            "grand_total",
            "outstanding_amount",
        ],
        order_by="posting_date asc, name asc",
        limit=1001,
    )
    if len(rows) > 1000:
        invalid()  # Never present an incomplete receivables snapshot.
    return rows


def receivable_view(cfg, cid):
    return [
        dict(
            invoice=r.name,
            date=str(r.posting_date),
            due=str(r.due_date),
            amount=cents(r.grand_total),
            outstanding=cents(r.outstanding_amount),
        )
        for r in invoice_rows(cfg, cid)
    ]


def quote_rate(cfg, sku):
    # Explicit positive selling price; never use valuation or last purchase fallback.
    item = frappe.db.get_value(
        "Item",
        sku,
        [
            "item_name",
            "stock_uom",
            "is_sales_item",
            "disabled",
            "has_batch_no",
            "has_serial_no",
            "is_stock_item",
        ],
        as_dict=True,
    )
    if (
        not item
        or item.disabled
        or not item.is_sales_item
        or item.has_batch_no
        or item.has_serial_no
    ):
        invalid()
    # Limit the approved interface to unconditional current stock-unit selling prices.
    hits = frappe.get_all(
        "Item Price",
        filters={
            "item_code": sku,
            "price_list": cfg["price_list"],
            "selling": 1,
            "uom": item.stock_uom,
            "currency": "LKR",
            "customer": ["is", "not set"],
            "supplier": ["is", "not set"],
        },
        fields=["price_list_rate", "valid_from", "valid_upto"],
        limit=100,
    )
    rows = [
        r
        for r in hits
        if (not r.valid_from or str(r.valid_from) <= today())
        and (not r.valid_upto or str(r.valid_upto) >= today())
    ]
    if len(rows) != 1 or cents(rows[0].price_list_rate) <= 0:
        invalid()
    return item, cents(rows[0].price_list_rate)


def normalize(cfg, kind, payload):
    if not isinstance(payload, dict):
        invalid()
    if kind == "Invoice" and set(payload) == {"customer", "lines"}:
        cid = customer(cfg, payload["customer"])
        lines = payload["lines"]
        if not isinstance(lines, list) or not 1 <= len(lines) <= 50:
            invalid()
        result, seen = [], set()
        for row in lines:
            if not isinstance(row, dict) or set(row) != {"sku", "qty"}:
                invalid()
            sku, qty = text(row["sku"]), integer(row["qty"], 1, 10000)
            if sku in seen:
                invalid()
            seen.add(sku)
            quote_rate(cfg, sku)
            result.append(dict(sku=sku, qty=qty))
        return dict(customer=cid, lines=result)
    if kind == "Receipt" and set(payload) == {
        "customer",
        "mode",
        "reference",
        "allocations",
    }:
        cid = customer(cfg, payload["customer"])
        mode = text(payload["mode"])
        if mode not in cfg["payment_modes"]:
            fail()
        rows = payload["allocations"]
        if not isinstance(rows, list) or not 1 <= len(rows) <= 50:
            invalid()
        seen, allocations = set(), []
        for row in rows:
            if not isinstance(row, dict) or set(row) != {"invoice", "amount"}:
                invalid()
            inv, amount = text(row["invoice"]), integer(row["amount"], 1, 10**11)
            if inv in seen:
                invalid()
            seen.add(inv)
            allocations.append(dict(invoice=inv, amount=amount))
        return dict(
            customer=cid,
            mode=mode,
            reference=text(payload["reference"]),
            allocations=allocations,
        )
    invalid()


def build_invoice(cfg, payload):
    doc = frappe.get_doc(
        doctype="Sales Invoice",
        company=cfg["company"],
        customer=payload["customer"],
        posting_date=today(),
        currency="LKR",
        selling_price_list=cfg["price_list"],
        price_list_currency="LKR",
        plc_conversion_rate=1,
        conversion_rate=1,
        set_warehouse=cfg["warehouse"],
        update_stock=1,
    )
    for row in payload["lines"]:
        item, rate = quote_rate(cfg, row["sku"])
        doc.append(
            "items",
            {
                "item_code": row["sku"],
                "qty": row["qty"],
                "uom": item.stock_uom,
                "stock_uom": item.stock_uom,
                "conversion_factor": 1,
                "warehouse": cfg["warehouse"],
                "price_list_rate": rate / 100,
                "rate": rate / 100,
            },
        )
    doc.set_missing_values()
    # Match ERPNext AccountsController.validate's native order. Its tax
    # population is also required for a template attached only to an item.
    # Do not construct tax rows or override tax/rounding settings ourselves.
    doc.set_taxes_and_charges()
    doc.calculate_taxes_and_totals()
    if (
        any(cents(i.rate) <= 0 or cents(i.price_list_rate) <= 0 for i in doc.items)
        or cents(doc.rounded_total or doc.grand_total) <= 0
    ):
        invalid()
    return doc


def invoice_view(doc):
    # Explicit projection. Never serialize a Frappe document or child row.
    # ERPNext calculates outstanding from rounded_total or grand_total. The
    # safe displayed/printed amount must equal that effective native payable.
    before_rounding = cents(doc.grand_total)
    payable = cents(doc.rounded_total or doc.grand_total)
    return dict(
        customer=doc.customer,
        customer_name=doc.customer_name,
        date=str(doc.posting_date),
        amount=payable,
        before_rounding=before_rounding,
        rounding_adjustment=payable - before_rounding,
        net=cents(doc.net_total),
        taxes=cents(doc.total_taxes_and_charges),
        lines=[
            dict(
                sku=i.item_code,
                name=i.item_name,
                uom=i.uom,
                qty=i.qty,
                rate=cents(i.rate),
                amount=cents(i.amount),
            )
            for i in doc.items
        ],
    )


def build_receipt(cfg, payload, lock=False):
    customer(cfg, payload["customer"], lock=lock)
    mode, target = payload["mode"], cfg["payment_modes"][payload["mode"]]
    if (
        not frappe.db.exists(
            "Account",
            {
                "name": target,
                "company": cfg["company"],
                "disabled": 0,
                "is_group": 0,
                "account_type": ["in", ["Cash", "Bank"]],
                "account_currency": "LKR",
            },
        )
        or not frappe.db.exists(
            "Mode of Payment Account",
            {"parent": mode, "company": cfg["company"], "default_account": target},
        )
        or not frappe.db.exists("Mode of Payment", {"name": mode, "enabled": 1})
    ):
        fail()
    refs, source = [], None
    for row in sorted(payload["allocations"], key=lambda p: p["invoice"]):
        inv = frappe.db.get_value(
            "Sales Invoice",
            row["invoice"],
            [
                "name",
                "company",
                "customer",
                "docstatus",
                "currency",
                "outstanding_amount",
                "debit_to",
                "is_return",
                "payment_terms_template",
            ],
            as_dict=True,
            for_update=lock,
        )
        if (
            not inv
            or inv.company != cfg["company"]
            or inv.customer != payload["customer"]
            or inv.docstatus != 1
            or inv.is_return
            or inv.currency != "LKR"
            or cents(inv.outstanding_amount) < row["amount"]
            or (source and inv.debit_to != source)
        ):
            invalid()
        if inv.payment_terms_template and frappe.db.get_value(
            "Payment Terms Template",
            inv.payment_terms_template,
            "allocate_payment_based_on_payment_terms",
        ):
            invalid()  # This workspace does not invent allocations between payment terms.
        source = inv.debit_to
        refs.append(
            dict(
                reference_doctype="Sales Invoice",
                reference_name=inv.name,
                allocated_amount=cash(row["amount"]),
            )
        )
    if not frappe.db.exists(
        "Account",
        {
            "name": source,
            "company": cfg["company"],
            "account_type": "Receivable",
            "account_currency": "LKR",
            "disabled": 0,
            "is_group": 0,
        },
    ):
        fail()
    paid = sum(r["amount"] for r in payload["allocations"])
    doc = frappe.get_doc(
        doctype="Payment Entry",
        payment_type="Receive",
        company=cfg["company"],
        posting_date=today(),
        party_type="Customer",
        party=payload["customer"],
        mode_of_payment=mode,
        paid_from=source,
        paid_to=target,
        paid_from_account_currency="LKR",
        paid_to_account_currency="LKR",
        source_exchange_rate=1,
        target_exchange_rate=1,
        paid_amount=cash(paid),
        received_amount=cash(paid),
        reference_no=payload["reference"],
        reference_date=today(),
        references=refs,
    )
    doc.set_missing_values()
    return doc


def preview(cfg, kind, payload, lock=False):
    with posting_authority(cfg):
        if kind == "Invoice":
            return invoice_view(build_invoice(cfg, payload))
        build_receipt(cfg, payload, lock)
    return dict(
        customer=payload["customer"],
        date=today(),
        mode=payload["mode"],
        reference=payload["reference"],
        allocations=payload["allocations"],
        amount=sum(r["amount"] for r in payload["allocations"]),
    )


def get_request(user, cfg, request_id, lock=False):
    row = frappe.get_doc(JOURNAL, key(request_id), for_update=lock)
    if row.actor != user or row.company != cfg["company"]:
        fail()
    if row.customer:
        customer(cfg, row.customer)
    return row


def safe_record(row, lock=False):
    status = "Prepared" if row.kind == "Receivables Report" else "Draft"
    if row.voucher and row.kind in ("Invoice", "Receipt"):
        party = "customer" if row.kind == "Invoice" else "party"
        dt = "Sales Invoice" if row.kind == "Invoice" else "Payment Entry"
        current = frappe.db.get_value(
            dt,
            row.voucher,
            ["company", party, "docstatus"],
            as_dict=True,
            for_update=lock,
        )
        if (
            not current
            or current.company != row.company
            or current[party] != row.customer
        ):
            fail()
        status = {1: "Submitted", 2: "Cancelled"}.get(current.docstatus, "Unavailable")
    return dict(
        id=row.name,
        company=row.company,
        kind=row.kind,
        revision=row.revision,
        submitted=bool(row.submitted),
        voucher=row.voucher or None,
        status=status,
        view=json.loads(row.preview),
    )


@frappe.whitelist(methods=["GET"])
@protected
def workspace():
    _, cfg = scope()
    customers = frappe.get_all(
        "Customer",
        filters={"name": ["in", cfg["customers"]], "disabled": 0},
        fields=["name", "customer_name"],
        order_by="customer_name",
        limit=1000,
    )
    return dict(
        customers=[dict(id=r.name, name=r.customer_name) for r in customers],
        modes=sorted(cfg["payment_modes"]),
    )


@frappe.whitelist(methods=["GET"])
@protected
def receivables(customer_id: str):
    _, cfg = scope()
    return receivable_view(cfg, customer(cfg, customer_id))


@frappe.whitelist(methods=["GET"])
@protected
def history():
    user, cfg = scope()
    names = frappe.get_all(
        JOURNAL,
        filters={
            "actor": user,
            "company": cfg["company"],
            "customer": ["in", cfg["customers"]],
        },
        pluck="name",
        order_by="modified desc",
        limit=100,
    )
    return [safe_record(get_request(user, cfg, name)) for name in names]


@frappe.whitelist(methods=["GET"])
@protected
def open_request(request_id: str):
    user, cfg = scope()
    row = get_request(user, cfg, request_id)
    return dict(record=safe_record(row), payload=json.loads(row.payload))


@frappe.whitelist(methods=["GET"])
@protected
def printable(request_id: str):
    user, cfg = scope()
    row = get_request(user, cfg, request_id)
    if not row.submitted:
        invalid()
    result = safe_record(row)
    if result["status"] not in ("Prepared", "Submitted"):
        invalid()
    return result


@frappe.whitelist(methods=["POST"])
@protected
def save_draft(request_id: str, kind: str, revision: int, payload: dict):
    user, cfg = scope()
    key(request_id)
    integer(revision, 0, 1000000)
    new = normalize(cfg, kind, payload)
    # One stable lock for the actor, covering insert and updates.
    frappe.db.get_value("User", user, "name", for_update=True)
    view = preview(cfg, kind, new)
    if frappe.db.exists(JOURNAL, request_id):
        row = get_request(user, cfg, request_id, lock=True)
        if row.kind != kind or row.customer != new["customer"] or row.submitted:
            invalid()
        if (
            row.revision == revision + 1
            and json.loads(row.payload) == new
            and json.loads(row.preview) == view
        ):
            return safe_record(row)
        if row.revision != revision:
            invalid()
        row.update(
            dict(
                revision=revision + 1, payload=json.dumps(new), preview=json.dumps(view)
            )
        )
        row.save(ignore_permissions=True)
    else:
        if revision != 0:
            invalid()
        row = frappe.get_doc(
            doctype=JOURNAL,
            request_id=request_id,
            actor=user,
            company=cfg["company"],
            customer=new["customer"],
            kind=kind,
            revision=1,
            payload=json.dumps(new),
            preview=json.dumps(view),
        )
        row.insert(ignore_permissions=True)
    return safe_record(row)


@frappe.whitelist(methods=["POST"])
@protected
def submit_draft(request_id: str, revision: int):
    user, cfg = scope()
    row = get_request(user, cfg, request_id, lock=True)
    integer(revision, 1, 1000000)
    if row.revision != revision or row.kind not in ("Invoice", "Receipt"):
        invalid()
    if row.submitted:
        return safe_record(row, lock=True)
    payload = normalize(cfg, row.kind, json.loads(row.payload))
    customer(cfg, row.customer, lock=True)
    actual = preview(cfg, row.kind, payload, lock=True)
    if actual != json.loads(row.preview):
        invalid()
    with posting_authority(cfg):
        if row.kind == "Receipt" and frappe.db.exists(
            "Payment Entry",
            {
                "company": cfg["company"],
                "party_type": "Customer",
                "party": row.customer,
                "payment_type": "Receive",
                "mode_of_payment": payload["mode"],
                "reference_no": payload["reference"],
                "docstatus": ["!=", 2],
            },
        ):
            invalid()
        doc = (
            build_invoice(cfg, payload)
            if row.kind == "Invoice"
            else build_receipt(cfg, payload, lock=True)
        )
        doc.insert()
        # Frappe's normal validations and credit/stock/accounting rules apply. No credit bypass.
        if row.kind == "Invoice" and invoice_view(doc) != actual:
            invalid()
        if row.kind == "Receipt" and (
            cents(doc.paid_amount) != actual["amount"]
            or cents(doc.unallocated_amount)
            or doc.deductions
        ):
            invalid()
        doc.submit()
        if (
            doc.docstatus != 1
            or (row.kind == "Invoice" and invoice_view(doc) != actual)
            or (
                row.kind == "Receipt"
                and (
                    cents(doc.received_amount) != actual["amount"]
                    or cents(doc.unallocated_amount)
                )
            )
        ):
            invalid()
    # Snapshot the permitted balance after normal ledger posting.
    if row.kind == "Receipt":
        actual["remaining"] = [
            {
                "invoice": r["invoice"],
                "outstanding": cents(
                    frappe.db.get_value(
                        "Sales Invoice",
                        r["invoice"],
                        "outstanding_amount",
                        for_update=True,
                    )
                ),
            }
            for r in payload["allocations"]
        ]
    row.update(dict(voucher=doc.name, submitted=1, preview=json.dumps(actual)))
    row.save(ignore_permissions=True)
    return safe_record(row, lock=True)


@frappe.whitelist(methods=["POST"])
@protected
def prepare_receivables(customer_id: str, request_id: str):
    user, cfg = scope()
    cid = customer(cfg, customer_id)
    key(request_id)
    frappe.db.get_value("User", user, "name", for_update=True)
    if frappe.db.exists(JOURNAL, request_id):
        row = get_request(user, cfg, request_id, lock=True)
        if row.kind != "Receivables Report" or row.customer != cid:
            invalid()
        return safe_record(row)
    snapshot = dict(customer=cid, date=today(), rows=receivable_view(cfg, cid))
    row = frappe.get_doc(
        doctype=JOURNAL,
        request_id=request_id,
        actor=user,
        company=cfg["company"],
        customer=cid,
        kind="Receivables Report",
        revision=1,
        payload=json.dumps({"customer": cid}),
        preview=json.dumps(snapshot),
        submitted=1,
    )
    row.insert(ignore_permissions=True)
    return safe_record(row)


def report_recipients(value):
    """Canonicalize using Frappe's own parser, including comma and case variants."""
    from frappe.utils import validate_email_address

    allowed, changed = [], False
    for token in (value or "").split():
        addresses = [
            a.strip().lower()
            for a in validate_email_address(token).split(",")
            if a.strip()
        ]
        if not addresses:
            allowed.append(token)
            continue
        visible = []
        for address in addresses:
            actor = frappe.db.get_value("User", {"email": address}, "name") or address
            if restricted(actor):
                changed = True
            else:
                visible.append(address)
        allowed.extend(visible)
    return allowed, changed


class ConfidentialAutoEmail:
    """Prevent old scheduled native reports delivering directly to restricted users.

    No changes to schedules, recipients already queued, or other recipients.
    The standard sender is retained for every unaffected address.
    """

    def send(self):
        original = self.email_to
        recipients, changed = report_recipients(original)
        if not changed:
            return super().send()
        if not recipients:
            return
        self.email_to = " ".join(recipients)
        try:
            return super().send()
        finally:
            self.email_to = original
