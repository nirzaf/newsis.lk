"""Internal-only checkout service. No browser or public proxy access."""

import json
import os
import re
import sys
from collections import Counter
from http.server import BaseHTTPRequestHandler, HTTPServer

import frappe
import redis
from newsis_sidebar.commerce import WAREHOUSE, item_code_aliases, qty, remap_counts
try:
    from newsis_sidebar.observability import begin, emit
except ImportError:
    def begin(*args):
        return None

    def emit(*args):
        pass

CACHE = "qts:projection"
PREFIX = "qts:hold:"
TTL = 900


def reserve(queue, request, release=False):
    cart, lease = request["cart"], request["lease"]
    if not re.fullmatch(r"cart_[A-Za-z0-9_-]{1,100}", cart) or not re.fullmatch(
        r"[a-f0-9-]{36}", lease
    ):
        raise ValueError("Invalid hold")
    key = PREFIX + cart
    with queue.lock("qts:hold-lock", timeout=15, blocking_timeout=2) as lock:
        if release:
            prior = queue.get(key)
            if prior and json.loads(prior)["lease"] == lease:
                queue.delete(key)
            return 200
        snapshot = queue.get(CACHE)
        if not snapshot:
            return 503
        projection = json.loads(snapshot)
        needed = Counter()
        for line in request["lines"]:
            sku, count = line["sku"], qty(line["quantity"])
            if not isinstance(sku, str) or not sku or not count:
                return 409
            needed[sku] += count
        if not needed:
            return 409
        held = Counter()
        for other in set(queue.scan_iter(PREFIX + "*")):
            value = queue.get(other)
            if value and other.decode() != key:
                held.update(json.loads(value)["lines"])
        # A reservation and the projection can both predate the Item rename.
        aliases = item_code_aliases(
            set(needed).union(held, projection["blocked"], projection["returned"])
        )
        needed = remap_counts(needed, aliases)
        if any(aliases.get(code, code) in needed for code in projection["blocked"]):
            return 409
        held = remap_counts(held, aliases)
        returned = remap_counts(projection["returned"], aliases)
        for sku in sorted(needed):
            item = frappe.db.get_value(
                "Item",
                dict(name=sku, disabled=0, is_sales_item=1, is_stock_item=1),
                ["name", "allow_negative_stock"],
                as_dict=True,
            )
            if not item:
                return 409
            # ERPNext lets this item go below zero, because it is made to order.
            if item.allow_negative_stock:
                continue
            row = frappe.db.get_value(
                "Bin",
                {"warehouse": WAREHOUSE, "item_code": sku},
                [
                    "actual_qty",
                    "reserved_qty",
                    "reserved_stock",
                    "reserved_qty_for_production",
                    "reserved_qty_for_production_plan",
                    "reserved_qty_for_sub_contract",
                ],
                as_dict=True,
                for_update=True,
            )
            if not row:
                return 409
            # ERP commitments already include converted sales orders.
            demand = max(0, row.reserved_qty - returned[sku])
            demand += sum(
                max(0, row[k] or 0)
                for k in (
                    "reserved_qty_for_production",
                    "reserved_qty_for_production_plan",
                    "reserved_qty_for_sub_contract",
                )
            )
            if (
                row.actual_qty - max(demand, row.reserved_stock or 0)
                < needed[sku] + held[sku]
            ):
                return 409
        with queue.pipeline() as pipe:
            pipe.watch(CACHE, lock.name)
            if pipe.get(CACHE) != snapshot or not lock.owned():
                return 503
            pipe.multi()
            pipe.set(key, json.dumps(dict(lines=needed, lease=lease)), ex=TTL)
            pipe.execute()
        return 200


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def do_GET(self):
        if self.path != "/health":
            return self.send_error(404)
        status = 503
        try:
            frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
            if not frappe.conf.maintenance_mode and self.server.queue.exists(CACHE):
                frappe.connect()
                if frappe.db.exists("Warehouse", {"name": WAREHOUSE, "disabled": 0}):
                    status = 200
        except Exception as exc:
            print("Stock check unavailable:", type(exc).__name__, flush=True)
        finally:
            frappe.destroy()
        if status >= 500:
            emit("checkout-stock", "checkout", status)
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        span = begin(self.headers.get("traceparent"))
        status = 503
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.path not in ("/reserve", "/release") or not 0 < size <= 65536:
                return self.send_error(400)
            body = json.loads(self.rfile.read(size))
            frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
            if not frappe.conf.maintenance_mode:
                frappe.connect()
                status = reserve(self.server.queue, body, self.path == "/release")
        except Exception as exc:
            print("Stock validation failed:", type(exc).__name__, flush=True)
        finally:
            frappe.destroy()
        emit("checkout-stock", "stock_conflict" if status == 409 else "checkout", status, span)
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 3110), Handler)
    server.queue = redis.Redis(host="queue", socket_timeout=3)
    server.serve_forever()
