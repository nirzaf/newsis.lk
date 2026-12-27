"""Rollback-only integration check for the existing disposable sales-test.local site."""

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot, setup_sales
from newsis_field_sales.api import v1
from . import test_route


class TestWebsiteRoute(IntegrationTestCase):
    setUp = test_route.TestRoute.setUp
    tearDown = test_route.TestRoute.tearDown
    send = test_route.TestRoute.send
    event = test_route.TestRoute.event
    sale = test_route.TestRoute.sale
    rejected = test_route.TestRoute.rejected

    def test_reclassification_hides_stale_stop_and_prevents_replay(self):
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        sale = self.event("sale", self.sale(1))
        invoice = v1.push(sale)["reference"]
        frappe.set_user("Administrator")
        # Simulate an old route stop left in place by a customer migration.
        frappe.db.set_value(
            "Customer", self.customer, "customer_group", "Website Retail"
        )
        frappe.set_user(pilot.REP_USER)
        for version in ("1", "2"):
            result = v1.bootstrap(self.device, version)
            self.assertNotIn(self.customer, [row["id"] for row in result["customers"]])
            self.assertNotIn(invoice, [row["id"] for row in result["invoices"]])
        self.assertFalse(frappe.has_permission("Customer", "read", doc=self.customer))
        self.rejected(sale, frappe.PermissionError)
        self.rejected(self.event("sale", self.sale(1)), frappe.PermissionError)
        for kind in ("shared_customer", "out_of_route"):
            payload = dict(request=kind, target=self.customer, reason="Review")
            self.rejected(self.event("customer", payload), frappe.PermissionError)

        frappe.set_user("Administrator")
        shops = setup_sales.options()["customers"]
        self.assertNotIn(self.customer, [row.name for row in shops])
        self.assertTrue(shops)
        dashboard = v1.dashboard()
        self.assertNotIn(sale["id"], [row["id"] for row in dashboard["transactions"]])
        self.assertEqual(frappe.db.get_value("Sales Invoice", invoice, "docstatus"), 1)
