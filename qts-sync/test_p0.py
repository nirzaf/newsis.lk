"""Real ERPNext integration tests on a disposable NEWSIS preview. Always roll back."""

from copy import deepcopy
from uuid import uuid4
import os
import frappe
from newsis_sidebar.commerce import (
    WAREHOUSE,
    lookup,
    payment_events,
    reconcile_finance,
    sync_order,
)


def receive(code="N045", units=12):
    receipt = frappe.get_doc(
        doctype="Stock Entry",
        stock_entry_type="Material Receipt",
        company=frappe.db.get_value("Company", {"abbr": "NCH"}, "name"),
    )
    receipt.append(
        "items", dict(item_code=code, t_warehouse=WAREHOUSE, qty=units, basic_rate=10)
    )
    receipt.insert()
    receipt.submit()


def project(order, enabled=True):
    payment_events(order)
    sync_order(order, [])
    reconcile_finance(order, True, True, enabled)


def check():
    assert (
        frappe.local.site == "preview.local" and frappe.conf.db_host == "order-check-db"
    )
    assert frappe.conf.mute_emails and not frappe.db.count("Sales Order")
    receive()
    start = frappe.db.count("Payment Entry")
    for early in (True, False):
        oid = "order_" + uuid4().hex
        cid = "cap_" + uuid4().hex
        payment = dict(
            id="pay_" + oid,
            amount=200,
            currency_code="lkr",
            provider_id="pp_system_default",
            captures=[dict(id=cid, created_by="user_fixture", amount=100)],
        )
        o = dict(
            id=oid,
            currency_code="lkr",
            status="pending",
            payment_status="partially_captured",
            email=oid + "@example.com",
            shipping_address=dict(first_name=oid),
            shipping_total=0,
            items=[
                dict(id="li", variant_sku="N045", quantity=2, total=200, unit_price=100)
            ],
            total=200,
            fulfillments=[],
            payment_collections=[dict(payments=[payment])],
        )
        frappe.db.savepoint("dry_run")
        project(o, False)
        project(o, True)
        assert not lookup("capture-" + cid).target
        frappe.db.rollback(save_point="dry_run")
        if early:
            from unittest.mock import patch
            import newsis_sidebar.commerce as bridge

            original = bridge.record

            def interrupt(key, *args, **kwargs):
                if key == "capture-" + cid and args[2] == "Posted":
                    raise RuntimeError("Simulated crash after payment submit")
                return original(key, *args, **kwargs)

            frappe.db.savepoint("interruption")
            with patch.object(bridge, "record", interrupt):
                try:
                    project(o)
                except RuntimeError as error:
                    assert "Simulated crash" in str(error)
                    frappe.db.rollback(save_point="interruption")
                else:
                    raise AssertionError("Interruption not exercised")
            assert frappe.db.count("Payment Entry") == start
            project(o)
            project(o)
            assert lookup("finance-" + oid).state == "Advance"
        for i in range(2):
            o["fulfillments"].append(
                dict(id=oid + str(i), items=[dict(line_item_id="li", quantity=1)])
            )
            if not early and i == 0:
                payment["captures"] = []
                o["payment_status"] = "authorized"
                project(o)
                o["payment_status"] = "partially_captured"
                payment["captures"] = [
                    dict(id=cid, created_by="user_fixture", amount=100)
                ]
            else:
                project(o)
            assert bool(lookup("invoice-" + oid)) == bool(i)
        project(o)
        assert lookup("finance-" + oid).state == "Outstanding"
        payment["captures"].append(
            dict(id="second-" + cid, created_by="user_fixture", amount=100)
        )
        o["payment_status"] = "captured"
        project(o)
        project(o)
        assert lookup("finance-" + oid).state == "Paid"
        inv = frappe.get_doc("Sales Invoice", lookup("invoice-" + oid).target)
        assert (
            inv.docstatus == 1 and not inv.update_stock and not inv.outstanding_amount
        )
        for change in (
            "missing",
            "unconfirmed",
            "excess",
            "refund",
            "orphan",
            "delivery",
        ):
            bad = deepcopy(o)
            p = bad["payment_collections"][0]["payments"][0]
            if change == "missing":
                p["captures"] = []
            if change == "unconfirmed":
                p["captures"][0]["created_by"] = None
            if change == "delivery":
                bad["fulfillments"].pop()
            if change == "excess":
                p["captures"][0]["amount"] = 110
            if change == "refund":
                p["refunds"] = [dict(id="refund-" + cid, amount=10)]
                frappe.db.savepoint("refund")
                payment_events(bad)
            try:
                reconcile_finance(bad, change != "orphan", True, True)
            except ValueError:
                pass
            else:
                raise AssertionError(change)
            if change == "refund":
                frappe.db.rollback(save_point="refund")
    assert frappe.db.count("Payment Entry") == start + 4
    assert (
        frappe.db.get_value(
            "Bin", dict(warehouse=WAREHOUSE, item_code="N045"), "actual_qty"
        )
        == 8
    )
    print(
        "ERPNext: partial fulfilment, advances, invoice, receipts, replay, stock and conflicts passed"
    )


if __name__ == "__main__":
    frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
    assert frappe.conf.db_host == "order-check-db" and frappe.conf.mute_emails
    frappe.connect()
    try:
        check()
    finally:
        frappe.db.rollback()
        frappe.destroy()
