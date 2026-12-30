"""Rollback-only posting faults on the guarded ERPNext training fixture."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.wrappers import Request

from newsis_field_sales import approvals, catalog, finance, pilot, recovery
from newsis_field_sales.access import FieldConflict, cents
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestFinancialSync(IntegrationTestCase):
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    sale = route.TestRoute.sale
    send = route.TestRoute.send

    def setUp(self):
        route.TestRoute.setUp(self)
        self.send("checkin", dict(stock=self.stock, **route.evidence()))

    def approve(self, review):
        frappe.set_user(pilot.MANAGER_USER)
        try:
            return approvals.decide_request(review, "Approved")
        finally:
            frappe.set_user(pilot.REP_USER)

    def request(self):
        return patch.object(frappe.local, "request", Request.from_values(method="POST"), create=True)

    def assert_balanced(self, voucher, amount=None):
        rows = frappe.get_all("GL Entry", filters=dict(voucher_no=voucher, is_cancelled=0),
                              fields=["debit", "credit"])
        debit = sum(cents(row.debit) for row in rows)
        self.assertGreater(debit, 0)
        self.assertEqual(debit, sum(cents(row.credit) for row in rows))
        if amount is not None:
            self.assertEqual(debit, amount)

    def ledger_counts(self):
        return {dt: frappe.db.count(dt) for dt in (
            "Sales Invoice", "Payment Entry", "Stock Ledger Entry", "GL Entry", "Payment Ledger Entry",
            "Mobile Sync Transaction", "Cheque Register",
        )}

    def test_lost_invoice_ack_and_late_conflict_backup(self):
        event = self.event("sale", self.sale(2))
        recovery.backup_pending(event)
        with self.request():
            first = v1.push(event)
            counts = self.ledger_counts()
            retry = v1.push(event)
        bill = first["reference"]
        self.assertEqual(retry, dict(reference=bill, eventId=event["id"]))
        self.assertEqual(first, retry)
        self.assertEqual(self.ledger_counts(), counts)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertEqual(frappe.db.get_value("Sales Invoice", bill, "docstatus"), 1)
        self.assertEqual(frappe.get_all("Stock Ledger Entry", filters={"voucher_no": bill},
                                       pluck="actual_qty"), [-2])
        self.assert_balanced(bill)
        self.assert_balanced(frappe.db.get_value("Payment Entry", dict(docstatus=1)), self.rate)
        self.assertEqual(recovery.backup_pending(event, conflict=True), {"state": "Recorded"})
        self.assertFalse(frappe.db.exists(recovery.UPLOAD, event["id"]))
        self.assertRaises(frappe.ValidationError, recovery.backup_pending,
                          dict(event, payload=self.sale(1)))
        self.assertEqual(v1.push(event)["reference"], bill)
        self.assertEqual(self.ledger_counts(), counts)

    def test_policy_tightens_after_approval_without_rewriting_the_offline_sale(self):
        event = self.event("sale", dict(self.sale(1), offline=True))
        event.update(offline=True, offlinePermit=v1.register(self.device)["offlinePermit"])
        digest = recovery.event_digest(event)
        prior = recovery.backup_pending(event, conflict=True)["review"]
        self.approve(prior)
        before = self.ledger_counts()
        with patch.dict(frappe.conf, field_sales_mobile=dict(offlineTransactionLimit=self.rate - 1)):
            with self.request():
                blocked = v1.push(event)
        self.assertEqual(blocked["state"], "Pending")
        self.assertNotEqual(blocked["conflict"], prior)
        self.assertEqual(self.ledger_counts(), before)
        self.assertEqual(v1.push(event), blocked)
        self.approve(blocked["conflict"])
        receipt = v1.push(event)
        self.assertEqual(v1.push(event), receipt)
        self.assertEqual(recovery.event_digest(event), digest)
        self.assertEqual(cents(frappe.db.get_value("Sales Invoice", receipt["reference"], "grand_total")), self.rate)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)

    def test_amendment_does_not_redirect_original_receipts_or_offline_collections(self):
        event = self.event("sale", dict(self.sale(1), cash=0))
        original = v1.push(event)["reference"]
        payment = self.event("payment", dict(
            customerId=self.customer, method="Cash", amount=self.rate,
            allocations=[dict(invoiceId=event["id"], amount=self.rate)],
        ))
        recovery.backup_pending(payment)
        frappe.set_user("Administrator")
        source = frappe.get_doc("Sales Invoice", original)
        source.cancel()
        replacement = frappe.copy_doc(source)
        replacement.docstatus = 0
        replacement.amended_from = original
        replacement.insert()
        replacement.reload()
        replacement.submit()
        frappe.set_user(pilot.REP_USER)
        before = self.ledger_counts()
        for _ in range(2):
            self.assertEqual(v1.push(event)["reference"], original)
            updates = v1.bootstrap(self.device, "2", invoiceChanges="1")
            self.assertEqual(updates["cancelled"], [dict(reference=original, customerId=self.customer)])
            current = v1.bootstrap(self.device, "2")
            self.assertEqual([row["reference"] for row in current["invoices"]], [replacement.name])
            self.assertEqual(current["invoices"][0]["outstanding"], self.rate)
        self.assertRaises(frappe.ValidationError, v1.push, payment)
        self.assertTrue(frappe.db.exists(recovery.UPLOAD, payment["id"]))
        self.assertEqual(self.ledger_counts(), before)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 1)
        self.assert_balanced(replacement.name)

    def test_post_payment_fault_rolls_back_and_requires_fresh_approval(self):
        event = self.event("sale", self.sale(2))
        first = recovery.backup_pending(event, conflict=True)["review"]
        self.approve(first)
        before = self.ledger_counts()
        receive = finance.receive

        def after_submit(*args):
            entry = receive(*args)
            self.assert_balanced(entry.name, self.rate)
            self.assert_balanced(entry.references[0].reference_name)
            self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 2)
            raise FieldConflict("Traceback: simulated internal error")

        with patch.object(finance, "receive", side_effect=after_submit):
            failed = v1.push(event)
        self.assertEqual(self.ledger_counts(), before)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])
        self.assertEqual(failed["state"], "Pending")
        self.assertNotEqual(first, failed["conflict"])
        self.assertNotIn("Traceback", failed["reason"])
        self.assertNotIn("internal error", frappe.db.get_value("Field Approval", failed["conflict"], "reason"))
        self.approve(first)
        self.assertEqual(v1.push(event), failed)
        self.assertNotIn(event["id"], v1.register(self.device)["approvedIds"])
        self.approve(failed["conflict"])
        self.assertEqual(v1.push(event), v1.push(event))
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)

    def test_approved_http_replay_validation_fault_cannot_reuse_grant(self):
        event = self.event("sale", self.sale(1))
        old = recovery.backup_pending(event, conflict=True)["review"]
        self.approve(old)
        before = self.ledger_counts()
        def reject(*args):
            frappe.throw(frappe._("private detail"))

        with self.request(), patch.object(finance, "receive", side_effect=reject):
            failed = v1.push(event)
        self.assertEqual(self.ledger_counts(), before)
        self.assertNotIn("private detail", failed["reason"])
        self.assertNotIn("private detail", str(frappe.local.message_log))
        self.assertNotEqual(old, failed["conflict"])
        self.approve(old)
        self.assertEqual(v1.push(event), failed)
        self.assertNotIn(event["id"], v1.register(self.device)["approvedIds"])
        self.approve(failed["conflict"])
        self.assertEqual(v1.push(event), v1.push(event))

    def test_stale_checkpoint_cannot_restore_superseded_approval_for_same_uuid(self):
        event = self.event("sale", self.sale(1))
        key = event["id"]
        prior = recovery.backup_pending(event, conflict=True)["review"]
        self.approve(prior)
        with patch.object(finance, "receive", side_effect=FieldConflict("Pricing changed or requires review")):
            failed = v1.push(event)
        current = failed["conflict"]
        self.assertNotEqual(prior, current)
        self.assertEqual(failed["reason"], "Pricing changed or requires review")
        # Simulate an out-of-date checkpoint with a valid grant, device and digest.
        frappe.db.set_value(recovery.UPLOAD, key, dict(review=prior, state="Approved"))
        self.assertNotIn(key, v1.register(self.device)["approvedIds"])
        self.assertRaises(frappe.ValidationError, v1.push, event)
        self.assertFalse(frappe.db.count("Sales Invoice"))
        frappe.db.set_value(recovery.UPLOAD, key, dict(review=current, state="Pending"))
        self.approve(current)
        self.assertIn(key, v1.register(self.device)["approvedIds"])
        self.assertEqual(v1.push(event), v1.push(event))

    def test_cancelled_cash_vouchers_do_not_inflate_shift_handover(self):
        _, bill = self.send("sale", self.sale(2))
        _, standalone = self.send("payment", dict(customerId=self.customer, amount=self.rate,
                                                  method="Cash", allocations=[]))
        self.send("payment", dict(customerId=self.customer, amount=150, method="Cash", allocations=[]))
        frappe.set_user("Administrator")
        immediate = frappe.db.get_value("Payment Entry Reference", dict(reference_name=bill), "parent")
        for name in (immediate, standalone):
            frappe.get_doc("Payment Entry", name).cancel()
            self.assertFalse(frappe.db.count("GL Entry", dict(voucher_no=name, is_cancelled=0)))
        self.assertEqual(frappe.db.get_value("Sales Invoice", bill, "docstatus"), 1)
        frappe.set_user(pilot.REP_USER)
        _, settlement = self.send("checkout", dict(cash=150, **route.evidence()))
        row = frappe.get_doc("Field Sales Settlement", settlement)
        self.assertEqual((cents(row.expected), cents(row.difference), row.state), (150, 0, "Balanced"))

    def test_approved_damaged_replacement_cannot_overdraw_vehicle(self):
        frappe.set_user("Administrator")
        product = frappe.get_doc("Item", self.sku)
        product.allow_negative_stock = 1
        product.save()
        frappe.clear_document_cache("Item", self.sku)
        self.addCleanup(frappe.clear_document_cache, "Item", self.sku)
        frappe.set_user(pilot.REP_USER)
        sale, _ = self.send("sale", self.sale(1))
        _, request = self.send("return", dict(invoiceId=sale, sku=self.sku, qty=1, reason="Damaged",
                                               damaged=True, resolution="replacement"))
        self.send("sale", dict(self.sale(self.stock[self.sku] - 1), cash=self.rate * (self.stock[self.sku] - 1)))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 0)
        before = self.ledger_counts()
        with self.assertRaisesRegex(frappe.ValidationError, "Replenish"):
            self.approve(request)
        self.assertEqual(frappe.db.get_value("Field Approval", request, "state"), "Pending")
        self.assertEqual(self.ledger_counts(), before)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 0)

    def test_competing_allocations_lock_and_recheck_current_outstanding(self):
        sale, bill = self.send("sale", dict(self.sale(1), cash=0))
        payload = dict(customerId=self.customer, method="Cash", amount=self.rate,
                       allocations=[dict(invoiceId=sale, amount=self.rate)])
        first = self.event("payment", payload)
        contender = self.event("payment", payload)
        recovery.backup_pending(contender)
        with self.primary_connection(), self.secondary_connection():
            frappe.set_user(pilot.REP_USER)
            with self.primary_connection():
                result = v1.push(first)
            self.assertIsNone(frappe.db.get_value("Customer", self.customer,
                                                  for_update=True, skip_locked=True))
        self.assertEqual(v1.push(first), result)
        before = self.ledger_counts()
        blocked = v1.push(contender)
        self.assertEqual(blocked["state"], "Pending")
        self.assertEqual(v1.push(contender), blocked)
        self.assertEqual(self.ledger_counts(), before)
        self.assert_balanced(result["reference"], self.rate)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertEqual(frappe.db.get_value("Sales Invoice", bill, "outstanding_amount"), 0)

    def test_paid_and_free_lines_and_previous_shift_reversal(self):
        sale = self.sale(1)
        sale["lines"].append(dict(sale["lines"][0], freeIssue=True, qty=self.stock[self.sku]))
        route.TestRoute.rejected(self, self.event("sale", sale), FieldConflict)
        self.assertFalse(frappe.db.count("Sales Invoice"))
        sale["lines"][1]["qty"] = 1
        event, bill = self.send("sale", sale)
        payment = frappe.db.get_value("Payment Entry Reference", dict(reference_name=bill), "parent")
        _, old = self.send("checkout", dict(cash=self.rate, **route.evidence()))
        self.session_id = route.key()
        self.send("checkin", dict(stock=catalog.inventory(pilot.WAREHOUSE, physical=True), **route.evidence()))
        self.send("sale", self.sale(1))
        frappe.set_user("Administrator")
        frappe.get_doc("Payment Entry", payment).cancel()
        frappe.get_doc("Sales Invoice", bill).cancel()
        frappe.set_user(pilot.REP_USER)
        for _ in range(2):
            movement = v1.bootstrap(self.device, "2")["policy"]["returnStock"]
            self.assertEqual(movement["cancelledSales"], [event])
            self.assertEqual(movement["changes"], [dict(sku=self.sku, qty=2)])
        legs = frappe.get_all("Stock Ledger Entry", filters=dict(voucher_no=bill), pluck="actual_qty")
        self.assertEqual(sorted(legs), [-1, -1, 1, 1])
        self.assertFalse(frappe.db.count("GL Entry", dict(voucher_no=["in", [bill, payment]], is_cancelled=0)))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 1)
        _, current = self.send("checkout", dict(cash=self.rate, **route.evidence()))
        for shift in (current, old):
            row = frappe.get_doc("Field Sales Settlement", shift)
            self.assertEqual((cents(row.expected), cents(row.difference)), (self.rate, 0))

    def test_previous_shift_unload_cancelled_after_checkin(self):
        self.send("checkout", dict(cash=0, **route.evidence()))
        frappe.set_user(pilot.MANAGER_USER)
        move = v1.transfer(route.key(), pilot.WAREHOUSE, "Unload", {self.sku: 2})["reference"]
        frappe.set_user(pilot.REP_USER)
        self.session_id = route.key()
        self.send("checkin", dict(stock=catalog.inventory(pilot.WAREHOUSE, physical=True), **route.evidence()))
        self.assertEqual(v1.register(self.device)["transferRevision"], "")
        frappe.set_user("Administrator")
        frappe.get_doc("Stock Entry", move).cancel()
        frappe.set_user(pilot.REP_USER)
        legs = frappe.get_all("Stock Ledger Entry", filters=dict(voucher_no=move, warehouse=pilot.WAREHOUSE),
                              pluck="actual_qty")
        self.assertEqual(sorted(legs), [-2, 2])
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])
        revision = v1.register(self.device)["transferRevision"]
        self.assertTrue(revision)
        for _ in range(2):
            result = v1.bootstrap(self.device, "2")["policy"]["returnStock"]
            self.assertEqual(result["changes"], [dict(sku=self.sku, qty=2)])
            self.assertEqual(result["transferRevision"], revision)
        self.send("checkout", dict(cash=0, **route.evidence()))
        self.session_id = route.key()
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        self.assertEqual(v1.bootstrap(self.device, "2")["policy"]["returnStock"]["changes"], [])

    def test_manager_transfer_lost_ack_with_stale_snapshot(self):
        self.send("checkout", dict(cash=0, **route.evidence()))
        frappe.set_user(pilot.MANAGER_USER)
        args = (route.key(), pilot.WAREHOUSE, "Unload", {self.sku: 2})
        move = v1.transfer(*args)
        before = self.ledger_counts()
        exists = frappe.db.exists

        def stale(doctype, *params, **kwargs):
            if doctype == "Vehicle Loading Sheet" and not kwargs.get("for_update"):
                return None
            return exists(doctype, *params, **kwargs)

        with patch.object(frappe.db, "exists", side_effect=stale):
            self.assertEqual(v1.transfer(*args), move)
            self.assertRaises(frappe.ValidationError, v1.transfer, *args[:3], {self.sku: 1})
        self.assertEqual(self.ledger_counts(), before)
        self.assertEqual(frappe.db.count("Vehicle Loading Sheet"), 1)
        self.assertEqual(frappe.db.count("Stock Ledger Entry", dict(voucher_no=move["reference"])), 2)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 2)
