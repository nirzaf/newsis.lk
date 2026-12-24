"""Run only on the disposable sales-test.local fixture used by test_route."""

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot, reporting
from newsis_field_sales.access import scope
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestReporting(IntegrationTestCase):
    # Reuse the pilot guard, device approval, unique IDs, replay and rollback.
    setUp = route.TestRoute.setUp
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    send = route.TestRoute.send
    sale = route.TestRoute.sale

    def test_posted_totals_and_access(self):
        self.assertNotIn("report", self.data)
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        invoice, _ = self.send("sale", self.sale(4))
        # Same amount as checkout cash, allocated to that same invoice.
        self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cash",
                amount=self.rate,
                allocations=[dict(invoiceId=invoice, amount=self.rate)],
            ),
        )
        self.send(
            "return",
            dict(invoiceId=invoice, sku=self.sku, qty=1, damaged=False, reason="test"),
        )
        transfer, _ = self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Bank",
                bank="Training",
                amount=self.rate,
                allocations=[dict(invoiceId=invoice, amount=self.rate)],
                photo=route.evidence()["photo"],
            ),
        )
        snapshot = v1.bootstrap(self.device, "2", "full")
        report = snapshot["report"]
        self.assertEqual(
            report["days"],
            [
                dict(
                    date=report["end"],
                    sales=3 * self.rate,
                    collections=2 * self.rate,
                    invoices=1,
                    cancelled=0,
                )
            ],
        )
        ctx = scope(self.device)
        self.assertEqual(
            reporting.download(ctx, dict(snapshot, customers=[]))["days"], []
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.download,
            ctx,
            dict(snapshot, readOnly=True),
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.download,
            ctx,
            dict(snapshot, route="different"),
        )
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(frappe.ValidationError, reporting.download, ctx, snapshot)
        v1.verify_collection(transfer, "Cleared")
        frappe.set_user(pilot.REP_USER)
        latest = v1.bootstrap(self.device, "2", snapshot["revisions"])
        self.assertEqual(latest["report"]["days"][0]["collections"], 3 * self.rate)
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Revoked")
        frappe.set_user(pilot.REP_USER)
        self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device, "2")
