"""On the sealed preview network, drive real Store and Admin APIs plus the ERP worker."""

import json
import os
import sys
from pathlib import Path
from uuid import uuid4

import frappe
import redis
import requests

from orders import API, CACHE, FIELDS, reconcile
from test_p0 import receive
from newsis_sidebar.commerce import lookup, WAREHOUSE

frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
assert frappe.conf.db_host == "order-check-db" and frappe.conf.mute_emails
frappe.connect()
assert os.environ.get("P0_FIXTURE") == "isolated"
context = json.loads(Path("/tmp/fixture.json").read_text())
base = API.split("admin/")[0]
admin = requests.Session()
admin.auth = (context["admin"], "")
store = requests.Session()
store.headers.update({"x-publishable-api-key": context["pub"]})
queue = redis.Redis(host="queue")


def call(path, data=None, session=store):
    r = session.request(
        "GET" if data is None else "POST", base + path, json=data, timeout=30
    )
    if not r.ok:
        print(
            path.split("/")[0],
            path.split("/")[-1][:24],
            r.status_code,
            r.json().get("message", "")[:150],
        )
    r.raise_for_status()
    return r.json()


def sync():
    result = reconcile(admin, queue)
    assert not result["errors"], result["errors"]
    queue.set(CACHE, json.dumps(result), ex=180)


def checkout():
    if not frappe.db.count("Bin"):
        receive()
        frappe.db.commit()
    call(
        "admin/inventory-items/"
        + context["inventory"]
        + "/location-levels/"
        + context["location"],
        {"stocked_quantity": 12},
        admin,
    )
    address = dict(
        first_name="Sample",
        last_name=uuid4().hex[:10],
        address_1="Test street",
        country_code="lk",
        city="Kandy",
        postal_code="20000",
        phone="0770000000",
    )
    cart = call(
        "store/carts",
        dict(
            region_id=context["region"],
            items=[dict(variant_id=context["variant"], quantity=2)],
            email=uuid4().hex + "@example.com",
            shipping_address=address,
            billing_address=address,
        ),
    )["cart"]
    url = "store/carts/" + cart["id"]
    shipping = call("store/shipping-options?cart_id=" + cart["id"])["shipping_options"]
    call(url + "/shipping-methods", dict(option_id=shipping[0]["id"]))
    pc = call("store/payment-collections", dict(cart_id=cart["id"]))[
        "payment_collection"
    ]
    call(
        "store/payment-collections/" + pc["id"] + "/payment-sessions",
        dict(provider_id="pp_system_default"),
    )
    queue.delete(CACHE)
    bad = store.post(base + url + "/complete", json={}, timeout=30)
    assert (
        "availability" in bad.text.lower() or "stock verification" in bad.text.lower()
    ), bad.status_code
    print("Stale stock blocked")
    sync()
    result = call(url + "/complete", {})
    assert result["type"] == "order", result.get("error", {}).get("message")
    Path("/tmp/order-id").write_text(result["order"]["id"])
    print("Store cart completed")


def check(stage):
    oid = Path("/tmp/order-id").read_text()
    order = admin.get(API + "orders/" + oid, params={"fields": FIELDS}, timeout=20)
    order.raise_for_status()
    order = order.json()["order"]
    if stage == "fulfilled":
        call(
            "admin/orders/" + oid + "/fulfillments",
            dict(
                location_id=context["location"],
                items=[dict(id=order["items"][0]["id"], quantity=2)],
                no_notification=True,
            ),
            admin,
        )
    sync()
    sync()
    if stage == "checkout":
        Path("/tmp/payment-id").write_text(
            order["payment_collections"][0]["payments"][0]["id"]
        )
    assert (
        lookup("finance-" + oid).state
        == dict(checkout="Awaiting fulfilment", capture="Advance", fulfilled="Paid")[
            stage
        ]
    )
    if stage == "fulfilled":
        assert (
            frappe.db.count("Sales Invoice", dict(docstatus=1))
            == frappe.db.count("Payment Entry", dict(docstatus=1))
            == 1
        )
        assert (
            frappe.db.get_value(
                "Bin", dict(warehouse=WAREHOUSE, item_code="N045"), "actual_qty"
            )
            == 10
        )
    print("Verified", stage)


if sys.argv[1] == "checkout":
    checkout()
check(sys.argv[1])
