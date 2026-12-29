"""Disposable sales-test.local only. The route fixture rolls back each test."""

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot, reporting
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestSupervisorReports(IntegrationTestCase):
    setUp = route.TestRoute.setUp
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    send = route.TestRoute.send
    sale = route.TestRoute.sale

    def test_access_and_period(self):
        day = str(reporting._today())
        self.assertRaises(
            frappe.PermissionError, v1.supervisor_reports, "daily", day, day
        )
        frappe.set_user(pilot.MANAGER_USER)
        for name, start in (
            ("unknown", day),
            ("daily", "invalid"),
            ("stock", "1900-01-01"),
        ):
            self.assertRaises(
                frappe.ValidationError, v1.supervisor_reports, name, start, day
            )

    def test_reports_on_replay(self):
        route.approve_training_bank()
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        other = next(
            p
            for p in self.data["products"]
            if p["sku"] != self.sku and p["stock"] > 0 and p["price"] > 0
        )
        payload = self.sale(4)
        payload["lines"].append(
            dict(sku=other["sku"], qty=1, price=other["price"], taxBps=0, discountBps=0)
        )
        payload["total"] += other["price"]
        sale = self.event("sale", payload)
        sale["stopId"] = sale["id"]
        invoice = v1.push(sale)["reference"]
        self.assertEqual(invoice, v1.push(sale)["reference"])
        photo = route.evidence()["photo"]
        payment = self.event(
            "payment",
            dict(
                customerId=self.customer,
                method="Cheque",
                amount=self.rate,
                allocations=[dict(invoiceId=sale["id"], amount=self.rate)],
                bank="Training Bank",
                branch="Kandy",
                chequeDate=frappe.utils.today(),
                chequeNo="00017",
                photo=photo,
                backPhoto=photo,
            ),
        )
        payment["stopId"] = sale["id"]
        receipt = v1.push(payment)["reference"]
        self.assertEqual(receipt, v1.push(payment)["reference"])
        self.send(
            "visit",
            dict(
                customerId=self.customer,
                arrival=route.timestamp(),
                outcome="closed",
                remark="Closed",
                sequenceReason="Arranged stop",
                **route.evidence(),
            ),
        )
        _, approval = self.send(
            "return",
            dict(
                invoiceId=invoice,
                sku=self.sku,
                qty=1,
                damaged=False,
                reason="Wrong pack",
                category="Incorrect item",
                additionalItems=[dict(sku=other["sku"], qty=1)],
                photo=photo,
            ),
        )
        frappe.set_user(pilot.MANAGER_USER)
        day = str(reporting._today())

        def rows(name):
            return v1.supervisor_reports(name, day, day)["rows"]

        linked = [r for r in rows("linked") if r["Invoice"] == invoice]
        self.assertEqual(len(linked), 1)
        self.assertEqual(linked[0]["Payment"], receipt)
        self.assertIn("Cheque", linked[0]["Method"])
        from base64 import b64decode
        for kind, signature in (("xlsx", b"PK"), ("pdf", b"%PDF")):
            result = v1.supervisor_reports("cheques", day, day, kind, {"Receipt": receipt})
            self.assertTrue(b64decode(result["content"]).startswith(signature))
        self.assertEqual(
            sum(r["Visit"] == linked[0]["Visit"] for r in rows("daily")), 1
        )
        self.assertTrue(
            any(r["Outcome"] == "closed" and r["Visits"] >= 1 for r in rows("outcomes"))
        )
        (cheque,) = [r for r in rows("cheques") if r["Receipt"] == receipt]
        self.assertEqual(
            (cheque["Amount (cents)"], cheque["Bank"], cheque["Status"]),
            (self.rate, "Training Bank", "Received"),
        )
        self.assertNotIn("00017", cheque.values())
        requests = [r for r in rows("returns") if r["Approval"] == approval]
        self.assertCountEqual([r["Item"] for r in requests], [self.sku, other["sku"]])
        request = next(r for r in requests if r["Item"] == self.sku)
        self.assertEqual(
            (request["Invoice"], request["Item"], request["Status"]),
            (invoice, self.sku, "Pending"),
        )
        self.assertTrue(
            any(r["Type"] == "Balance" and r["Item"] == self.sku for r in rows("stock"))
        )

    def test_automatic_order_visit(self):
        from unittest.mock import patch

        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        order = self.sale(1)
        del order["reference"], order["cash"]
        order.update(
            delivery=frappe.utils.today(), special=False, reason="Office review"
        )
        event = self.event("order", order)
        event["stopId"] = event["id"]
        with patch.dict(
            frappe.conf,
            field_sales_mobile=dict(
                orders=True, specialOrders=True, submitOrders=False
            ),
        ):
            reference = v1.push(event)["reference"]
            self.assertEqual(reference, v1.push(event)["reference"])
        frappe.set_user(pilot.MANAGER_USER)
        day = str(reporting._today())
        rows = v1.supervisor_reports("linked", day, day)["rows"]
        self.assertEqual(sum(r["Order"] == reference for r in rows), 1)
