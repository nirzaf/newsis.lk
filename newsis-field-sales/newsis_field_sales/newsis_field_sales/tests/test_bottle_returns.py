"""Bottle return acceptance tests (spec section 10) on the guarded, disposable training site.

Run on the isolated test site only: bench --site sales-test.local run-tests
--module newsis_field_sales.tests.test_bottle_returns
"""

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot
from newsis_field_sales.access import cents
from newsis_field_sales.api import v1
from newsis_field_sales.catalog import inventory
from newsis_field_sales.tests import test_route as route

EMPTIES = "LORRY 1 DAG EMPTIES - NCH"
TRANSIT = "BOTTLES IN TRANSIT - NCH"
AWAITING = "BOTTLE STORE AWAITING INSPECTION - NCH"
STORE = "BOTTLE STORE - NCH"


def due(invoice):
    return cents(frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"))


def balance(warehouse, sku):
    return inventory(warehouse, physical=True).get(sku, 0)


class TestBottleReturns(IntegrationTestCase):
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    send = route.TestRoute.send
    rejected = route.TestRoute.rejected

    def setUp(self):
        route.TestRoute.setUp(self)
        frappe.set_user("Administrator")
        pilot.seed_bottles()
        frappe.set_user(pilot.REP_USER)
        self.data = v1.bootstrap(self.device, "2")
        self.customer = self.data["customers"][0]["id"]
        self.stock = {i["sku"]: i["stock"] for i in self.data["products"]}
        product = next(p for p in self.data["products"] if p["stock"] >= 5 and not p["catalogOnly"])
        self.sku, self.rate = product["sku"], product["price"]
        self.types = {t["sku"]: t for t in self.data["policy"]["bottleTypes"]}
        self.send("checkin", dict(stock=self.stock, **route.evidence()))

    def bottles(self, sku, qty, value=None, **extra):
        base = self.types[sku]["baseValue"]
        return dict(sku=sku, qty=qty, baseValue=base, value=base if value is None else value, **extra)

    def sale(self, rows, count=3):
        total = count * self.rate
        credit = sum(r["qty"] * r["value"] for r in rows)
        return dict(
            customerId=self.customer,
            reference="TEST-" + route.key(),
            cash=total - credit,
            total=total,
            lines=[dict(sku=self.sku, qty=count, price=self.rate, taxBps=0, discountBps=0)],
            bottleReturns=rows,
        )

    def posted(self, event_id):
        return frappe.get_doc("Bottle Return", event_id)

    def test_snapshot_lists_types_and_vehicle_balance(self):
        policy = self.data["policy"]
        self.assertEqual(
            [t["sku"] for t in policy["bottleTypes"]],
            ["PKG-BTL-005", "PKG-BTL-010", "PKG-BTL-060", "PKG-BTL-100", "PKG-BTL-200"],
        )
        self.assertEqual(policy["bottleStock"]["PKG-BTL-100"], 0)
        self.assertNotIn("PKG-BTL-100", self.stock, "Bottles never join the saleable allocation")

    def test_1_multiple_sizes_on_one_invoice(self):
        rows = [self.bottles("PKG-BTL-005", 10), self.bottles("PKG-BTL-100", 4)]
        event_id, invoice = self.send("sale", self.sale(rows))
        doc = self.posted(event_id)
        self.assertEqual(doc.sales_invoice, invoice)
        self.assertEqual(
            {row.item_code: (row.qty, cents(row.credit)) for row in doc.items},
            {"PKG-BTL-005": (10, 10 * 200), "PKG-BTL-100": (4, 4 * 1200)},
        )
        self.assertEqual(cents(doc.total_credit), 2000 + 4800)
        self.assertEqual(cents(doc.net_payable), cents(doc.invoice_total) - 6800)
        self.assertEqual(due(invoice), 0)
        for field in ("customer", "agent", "vehicle", "occurred", "journal_entry", "stock_entry"):
            self.assertTrue(doc.get(field), field)

    def test_2_edited_value_keeps_master(self):
        rows = [self.bottles("PKG-BTL-100", 5, value=1000, reason="Scratched labels")]
        event_id, invoice = self.send("sale", self.sale(rows))
        row = self.posted(event_id).items[0]
        self.assertEqual((cents(row.base_value), cents(row.return_value), cents(row.difference)), (1200, 1000, -200))
        self.assertEqual(cents(row.credit), 5000)
        self.assertEqual(row.reason, "Scratched labels")
        self.assertEqual(cents(frappe.db.get_value("Bottle Type", "PKG-BTL-100", "base_value")), 1200)
        again = v1.bootstrap(self.device, "2")["policy"]["bottleTypes"]
        self.assertEqual(next(t for t in again if t["sku"] == "PKG-BTL-100")["baseValue"], 1200)

    def test_3_vehicle_stock_increases_once(self):
        before = balance(EMPTIES, "PKG-BTL-060")
        sale_stock = balance(pilot.WAREHOUSE, "PKG-BTL-060")
        event = self.event("sale", self.sale([self.bottles("PKG-BTL-060", 7)]))
        first = v1.push(event)
        self.assertEqual(v1.push(event), first)
        self.assertEqual(v1.push(event), first)
        self.assertEqual(balance(EMPTIES, "PKG-BTL-060"), before + 7)
        self.assertEqual(balance(pilot.WAREHOUSE, "PKG-BTL-060"), sale_stock)
        self.assertEqual(frappe.db.count("Bottle Return", {"event_id": event["id"]}), 1)

    def test_4_offline_retry_posts_no_duplicate(self):
        payload = self.sale([self.bottles("PKG-BTL-200", 2)])
        payload["offline"] = True
        broken = self.event("sale", {**payload, "bottleReturns": [self.bottles("PKG-BTL-200", 2, value=10**9)]})
        self.rejected(broken)
        self.assertFalse(frappe.db.exists("Bottle Return", broken["id"]))
        event = self.event("sale", payload)
        event["id"] = broken["id"]
        reference = v1.push(event)["reference"]
        journals = frappe.db.count("Journal Entry Account", {"reference_name": reference, "docstatus": 1})
        for _ in range(3):
            self.assertEqual(v1.push(event)["reference"], reference)
        self.assertEqual(frappe.db.count("Journal Entry Account", {"reference_name": reference, "docstatus": 1}), journals)
        self.assertEqual(balance(EMPTIES, "PKG-BTL-200"), 2)

    def test_5_transfer_awaits_storekeeper(self):
        self.send("sale", self.sale([self.bottles("PKG-BTL-100", 6)]))
        transfer_id, entry = self.send("bottle_transfer", dict(lines=[dict(sku="PKG-BTL-100", qty=6)]))
        doc = frappe.get_doc("Bottle Transfer", transfer_id)
        self.assertEqual(doc.state, "Pending Acceptance")
        self.assertEqual(frappe.db.get_value("Stock Entry", entry, "docstatus"), 1)
        self.assertEqual(balance(EMPTIES, "PKG-BTL-100"), 0)
        self.assertEqual(balance(TRANSIT, "PKG-BTL-100"), 6)
        self.assertEqual(balance(AWAITING, "PKG-BTL-100"), 0)
        status = v1.bootstrap(self.device, "2")["policy"]["bottleTransfers"][0]
        self.assertEqual((status["id"], status["status"]), (transfer_id, "Pending Acceptance"))
        self.rejected(self.event("bottle_transfer", dict(lines=[dict(sku="PKG-BTL-100", qty=1)])))
        self.assertRaises(frappe.PermissionError, v1.bottle_accept, transfer_id, {"PKG-BTL-100": 6})

    def test_6_short_receipt_records_shortage(self):
        self.send("sale", self.sale([self.bottles("PKG-BTL-100", 10)]))
        transfer_id, _ = self.send("bottle_transfer", dict(lines=[dict(sku="PKG-BTL-100", qty=10)]))
        frappe.set_user(pilot.MANAGER_USER)
        result = v1.bottle_accept(transfer_id, {"PKG-BTL-100": 8}, "Two missing")
        self.assertEqual(v1.bottle_accept(transfer_id, {"PKG-BTL-100": 8}, "Two missing"), result)
        self.assertEqual(result["status"], "Accepted")
        self.assertEqual(result["lines"][0], dict(sku="PKG-BTL-100", sent=10, received=8, accepted=8, shortage=2, excess=0))
        self.assertEqual(balance(AWAITING, "PKG-BTL-100"), 8)
        self.assertEqual(balance(TRANSIT, "PKG-BTL-100"), 0)
        doc = frappe.get_doc("Bottle Transfer", transfer_id)
        self.assertTrue(doc.shortage_entry and doc.receipt_entry and doc.accepted_by == pilot.MANAGER_USER)
        report = v1.bottle_report("transfers")["rows"]
        self.assertIn((transfer_id, 10, 8, 2), [(r["id"], r["sent"], r["received"], r["shortage"]) for r in report])

    def test_7_uninspected_bottles_cannot_be_issued(self):
        self.send("sale", self.sale([self.bottles("PKG-BTL-100", 5)]))
        transfer_id, _ = self.send("bottle_transfer", dict(lines=[dict(sku="PKG-BTL-100", qty=5)]))
        frappe.set_user(pilot.MANAGER_USER)
        v1.bottle_accept(transfer_id, {"PKG-BTL-100": 5})
        frappe.set_user("Administrator")
        for purpose in ("Material Issue", "Material Transfer"):
            entry = frappe.get_doc(
                doctype="Stock Entry", company=pilot.COMPANY, stock_entry_type=purpose,
                items=[dict(item_code="PKG-BTL-100", qty=1, s_warehouse=AWAITING,
                            **({"t_warehouse": STORE} if purpose == "Material Transfer" else {}))],
            )
            self.assertRaises(frappe.ValidationError, entry.insert)
        frappe.set_user(pilot.MANAGER_USER)
        inspection = v1.bottle_inspect(route.key(), {"PKG-BTL-100": dict(approved=4, rejected=1)})
        self.assertEqual(inspection["lines"], [dict(sku="PKG-BTL-100", approved=4, rejected=1)])
        self.assertEqual(balance(STORE, "PKG-BTL-100"), 4)
        self.assertEqual(balance(AWAITING, "PKG-BTL-100"), 0)
        frappe.set_user("Administrator")
        issue = frappe.get_doc(
            doctype="Stock Entry", company=pilot.COMPANY, stock_entry_type="Material Issue",
            items=[dict(item_code="PKG-BTL-100", qty=4, s_warehouse=STORE)],
        )
        issue.insert()
        issue.submit()
        self.assertEqual(balance(STORE, "PKG-BTL-100"), 0)

    def test_8_reversal_runs_exactly_once(self):
        event_id, invoice = self.send("sale", self.sale([self.bottles("PKG-BTL-010", 20)], count=4))
        doc = self.posted(event_id)
        self.assertRaises(frappe.PermissionError, v1.bottle_reverse, event_id, "Wrong count")
        frappe.set_user("Administrator")
        journal = frappe.get_doc("Journal Entry", doc.journal_entry)
        self.assertRaises(frappe.ValidationError, journal.cancel)
        frappe.set_user(pilot.MANAGER_USER)
        before = due(invoice)
        result = v1.bottle_reverse(event_id, "Wrong count")
        self.assertEqual(v1.bottle_reverse(event_id, "Wrong count"), result)
        self.assertEqual(result["status"], "Reversed")
        self.assertEqual(due(invoice), before + 20 * 300)
        self.assertEqual(frappe.db.get_value("Journal Entry", doc.journal_entry, "docstatus"), 2)
        self.assertEqual(frappe.db.get_value("Stock Entry", doc.stock_entry, "docstatus"), 2)
        self.assertEqual(balance(EMPTIES, "PKG-BTL-010"), 0)
        reversed_doc = self.posted(event_id)
        self.assertEqual((reversed_doc.reversed_by, reversed_doc.reversal_reason), (pilot.MANAGER_USER, "Wrong count"))

    def test_8b_invoice_cancellation_reverses_bottles(self):
        event_id, invoice = self.send("sale", self.sale([self.bottles("PKG-BTL-005", 5)]))
        frappe.set_user("Administrator")
        for name in frappe.get_all(
            "Payment Entry Reference", filters={"reference_name": invoice, "docstatus": 1}, pluck="parent"
        ):
            frappe.get_doc("Payment Entry", name).cancel()
        frappe.get_doc("Sales Invoice", invoice).cancel()
        doc = self.posted(event_id)
        self.assertEqual(doc.state, "Reversed")
        self.assertEqual(balance(EMPTIES, "PKG-BTL-005"), 0)

    def test_8c_transferred_bottles_block_reversal(self):
        event_id, _ = self.send("sale", self.sale([self.bottles("PKG-BTL-100", 3)]))
        self.send("bottle_transfer", dict(lines=[dict(sku="PKG-BTL-100", qty=3)]))
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(frappe.ValidationError, v1.bottle_reverse, event_id, "Wrong customer")
        self.assertEqual(self.posted(event_id).state, "Posted")

    def test_master_value_permissions(self):
        self.assertRaises(frappe.PermissionError, v1.bottle_value, "PKG-BTL-100", 1500)
        frappe.set_user(pilot.MANAGER_USER)
        self.assertEqual(v1.bottle_value("PKG-BTL-100", 1500), dict(sku="PKG-BTL-100", baseValue=1500))

    def test_reports(self):
        self.send("sale", self.sale([self.bottles("PKG-BTL-100", 2, value=1100)]))
        frappe.set_user(pilot.MANAGER_USER)
        for name in v1.bottles.REPORTS:
            self.assertIsInstance(v1.bottle_report(name)["rows"], list)
        vehicle = v1.bottle_report("vehicle_stock")["rows"]
        self.assertIn((pilot.WAREHOUSE, "PKG-BTL-100", 2), [(r["vehicle"], r["sku"], r["qty"]) for r in vehicle])
        overrides = v1.bottle_report("overrides")["rows"]
        self.assertEqual([(r["baseValue"], r["value"], r["difference"]) for r in overrides], [(1200, 1100, -100)])
