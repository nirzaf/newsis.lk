"""Synthetic replay faults. Run in the same empty, mail-muted fixture as test_p0.py."""

import os
import unittest

import frappe

from newsis_sidebar.commerce import (
    LOG,
    WAREHOUSE,
    lookup,
    payment_events,
    reconcile_finance,
    retail_active,
    sync_order,
)
from test_p0 import receive


class Replay(unittest.TestCase):
    def setUp(self):
        frappe.init(site="preview.local", sites_path=os.path.abspath("sites"))
        self.addCleanup(frappe.destroy)
        self.assertEqual(frappe.conf.db_host, "order-check-db")
        self.assertTrue(frappe.conf.mute_emails)
        frappe.connect()
        self.addCleanup(frappe.db.rollback)
        self.assertFalse(frappe.db.count("Sales Order"))
        self.line = dict(line_item_id="line", quantity=1)
        self.delivery = dict(id="ful_z", items=[self.line])
        self.order = dict(
            id="order_replay",
            status="pending",
            currency_code="lkr",
            shipping_total=0,
            total=200,
            items=[
                dict(
                    id="line", variant_sku="N045", quantity=2, total=200, unit_price=100
                )
            ],
            fulfillments=[self.delivery],
        )
        self.returned = dict(
            id="ret_one",
            order_id=self.order["id"],
            status="received",
            items=[dict(item_id="line", quantity=1, received_quantity=1)],
        )

    def units(self):
        return frappe.db.get_value(
            "Bin", dict(warehouse=WAREHOUSE, item_code="N045"), "actual_qty"
        )

    def test_return_replay_after_an_earlier_sorting_delivery(self):
        receive()
        sync_order(self.order, [self.returned])
        self.assertEqual(self.units(), 12)
        self.order["fulfillments"].append(dict(self.delivery, id="ful_a"))
        for _ in range(2):
            sync_order(self.order, [self.returned])
            self.assertEqual(self.units(), 11)
            self.assertEqual(frappe.db.count("Delivery Note", {"is_return": 1}), 1)
            self.assertEqual(frappe.db.count(LOG, {"kind": "Return receipt"}), 1)
            self.assertEqual(
                frappe.db.count(
                    "Stock Ledger Entry", {"voucher_type": "Delivery Note"}
                ),
                3,
            )

    def test_disappearing_or_reduced_receipt_requires_review(self):
        receive()
        sync_order(self.order, [self.returned])
        zero = dict(
            self.returned, items=[dict(self.returned["items"][0], received_quantity=0)]
        )
        for changed in ([], [zero], [dict(self.returned, status="canceled")]):
            with self.subTest(changed=bool(changed)), self.assertRaises(ValueError):
                sync_order(self.order, changed)

    def test_erp_cancellation_of_return_requires_review(self):
        receive()
        sync_order(self.order, [self.returned])
        name = frappe.db.get_value(LOG, {"kind": "Return receipt"}, "target")
        frappe.get_doc("Delivery Note", name).cancel()
        self.assertEqual(self.units(), 11)
        with self.assertRaises(ValueError):
            sync_order(self.order, [self.returned])
        self.assertEqual(self.units(), 11)

    def test_changed_delivery_cannot_reuse_id(self):
        receive()
        sync_order(self.order, [])
        with self.assertRaises(ValueError):
            sync_order(dict(self.order, fulfillments=[]), [])
        self.line["quantity"] = 2
        with self.assertRaises(ValueError):
            sync_order(self.order, [])
        self.assertEqual(self.units(), 11)

    def test_cancel_and_replay_only_reverse_once(self):
        receive()
        sync_order(self.order, [])
        self.delivery["canceled_at"] = "2026-01-01"
        self.order["status"] = "canceled"
        for _ in range(2):
            sync_order(self.order, [])
            self.assertEqual(self.units(), 12)
            self.assertEqual(frappe.db.count("Delivery Note", {"docstatus": 2}), 1)
            self.assertEqual(frappe.db.count("Sales Order", {"docstatus": 2}), 1)
        with self.assertRaises(ValueError):
            sync_order(dict(self.order, status="pending"), [])

    def test_failed_cancellation_cannot_mark_finance_canceled(self):
        receive()
        sync_order(self.order, [])
        reconcile_finance(self.order, True, True, False)
        for placed, settlements in ((False, True), (True, False)):
            with self.subTest(placed=placed), self.assertRaises(ValueError):
                reconcile_finance(
                    dict(self.order, status="canceled"), placed, settlements, False
                )
        self.assertEqual(lookup("finance-order_replay").state, "Awaiting fulfilment")

    def test_website_order_is_isolated_from_field_sales(self):
        if not retail_active():
            self.skipTest(
                "Requires the Website Retail channel in the disposable fixture"
            )
        from newsis_sidebar import retail

        receive()
        sync_order(self.order, [])
        so = frappe.get_doc("Sales Order", lookup("order-order_replay").target)
        self.assertEqual(so.get(retail.CHANNEL), "Website")
        self.assertTrue(retail.website(so.customer))
        so.flags.newsis_field_sale = True
        with self.assertRaises(frappe.ValidationError):
            retail.classify(so)

    def test_reassigned_event_or_changed_provider_requires_review(self):
        for key, kind in (("capture", "captures"), ("refund", "refunds")):
            event = dict(id=key + "_1", amount=100, created_by="user_fixture")
            p = dict(
                id="pay_1",
                currency_code="lkr",
                amount=100,
                provider_id="pp_system_default",
            )
            p[kind] = [event]

            def project(payment):
                payment_events(
                    dict(self.order, payment_collections=[dict(payments=[payment])])
                )

            project(p)
            project(p)
            for changed in (dict(p, id="pay_2"), dict(p, provider_id="changed")):
                with self.subTest(kind=kind), self.assertRaises(ValueError):
                    project(changed)
            self.assertFalse(lookup(key + "-" + event["id"]).target)


if __name__ == "__main__":
    unittest.main()
