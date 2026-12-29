"""V4 acceptance 4–6. Disposable sales-test.local fixture only."""

import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import attendance, reporting, report_metrics
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestAutomaticVisits(IntegrationTestCase):
    setUp = route.TestRoute.setUp
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    send = route.TestRoute.send
    sale = route.TestRoute.sale
    rejected = route.TestRoute.rejected

    def post(self, kind, payload, stop=None):
        event = self.event(kind, payload)
        event["stopId"] = stop or event["id"]
        result = v1.push(event)
        self.assertEqual(v1.push(event), result)
        tx = frappe.get_doc("Mobile Sync Transaction", event["id"])
        return tx, json.loads(tx.details)["visitId"]

    def test_04_05_sale_payment_replay_sequence_and_retention(self):
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        sale, name = self.post("sale", self.sale(2))
        self.assertEqual(frappe.db.get_value("Customer Visit", name, "outcome"), "sale")
        payment, linked = self.post("payment", dict(
            customerId=self.customer, method="Cash", amount=self.rate,
            allocations=[dict(invoiceId=sale.name, amount=self.rate)],
        ), sale.name)
        self.assertEqual(linked, name)
        self.assertEqual(frappe.db.count("Customer Visit", {"workday": self.session_id}), 1)
        today = reporting._today()
        rows = reporting._visits(reporting._scope(), today, today)
        stop = next(row for row in rows if row.name == name)
        self.assertEqual(stop.sale_events, [sale.name])
        self.assertEqual(stop.sale_cents, 2 * self.rate)
        self.assertIn(payment.reference, stop.references)
        self.assertIn("Cash", stop.methods)
        totals = report_metrics.indicators(v1.bootstrap(self.device, "2", "full")["report"])
        self.assertEqual((totals["visits"], totals["calls"]), (1, 1))
        self.send("visit", dict(customerId=self.data["customers"][1]["id"],
                               outcome="closed", arrival=route.timestamp()))
        attendance._expire_related(sale, json.loads(sale.details))
        self.assertFalse(frappe.db.get_value("Customer Visit", name, "lat"))

    def test_order_and_payment_only(self):
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        order = self.sale(1)
        del order["reference"], order["cash"]
        order.update(delivery=frappe.utils.today(), special=False, reason="Office review")
        with patch.dict(frappe.conf, field_sales_mobile=dict(orders=True, submitOrders=False)):
            _, first = self.post("order", order)
        with patch.dict(frappe.conf, field_sales_mobile=dict(advances=True)):
            _, second = self.post("payment", dict(
                customerId=self.customer, method="Cash", amount=self.rate, allocations=[],
            ))
        self.assertNotEqual(first, second)
        self.assertEqual(frappe.db.get_value("Customer Visit", second, "outcome"), "collection")

    def test_06_optional_evidence_and_follow_up(self):
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        base = dict(customerId=self.customer, arrival=route.timestamp(), outcome="closed",
                    followUp="2099-01-01", sequenceReason="Repeat stop")
        self.rejected(self.event("visit", dict(base, latitude=7)))
        self.rejected(self.event("visit", dict(base, followUp="2099-02-30")))
        with patch.dict(frappe.conf, field_sales_mobile=dict(outcomes=["stock_available"])):
            for outcome in ("closed", "owner_away", "competitor_stock", "stock_available", "other"):
                data = dict(base, outcome=outcome)
                if outcome in ("owner_away", "competitor_stock", "other"):
                    data.update(outcome="no_sale", reasonCode=outcome)
                key, name = self.send("visit", data)
                self.assertEqual(frappe.db.get_value("Customer Visit", name, "outcome"), outcome)
                details = json.loads(frappe.db.get_value("Mobile Sync Transaction", key, "details"))
                self.assertEqual(details["followUp"], base["followUp"])
                self.assertNotIn("latitude", details)
