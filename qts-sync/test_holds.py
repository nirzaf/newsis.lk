"""Run after the preview checkout. The isolated fixture has ten pieces left."""

from concurrent.futures import ThreadPoolExecutor
import json
import os
from uuid import uuid4

import frappe
import redis
import requests

frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
if frappe.conf.db_host != "order-check-db" or not frappe.conf.mute_emails:
    raise RuntimeError("Use isolated staging only")
frappe.destroy()
queue = redis.Redis(host="queue")
snapshot = queue.get("qts:projection")
assert snapshot
url = "http://newsis-checkout-stock:3110/"


def submit(body, action="reserve"):
    return requests.post(url + action, json=body, timeout=8).status_code


def cart(n):
    return dict(
        cart="cart_" + uuid4().hex,
        lease=str(uuid4()),
        lines=[dict(sku="N045", quantity=n)],
    )


try:
    queue.set(
        "qts:projection",
        json.dumps(dict(json.loads(snapshot), blocked=["N045"])),
        keepttl=True,
    )
    assert submit(cart(1)) == 409
finally:
    queue.set("qts:projection", snapshot, keepttl=True)
assert submit(cart(11)) == 409
assert submit(cart(0)) == 409
a, b = cart(6), cart(6)
with ThreadPoolExecutor(max_workers=2) as pool:
    statuses = list(pool.map(submit, [a, b]))
assert sorted(statuses) == [200, 409], statuses
if statuses[0] != 200:
    a, b = b, a
assert submit(a) == 200
assert 0 < queue.ttl("qts:hold:" + a["cart"]) <= 900
assert submit(dict(a, lease=str(uuid4())), "release") == 200
assert submit(b) == 409
assert submit(a, "release") == 200
assert submit(b) == 200
assert submit(b, "release") == 200
c = cart(6)
c["lines"] *= 2
assert submit(c) == 409
print(
    "Competing carts, retries, stale compensation, release and duplicate lines passed"
)
