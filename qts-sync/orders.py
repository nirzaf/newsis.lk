"""Single private consumer. A wake-up is only a hint, never a business payload."""

import json
import os
import sys
import time
from collections import defaultdict, Counter
from pathlib import Path

import frappe
import redis
import requests
try:
    from newsis_sidebar.observability import begin, emit
except ImportError:  # Older ERP worker images
    def begin():
        return None

    def emit(*args):
        pass
from newsis_sidebar.commerce import (
    WAREHOUSE,
    WEB_PARTY,
    item_code_aliases,
    money,
    payment_events,
    reconcile_finance,
    lookup,
    record,
    remap_counts,
    sync_order,
    qty,
)

# Explicit fields replace Medusa's default billing and delivery address expansion.
# The worker uses the phone in memory only for an order-bound SMS.
FIELDS = (
    "id,display_id,status,version,summary,total,tax_total,shipping_total,discount_total,"
    "cart.id,currency_code,is_draft_order,*credit_lines,*fulfillments,*fulfillments.items,"
    "*items,*items.detail,*items.tax_lines,*items.adjustments,*shipping_methods,"
    "*shipping_methods.tax_lines,*shipping_methods.adjustments,"
    "shipping_address.country_code,shipping_address.phone,"
    "payment_collections.payments.id,payment_collections.payments.provider_id,"
    "payment_collections.payments.amount,payment_collections.payments.currency_code,"
    "payment_collections.payments.canceled_at,*payment_collections.payments.captures,"
    "*payment_collections.payments.refunds"
)
API = "http://medusa-app-1:9000/admin/"
CACHE = "qts:projection"
WAKE = "qts:wake"


def pages(session, resource, fields):
    offset = 0
    seen = set()
    count = None
    while True:
        response = session.get(
            API + resource,
            params=dict(limit=50, offset=offset, fields=fields, order="created_at"),
            timeout=30,
            allow_redirects=False,
        )
        response.raise_for_status()
        data = response.json()
        rows = data[resource]
        if count is None:
            count = data["count"]
        if (type(count) is not int or count != data["count"] or not isinstance(rows, list)
                or offset + len(rows) > count or data.get("offset", offset) != offset):
            raise ValueError("Unstable source page")
        for row in rows:
            if row["id"] in seen:
                raise ValueError("Unstable source page")
            seen.add(row["id"])
            yield row
        offset += len(rows)
        if offset == count:
            break
        if not rows:
            raise ValueError("Incomplete page")


class PaymentEvidenceMismatch(ValueError):
    """Order and payment feeds disagree. Finance owns this review across retries."""


def process(kind, obj, action):
    span = begin()
    op = {"Customer": "customer", "Order": "order", "Settlement": "payment"}.get(kind, "reconciliation")
    key = "failure-" + kind + "-" + obj["id"]
    try:
        action()
        if lookup(key):
            record(key, kind + " error", obj["id"], "Resolved")
        frappe.db.commit()
        emit("sync-orders", op, 200, span)
        return True
    except Exception as exc:
        frappe.db.rollback()
        if isinstance(exc, PaymentEvidenceMismatch):
            kind = "Finance"
        reason = type(exc).__name__
        if type(exc) is ValueError and exc.__traceback__:
            import traceback

            if traceback.extract_tb(exc.__traceback__)[-1].filename.endswith(
                "commerce.py"
            ):
                reason = str(exc)[:100]
        record_failure(kind, obj["id"], reason)
        print(kind, type(exc).__name__, flush=True)
        emit("sync-orders", op, 500, span)
        return False


def record_failure(kind, source_id, reason):
    # The standalone worker must retain the incident across a later rollback.
    record("failure-" + kind + "-" + source_id, kind + " error", source_id,
           "Needs review", details={"error": reason})
    frappe.db.commit()


def events(payment):
    return sorted(
        (kind, event["id"], money(event["amount"]), event.get("created_by"))
        for kind in ("captures", "refunds")
        for event in payment.get(kind) or []
    )


def sync_settlements(order, payments):
    """Validate evidence inside this order's transaction, never across the full sweep."""
    pairs = [
        (payment, payments.pop(payment["id"], None))
        for collection in order.get("payment_collections") or []
        for payment in collection.get("payments") or []
    ]
    for payment, source in pairs:
        if events(source or {}) != events(payment):
            raise PaymentEvidenceMismatch("Inconsistent payment events")
        key = "unlinked-" + payment["id"]
        if source and lookup(key):
            record(key, "Unlinked payment", payment["id"], "Resolved", order["id"])
    payment_events(order)


def reconcile(session, queue=None):
    errors = 0
    orders = 0
    pending = defaultdict(Counter)
    blocked = set()
    reservations = defaultdict(list)
    for reservation in pages(
        session,
        "reservations",
        "id,line_item_id,quantity,location_id,inventory_item_id",
    ):
        reservations[reservation.get("line_item_id")].append(reservation)
    # A capture can survive a failed checkout without a corresponding order.
    payments = {
        p["id"]: p
        for p in pages(session, "payments", "id,*captures,*refunds")
        if p.get("captures") or p.get("refunds")
    }
    returned = Counter()
    returns = defaultdict(list)
    for r in pages(session, "returns", "+order_id,*items"):
        returns[r["order_id"]].append(r)
    incomplete = False
    for row in pages(session, "orders", "id,status"):
        resp = session.get(
            API + "orders/" + row["id"],
            params={"fields": FIELDS},
            timeout=30,
            allow_redirects=False,
        )
        # Authentication, overload and transport problems are sweep-wide.
        # A bad individual record must not starve unrelated later orders.
        if resp.status_code not in (404, 410):
            resp.raise_for_status()
        try:
            if resp.status_code in (404, 410):
                raise ValueError("Missing order")
            order = resp.json()["order"]
            if (not isinstance(order, dict) or order.get("id") != row["id"]
                    or not isinstance(order.get("status"), str) or not order["status"]
                    or not isinstance(order.get("items"), list)
                    or any(not isinstance(item, dict) for item in order["items"])):
                raise ValueError("Incomplete order")
        except (ValueError, KeyError, TypeError):
            if not incomplete and queue is not None:
                queue.delete(CACHE)
            incomplete = True
            record_failure("Order", row["id"], "Incomplete order response")
            continue
        related = returns.pop(row["id"], [])
        enabled = os.getenv("QTS_AUTO_POST") == "1"
        # Keep even a failed first projection out of a later automated backfill.
        key = "finance-" + order["id"]
        if not enabled and not lookup(key):
            record(
                key,
                "Finance",
                order["id"],
                "Pending review",
                order["id"],
                details={"manual_only": True},
            )
            # The manual-only decision must survive downstream transaction failures.
            frappe.db.commit()  # nosemgrep: frappe-manual-commit
        settlements = process("Settlement", order, lambda: sync_settlements(order, payments))
        placed = process("Order", order, lambda: sync_order(order, related))
        # A failed settlement already opened its review. Do not attempt a
        # dependent finance projection or clear a previous failure on partial evidence.
        if settlements:
            errors += not process(
                "Finance",
                order,
                lambda: reconcile_finance(order, placed, settlements, enabled),
            )
        else:
            errors += 1
        if not placed:
            errors += 1
            for item in order["items"]:
                if item.get("variant_sku"):
                    blocked.add(item["variant_sku"])
            continue
        # The ERP commitment now replaces the temporary cart lease.
        cart_id = (order.get("cart") or {}).get("id")
        if queue is not None and cart_id and not order.get("is_draft_order"):
            queue.delete("qts:hold:" + cart_id)
        orders += 1
        if order["status"] == "canceled" or order.get("is_draft_order"):
            continue
        link = lookup("order-" + row["id"])
        so = link.target
        lines = {value: key for key, value in json.loads(link.details)["lines"].items()}
        doc = frappe.get_doc("Sales Order", so)
        if doc.status in ("Closed", "On Hold"):
            continue
        if (
            doc.customer == WEB_PARTY
            and "newsis_field_sales" in frappe.get_installed_apps()
        ):
            # A provider failure cannot undo a committed sale or replay a payment.
            def confirm():
                from newsis_field_sales.customer_sms import dispatch_web_order

                dispatch_web_order(
                    doc, (order.get("shipping_address") or {}).get("phone")
                )

            errors += not process("Confirmation", order, confirm)
        for i in doc.items:
            if i.warehouse == WAREHOUSE:
                open_units = qty(max(0, i.qty - i.delivered_qty))
                accepted = min(open_units, qty(i.returned_qty or 0))
                returned[i.item_code] += accepted
                units = open_units - accepted
                for res in reservations[lines[i.name]]:
                    overlap = min(units, qty(res["quantity"]))
                    pending[res["inventory_item_id"]][res["location_id"]] += overlap
                    units -= overlap
        frappe.db.rollback()
    if incomplete:
        # Missing lines cannot be used for availability or orphan classification.
        raise ValueError("Incomplete order projection")
    for payment in payments.values():
        record(
            "unlinked-" + payment["id"],
            "Unlinked payment",
            payment["id"],
            "Needs review",
            details={"error": "Payment events without a Medusa order"},
        )
        errors += 1
    if payments:
        # Persist orphan alerts before the standalone worker closes the connection.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit
    if returns:
        raise ValueError("Unlinked returns")
    aliases = item_code_aliases(blocked.union(returned))
    print("Reconciled", orders, "orders,", errors, "exceptions", flush=True)
    return dict(
        pending=pending,
        returned=remap_counts(returned, aliases),
        blocked=sorted({aliases.get(code, code) for code in blocked}),
        errors=errors,
        orders=orders,
    )


CATALOGUE_WAKE = "qts:catalogue-wake"


def catalogue_job(session):
    """Claim one command with the existing private Medusa API key."""
    def post(data):
        response = session.post(API + "catalogue-worker", json=data, allow_redirects=False, timeout=12)
        response.raise_for_status()
        return response.json()

    job = post({"action": "claim"})["job"]
    if not job:
        return False
    result = None
    try:
        from newsis_sidebar.catalogue import process_job

        frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
        if frappe.conf.maintenance_mode:
            return False  # Lease will expire. Never write during a migration.
        frappe.connect()
        try:
            result = process_job(job["jobId"], job["task"])
            frappe.db.commit()  # nosemgrep: frappe-manual-commit -- standalone worker before acknowledgement
        except (frappe.ValidationError, frappe.PermissionError, frappe.DoesNotExistError,
                frappe.DuplicateEntryError, frappe.TimestampMismatchError, ValueError) as exc:
            frappe.db.rollback()
            # Never forward Frappe tracebacks, document internals or database errors.
            import traceback
            source = traceback.extract_tb(exc.__traceback__)
            message = "Check the product, image and RETAIL price in ERPNext before retrying."
            if any(frame.filename.endswith("/catalogue.py") and frame.name == "require" for frame in source):
                message = str(exc)[:300]
            result = {"error": message}
        except Exception as exc:
            frappe.db.rollback()
            print("Catalogue retry", type(exc).__name__, flush=True)
            result = None
    finally:
        frappe.destroy()
    post(dict(jobId=job["jobId"], lease=job["lease"], result=result))
    if result and result.get("code"):
        # Reconcile early. The existing five-minute schedule remains the fallback.
        requests.post("http://bridge:3100/catalogue-saved", timeout=2, allow_redirects=False).raise_for_status()
    return True


def wait_for_orders(queue, session, delay):
    """Use order-worker idle time only. An order wake always takes priority."""
    deadline = time.monotonic() + delay
    while time.monotonic() < deadline:
        if queue.lpop(WAKE):
            return True
        try:
            if catalogue_job(session):
                continue
        except Exception as exc:
            print("Catalogue unavailable", type(exc).__name__, flush=True)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        wake = queue.blpop([WAKE, CATALOGUE_WAKE], timeout=max(1, int(remaining)))
        if not wake:
            break
        if wake[0] == WAKE.encode():
            return True
    return False


def run():
    queue = redis.Redis(host="queue", socket_timeout=135)
    session = requests.Session()
    session.trust_env = False
    session.auth = (Path("/run/qts/qts").read_text().strip(), "")
    failures = 0
    while True:
        delay = 60
        try:
            frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
            if frappe.conf.maintenance_mode:
                raise RuntimeError("Maintenance")
            frappe.connect()
            if not frappe.db.sql("select get_lock('newsis_projection',0)")[0][0]:
                raise RuntimeError("Another worker is running")
            span = begin()
            result = reconcile(session, queue)

            def publish(pipe):
                if not pipe.llen(WAKE):
                    pipe.multi()
                    pipe.set(CACHE, json.dumps(result), ex=180)
                else:
                    pipe.multi()
                    pipe.delete(CACHE)

            queue.transaction(publish, WAKE)
            emit("sync-orders", "sync", 500 if result["errors"] else 200, span, result["errors"])
            if result["errors"]:
                failures += 1
                delay = min(120, 5 * 2 ** min(failures, 5))
            else:
                failures = 0
        except Exception as exc:
            print("Sync retry", type(exc).__name__, flush=True)
            emit("sync-orders", "sync", 503)
            queue.delete(CACHE)
            failures += 1
            delay = min(120, 5 * 2 ** min(failures, 5))
        finally:
            frappe.destroy()
        if wait_for_orders(queue, session, delay):
            time.sleep(2)


if __name__ == "__main__":
    run()
