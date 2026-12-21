"""Regression checks on the disposable three-order Medusa/Frappe integration fixture."""

import os
from pathlib import Path

import frappe
import requests

from newsis_sidebar.commerce import LOG, WAREHOUSE, lookup, sync_order
from orders import reconcile, FIELDS, API


def main():
    frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
    if frappe.conf.db_host != "order-check-db" or not frappe.conf.mute_emails:
        raise RuntimeError("Use isolated staging only")
    frappe.connect()
    frappe.flags.mute_emails = True
    if not frappe.db.sql("select get_lock('newsis_projection',5)")[0][0]:
        raise RuntimeError("Worker busy")
    session = requests.Session()
    session.auth = (Path("/run/qts/qts").read_text().strip(), "")
    assert os.getenv("QTS_AUTO_POST", "0") == "0"
    reconcile(session)
    before = frappe.get_all(LOG, fields=["name", "modified"], order_by="name")
    for _ in range(2):
        result = reconcile(session)
        assert result["orders"] == 3 and result["errors"] == 1 and not result["blocked"]
        refunded = frappe.db.get_value(LOG, {"kind": "Refund"}, "order_id")
        assert lookup("failure-Finance-" + refunded).state == "Needs review"
        assert sum(sum(count.values()) for count in result["pending"].values()) == 3
        assert result["returned"]["N037"] == 1
    assert before == frappe.get_all(LOG, fields=["name", "modified"], order_by="name")
    assert frappe.db.count("Customer") == 2
    assert frappe.db.count("Sales Order", {"docstatus": 2}) == 1
    assert frappe.db.count("Sales Order", {"docstatus": 1}) == 2
    assert frappe.db.count("Delivery Note", {"docstatus": 1}) == 2
    assert frappe.db.count("Delivery Note", {"is_return": 1}) == 1
    assert frappe.db.count("Payment Entry") == 0
    assert (
        frappe.db.count(
            LOG, {"state": "Pending review", "kind": "Refund", "amount": 100}
        )
        == 1
    )
    assert (
        frappe.db.count(
            LOG, {"state": "Pending review", "kind": "Capture", "amount": 200}
        )
        == 1
    )
    assert frappe.db.get_value(
        "Bin",
        {"warehouse": WAREHOUSE, "item_code": "N037"},
        ["actual_qty", "reserved_qty"],
    ) == (10, 4)
    # An unmapped order must roll back its new customer and never create a second order.
    source = frappe.db.get_value(LOG, {"kind": "Order", "amount": 350}, "source_id")
    response = session.get(
        API + "orders/" + source, params={"fields": FIELDS}, timeout=20
    )
    response.raise_for_status()
    payload = response.json()["order"]
    payload.update(
        id="order_invalid_check",
        customer_id="cus_invalid_check",
        email="fixture@example.com",
    )
    payload["shipping_address"]["first_name"] = "Unknown"
    payload["items"][0]["variant_sku"] = "MISSING-CHECK"
    try:
        sync_order(payload, [])
    except ValueError as exc:
        assert "Unmapped" in str(exc)
        frappe.db.rollback()
    else:
        raise AssertionError("Missing SKU accepted")
    assert frappe.db.count("Customer") == 2 and not lookup("order-order_invalid_check")
    print(
        "Replay, rollback, customer, order, cancellation, fulfillment, return and settlement checks passed"
    )


if __name__ == "__main__":
    try:
        main()
    finally:
        frappe.destroy()
