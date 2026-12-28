"""Policy changes, reviewer boundaries and duty evidence on the disposable ERP site."""

from unittest.mock import patch
from datetime import timedelta
import json

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, attendance, pilot, settings
from newsis_field_sales.api import v1
from . import test_route


class TestBusiness(IntegrationTestCase):
    setUp = test_route.TestRoute.setUp
    tearDown = test_route.TestRoute.tearDown
    send = test_route.TestRoute.send
    event = test_route.TestRoute.event
    rejected = test_route.TestRoute.rejected

    def test_missing_legacy_gps_preserves_event_for_supervisor(self):
        from newsis_field_sales import recovery

        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        event = self.event("sale", test_route.TestRoute.sale(self, 1))
        del event["location"]
        recovery.backup_pending(event)
        outcome = v1.push(event)
        self.assertEqual(outcome["state"], "Pending")
        self.assertEqual(outcome, v1.push(event))
        self.assertIn("GPS", outcome["reason"])
        self.assertTrue(frappe.db.exists("Field Pending Upload", event["id"]))
        self.assertFalse(frappe.db.exists("Mobile Sync Transaction", event["id"]))
        self.assertFalse(frappe.db.count("Sales Invoice"))

    def test_repeatable_additive_upgrade(self):
        from newsis_field_sales.patches.v0_4_evidence import execute

        key, _ = self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        frappe.set_user("Administrator")

        def before():
            return frappe.db.get_value(
                "Mobile Sync Transaction",
                key,
                [
                    "event_id",
                    "device",
                    "agent",
                    "digest",
                    "details",
                    "state",
                    "modified",
                    "evidence_expired",
                ],
            )

        original = before()
        for _ in range(2):
            execute()
            self.assertEqual(before(), original)
            self.assertTrue(v1.attendance(self.session_id)["checkin"]["photo"])

    def test_transaction_policy_upgrade_and_default(self):
        frappe.set_user(pilot.MANAGER_USER)
        with patch.dict(frappe.conf, field_sales_mobile=dict(specialOrders=True)):
            data = settings.business_settings()
            self.assertFalse(data["values"]["specialOrders"])
            self.assertTrue(data["values"]["creditSales"])
            self.assertEqual(data["values"]["defaultTransaction"], "invoice")
            v = data["version"]
            for bad in (dict(creditSales=1), dict(specialOrders=True),
                        dict(defaultTransaction="special"), dict(orders=False, defaultTransaction="order")):
                self.assertRaises(frappe.ValidationError, settings.save_business_settings, v, bad, "test")
            settings.save_business_settings(
                v, dict(defaultTransaction="order", creditSales=False), "Pre Orders first"
            )
            frappe.set_user(pilot.REP_USER)
            policy = v1.bootstrap(self.device, "2")["policy"]
            self.assertEqual(policy["defaultTransaction"], "order")
            self.assertFalse(policy["creditSales"] or policy["specialOrders"])
            frappe.set_user(pilot.MANAGER_USER)
            settings.save_business_settings(v + 1, dict(orders=False), "Pause Pre Orders")
            data = settings.business_settings()
            self.assertEqual(data["values"]["defaultTransaction"], "invoice")
            self.assertEqual(data["history"][0]["changes"]["defaultTransaction"], ["order", "invoice"])

    def test_version_history_scope(self):
        self.assertRaises(frappe.PermissionError, settings.business_settings)
        self.assertRaises(
            frappe.PermissionError,
            settings.save_business_settings,
            0,
            {"creditDays": 40},
            "test",
        )
        self.assertRaises(frappe.PermissionError, approvals.approval_inbox)
        frappe.set_user(pilot.MANAGER_USER)
        data = settings.business_settings()
        v = data["version"]
        self.assertEqual(data["values"]["creditDays"], 30)
        for bad in (
            {"creditDays": False},
            {"checkoutMethods": ["Card"]},
            {"chequeDays": 121},
            {"offlineHours": 13},
            {"secret": 1},
            {"approvalRoles": {"overdue": ["Field Salesperson"]}},
        ):
            self.assertRaises(
                frappe.ValidationError, settings.save_business_settings, v, bad, "test"
            )
        settings.save_business_settings(
            v, {"creditDays": 40, "surveys": ["Question"]}, "Approved pilot"
        )
        self.assertRaises(
            frappe.ValidationError,
            settings.save_business_settings,
            v,
            {"creditDays": 44},
            "Stale",
        )
        settings.save_business_settings(v + 1, {"surveys": []}, "Pause survey")
        history = settings.business_settings()["history"]
        self.assertEqual(history[0]["changes"], {"surveys": [["Question"], []]})
        self.assertEqual(history[1]["changes"]["creditDays"], [30, 40])
        frappe.set_user(pilot.REP_USER)
        policy = v1.bootstrap(self.device, "2")["policy"]
        self.assertEqual(policy["version"], v + 2)
        self.assertEqual(policy["creditDays"], 40)
        self.assertEqual(policy["surveys"], [])
        self.assertNotIn("reportRecipients", policy)
        self.assertFalse(policy["qr"] or policy["cardEnabled"])

    def test_variance_optional_count_cash_approval_and_replay(self):
        counts = dict(self.stock)
        counts[self.sku] += 1
        key, _ = self.send("checkin", dict(stock=counts, **test_route.evidence()))
        self.rejected(
            self.event(
                "checkout", dict(stock={}, cash=0, latitude=7, longitude=80, accuracy=2)
            )
        )
        _, receipt = self.send(
            "checkout", dict(stock={}, cash=0, **test_route.evidence())
        )
        self.assertEqual(
            json.loads(
                frappe.db.get_value("Field Sales Settlement", receipt, "variance")
            ),
            {},
        )
        self.assertRaises(
            frappe.PermissionError, approvals.decide_request, key, "Approved"
        )
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(
            frappe.ValidationError, approvals.decide_request, key, "Rejected", " "
        )
        approvals.decide_request(key, "Rejected", "Recount")
        self.assertRaises(
            frappe.ValidationError, approvals.decide_request, key, "Approved"
        )
        cash = next(
            r for r in approvals.approval_inbox()["rows"] if r["subject"] == receipt
        )
        result = approvals.decide_request(cash["id"], "Approved")
        self.assertEqual(result, approvals.decide_request(cash["id"], "Approved"))
        self.assertEqual(
            frappe.db.get_value("Field Sales Settlement", receipt, "cash_confirmed_by"),
            pilot.MANAGER_USER,
        )
        self.assertEqual(
            len(json.loads(frappe.db.get_value("Field Approval", key, "history"))), 2
        )

    def test_self_approval(self):
        frappe.set_user(pilot.MANAGER_USER)
        ref = approvals.request(
            "stock_discrepancy", self.session_id, "Check counts", {"opening": True}
        )
        self.assertRaises(
            frappe.PermissionError, approvals.decide_request, ref, "Approved"
        )

    def test_expiry_preserves_history_and_holds(self):
        key, _ = self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        self.send("checkout", dict(stock={}, cash=0, **test_route.evidence()))
        frappe.set_user("Administrator")
        dt = "Mobile Sync Transaction"
        digest = frappe.db.get_value(dt, key, "digest")
        frappe.db.set_value(
            dt, key, "creation", frappe.utils.now_datetime() - timedelta(days=91)
        )
        with patch.dict(frappe.conf, field_sales_mobile={"legalHold": True}):
            attendance.expire_evidence()
        self.assertTrue(v1.attendance(self.session_id)["checkin"]["photo"])
        attendance.expire_evidence()
        attendance.expire_evidence()
        self.assertFalse(v1.attendance(self.session_id)["checkin"]["photo"])
        self.assertIsNone(v1.attendance(self.session_id)["checkin"]["location"])
        self.assertEqual(frappe.db.get_value(dt, key, "digest"), digest)
        self.assertTrue(v1.attendance(self.session_id)["checkout"]["photo"])

    def test_vehicle_transfer_only_once_after_approval(self):
        from newsis_field_sales.catalog import inventory

        cfg = frappe.get_single("Field Sales Settings")
        destination = cfg.vehicle_two
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        key, _ = self.send(
            "transfer",
            dict(destination=destination, sku=self.sku, qty=1, reason="Restock"),
        )
        previous = inventory(destination, physical=True).get(self.sku, 0)
        self.assertEqual(
            inventory(cfg.vehicle_one, physical=True)[self.sku], self.stock[self.sku]
        )
        self.send("checkout", dict(stock={}, cash=0, **test_route.evidence()))
        frappe.set_user(pilot.MANAGER_USER)
        result = approvals.decide_request(key, "Approved")
        self.assertEqual(result, approvals.decide_request(key, "Approved"))
        self.assertEqual(
            inventory(cfg.vehicle_one, physical=True)[self.sku],
            self.stock[self.sku] - 1,
        )
        self.assertEqual(inventory(destination, physical=True)[self.sku], previous + 1)

    def test_closing_discrepancy_cannot_bypass_rejection(self):
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        counts = dict(self.stock)
        counts[self.sku] -= 1
        key, _ = self.send(
            "checkout", dict(stock=counts, cash=0, **test_route.evidence())
        )
        frappe.set_user(pilot.MANAGER_USER)
        with patch.dict(frappe.conf, field_sales_pilot=0, field_sales_posting=1):
            self.assertRaises(
                frappe.PermissionError, approvals.decide_request, key, "Approved"
            )
        approvals.decide_request(key, "Rejected", "Recount required")
        self.assertRaises(
            frappe.ValidationError, v1.approve_adjustment, self.session_id, "Recount"
        )
