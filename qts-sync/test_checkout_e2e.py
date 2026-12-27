"""On the sealed preview network, drive real Store and Admin APIs plus the ERP worker."""

import json
import os
import sys
from pathlib import Path
from uuid import uuid4
from unittest.mock import patch

import frappe
import redis
import requests

from orders import API, CACHE, FIELDS, reconcile
from test_p0 import receive
from newsis_sidebar.commerce import lookup, WAREHOUSE, WEB_PARTY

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


def discrepancies():
    """Simulate inconsistent API reads without modifying source documents."""
    import orders

    oid = Path("/tmp/order-id").read_text()
    pid = Path("/tmp/payment-id").read_text()
    original = orders.pages
    for omit in ("orders", "payments"):

        def incomplete(session, resource, fields):
            for row in original(session, resource, fields):
                if resource != omit:
                    yield row

        with patch.object(orders, "pages", incomplete):
            assert reconcile(admin, queue)["errors"] == 1
        key = "unlinked-" + pid if omit == "orders" else "failure-Finance-" + oid
        assert lookup(key).state == "Needs review"
        sync()
        assert lookup(key).state == "Resolved"
    print("Missing order and payment discrepancies detected and resolved")


def checkout():
    if not frappe.db.count("Bin"):
        receive()
        # The stock service reads through a separate database connection.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit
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
    oid = result["order"]["id"]
    # Medusa retains both address snapshots even though the ERP projection omits them.
    saved = call(
        "admin/orders/" + oid + "?fields=email,*billing_address,*shipping_address",
        session=admin,
    )["order"]
    assert saved["email"] == cart["email"]
    for key in ("billing_address", "shipping_address"):
        assert all(saved[key][field] == value for field, value in address.items())
    Path("/tmp/order-id").write_text(oid)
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
        assert order["cart"]["id"]
        assert not order.get("email") and not order.get("billing_address")
        assert not order["shipping_address"].get("address_1")
        assert order["shipping_address"]["phone"] == "0770000000"
        doc = frappe.get_doc("Sales Order", lookup("order-" + oid).target)
        assert doc.customer == WEB_PARTY and not doc.shipping_address_name
        assert not doc.contact_person and not doc.customer_address
        assert not frappe.db.count(
            "Dynamic Link",
            dict(link_doctype="Customer", link_name=WEB_PARTY,
                 parenttype=["in", ["Address", "Contact"]]),
        )
        assert not queue.exists("qts:hold:" + order["cart"]["id"])
        Path("/tmp/payment-id").write_text(
            order["payment_collections"][0]["payments"][0]["id"]
        )
    finance = lookup("finance-" + oid)
    if os.getenv("QTS_AUTO_POST") != "1":
        assert json.loads(finance.details)["manual_only"]
        assert finance.state == (
            "Awaiting fulfilment" if stage == "checkout" else "Pending review"
        )
        assert not frappe.db.count("Sales Invoice") and not frappe.db.count(
            "Payment Entry"
        )
        print("Verified review mode", stage)
        return
    assert (
        finance.state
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


def check_delivery(stage):
    """Continue a single fully packed preview order without creating another delivery."""
    oid = Path("/tmp/order-id").read_text()
    path = "admin/orders/" + oid
    order = call(path + "?fields=" + requests.utils.quote(FIELDS), session=admin)["order"]
    assert len(order["fulfillments"]) == 1 and order["payment_status"] == "captured"
    fid = order["fulfillments"][0]["id"]
    shipment = path + "/fulfillments/" + fid
    sync()
    delivery = lookup("delivery-" + fid).target
    before = frappe.db.count("Delivery Note")
    stock_filter = dict(warehouse=WAREHOUSE, item_code="N045")
    units = frappe.db.get_value("Bin", stock_filter, "actual_qty")
    if stage == "shipped":
        assert order["fulfillment_status"] == "fulfilled"
        call(
            shipment + "/shipments",
            dict(
                items=[dict(id=i["id"], quantity=i["quantity"]) for i in order["items"]],
                labels=[dict(tracking_number="TEST-100", tracking_url="https://postal.example.invalid/track",
                             label_url="https://postal.example.invalid/label")],
            ),
            admin,
        )
    elif stage == "delivered":
        assert order["fulfillment_status"] == "shipped"
        call(shipment + "/mark-as-delivered", {}, admin)
    else:
        assert stage == "completed" and order["fulfillment_status"] == "delivered"
        call(path + "/complete", {}, admin)
    sync()
    sync()
    route = "store/orders/" + oid
    assert store.get(base + route, timeout=30).status_code == 404
    store.headers["x-newsis-checkout"] = order["cart"]["id"]
    view = call(route)["order"]
    assert view["payment_status"] == "captured"
    assert view["fulfillment_status"] == ("shipped" if stage == "shipped" else "delivered")
    if stage == "completed":
        assert view["status"] == "completed"
    assert lookup("delivery-" + fid).target == delivery
    assert frappe.db.get_value("Delivery Note", delivery, "docstatus") == 1
    assert frappe.db.count("Delivery Note") == before
    assert frappe.db.get_value("Bin", stock_filter, "actual_qty") == units
    finance = lookup("finance-" + oid)
    assert finance.state == ("Paid" if os.getenv("QTS_AUTO_POST") == "1" else "Pending review")
    print("Store status and ERP replay verified", stage)


if __name__ == "__main__":
    if sys.argv[1] == "checkout":
        checkout()
    if sys.argv[1] in ("shipped", "delivered", "completed"):
        check_delivery(sys.argv[1])
    elif sys.argv[1] == "discrepancies":
        discrepancies()
    else:
        check(sys.argv[1])
