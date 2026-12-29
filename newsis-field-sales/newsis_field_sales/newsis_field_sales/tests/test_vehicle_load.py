"""Disposable ERPNext site only. Check on-duty receipts and stock ledger effects."""

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, pilot, settings
from newsis_field_sales.api import v1
from newsis_field_sales.catalog import inventory
from newsis_field_sales.stock import transfer
from . import test_route


class TestVehicleLoad(IntegrationTestCase):
    tearDown = test_route.TestRoute.tearDown
    send = test_route.TestRoute.send
    event = test_route.TestRoute.event
    rejected = test_route.TestRoute.rejected

    def setUp(self):
        test_route.TestRoute.setUp(self)
        cfg = frappe.get_single("Field Sales Settings")
        self.source = cfg.finished
        self.target = self.data["warehouse"]
        self.skus = [sku for sku, qty in self.stock.items() if qty >= 6][:2]
        self.assertEqual(len(self.skus), 2)
        frappe.set_user(pilot.MANAGER_USER)
        transfer(pilot.MANAGER_USER, test_route.key(), self.target, "Unload",
                 {sku: 5 for sku in self.skus})
        frappe.set_user(pilot.REP_USER)
        self.before = inventory(self.target, physical=True)
        self.free = inventory(self.source)
        self.send("checkin", dict(stock=self.before, **test_route.evidence()))
        self.payload = dict(source=self.source, destination=self.target,
                            lines=[dict(sku=sku, qty=i + 1) for i, sku in enumerate(self.skus)])

    def check_posted(self, reference):
        doc = frappe.get_doc("Stock Entry", reference)
        self.assertEqual((doc.docstatus, doc.purpose), (1, "Material Transfer"))
        self.assertEqual(len(doc.items), 2)
        for line in self.payload["lines"]:
            sku, qty = line["sku"], line["qty"]
            self.assertEqual(inventory(self.target, physical=True)[sku], self.before[sku] + qty)
            self.assertEqual(inventory(self.source)[sku], self.free[sku] - qty)

    def test_on_duty_warehouse_approval(self):
        key, reference = self.send("load", self.payload)
        self.assertEqual(reference, key)
        self.assertEqual(inventory(self.target, physical=True), self.before)
        self.assertRaises(frappe.PermissionError, approvals.decide_request, key, "Approved")
        frappe.set_user(pilot.MANAGER_USER)
        receipt = approvals.decide_request(key, "Approved")
        self.assertEqual(receipt, approvals.decide_request(key, "Approved"))
        self.check_posted(receipt["result"])
        frappe.set_user(pilot.REP_USER)
        snapshot = v1.bootstrap(self.device, "2")["policy"]
        notice = next(n for n in snapshot["notices"] if n["id"] == key)
        self.assertEqual(notice["result"], receipt["result"])
        self.assertTrue(snapshot["returnStock"]["transferRevision"])

    def test_insufficient_or_invalid_load(self):
        self.rejected(self.event("load", dict(self.payload, destination=self.source)))
        self.rejected(self.event("load", dict(self.payload, lines=self.payload["lines"] * 2)))
        self.payload["lines"][1]["qty"] = self.free[self.skus[1]] + 1
        with self.assertRaisesRegex(frappe.ValidationError, "Insufficient unreserved depot stock"):
            v1.push(self.event("load", self.payload))
        self.assertEqual(inventory(self.target, physical=True), self.before)

    def test_offline_immediate_receipt_replay(self):
        frappe.set_user(pilot.MANAGER_USER)
        settings.save_business_settings(settings.business_settings()["version"],
                                        {"immediateVehicleLoad": True}, "Test immediate load")
        frappe.set_user(pilot.REP_USER)
        event = self.event("load", self.payload)
        event.update(offline=True, offlinePermit=v1.register(self.device)["offlinePermit"])
        result = v1.push(event)
        self.assertEqual(v1.push(event), result)
        self.assertFalse(frappe.db.exists("Field Approval", event["id"]))
        self.check_posted(result["reference"])
