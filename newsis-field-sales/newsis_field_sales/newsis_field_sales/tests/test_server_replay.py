"""Synthetic, rollback-only replay and queue-fencing tests on sales-test.local."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, catalog, finance, pilot, recovery
from newsis_field_sales.access import FieldConflict, cents
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_recovery, test_route

TX = "Mobile Sync Transaction"


class TestServerReplay(IntegrationTestCase):
    tearDown = test_route.TestRoute.tearDown
    event = test_route.TestRoute.event
    sale = test_route.TestRoute.sale
    send = test_route.TestRoute.send
    replace = test_recovery.TestRecovery.replace

    def setUp(self):
        test_route.TestRoute.setUp(self)
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        self.invoice = self.event("sale", self.sale(1))

    def approve(self, review):
        frappe.set_user(pilot.MANAGER_USER)
        try:
            decision = approvals.decide_request(review, "Approved")
            self.assertEqual(approvals.decide_request(review, "Approved"), decision)
        finally:
            frappe.set_user(pilot.REP_USER)

    def assert_posted_once(self, receipt):
        name = receipt["reference"]
        self.assertEqual(frappe.db.count(TX, dict(kind="sale")), 1)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertEqual(frappe.db.get_value("Sales Invoice", name, "docstatus"), 1)
        self.assertEqual(frappe.db.get_value("Sales Invoice", name, "outstanding_amount"), 0)
        payment = frappe.db.get_value("Payment Entry Reference", {"reference_name": name}, "parent")
        self.assertEqual(frappe.db.get_value("Payment Entry", payment, "docstatus"), 1)
        for voucher in (name, payment):
            rows = frappe.get_all(
                "GL Entry",
                filters=dict(voucher_no=voucher, is_cancelled=0),
                fields=["debit", "credit"],
            )
            self.assertTrue(rows)
            self.assertEqual(sum(cents(g.debit) - cents(g.credit) for g in rows), 0)
        self.assertEqual(
            frappe.get_all("Stock Ledger Entry", filters=dict(voucher_no=name), pluck="actual_qty"),
            [-1],
        )
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 1)
        self.assertFalse(frappe.db.exists(recovery.UPLOAD, self.invoice["id"]))

    def test_late_conflict_checkpoint_cannot_reopen_lost_receipt(self):
        recovery.backup_pending(self.invoice)
        receipt = v1.push(self.invoice)
        for conflict in (False, True):
            self.assertEqual(recovery.backup_pending(self.invoice, conflict)["state"], "Recorded")
            self.assertEqual(v1.push(self.invoice), receipt)
        self.assertFalse(frappe.db.exists("Field Approval", {"subject": self.invoice["id"]}))
        self.assert_posted_once(receipt)

    def test_posted_id_requires_exact_payload_even_on_backup(self):
        receipt = v1.push(self.invoice)
        changed = dict(self.invoice, payload=self.invoice["payload"] | {"cash": 0})
        for conflict in (False, True):
            self.assertRaises(frappe.ValidationError, recovery.backup_pending, changed, conflict)
        self.assertRaises(frappe.ValidationError, v1.push, changed)
        self.assertEqual(v1.push(dict(reversed(self.invoice.items()))), receipt)
        self.assert_posted_once(receipt)

    def test_incomplete_receipt_never_confirms_or_reposts(self):
        v1.push(self.invoice)
        frappe.db.set_value(TX, self.invoice["id"], "reference", "")
        self.assertRaises(frappe.ValidationError, v1.push, self.invoice)
        self.assertRaises(frappe.ValidationError, recovery.backup_pending, self.invoice)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)

    def test_device_identity_is_case_sensitive(self):
        recovery.backup_pending(self.invoice)
        alias = self.device.upper()
        self.assertRaises(frappe.PermissionError, v1.register, alias)
        self.assertRaises(frappe.PermissionError, v1.bootstrap, alias)

    def test_disabled_user_cannot_reuse_an_active_session(self):
        recovery.backup_pending(self.invoice)
        frappe.db.set_value("User", pilot.REP_USER, "enabled", 0)
        self.assertRaises(frappe.PermissionError, v1.register, self.device)
        self.assertRaises(frappe.PermissionError, v1.push, self.invoice)
        self.assertTrue(frappe.db.exists(recovery.UPLOAD, self.invoice["id"]))

    def test_role_removed_while_queued_preserves_upload_until_access_restored(self):
        recovery.backup_pending(self.invoice)
        frappe.set_user("Administrator")
        user = frappe.get_doc("User", pilot.REP_USER)
        user.remove_roles(pilot.REP)
        try:
            frappe.clear_cache(user=pilot.REP_USER)
            frappe.set_user(pilot.REP_USER)
            self.assertRaises(frappe.PermissionError, v1.push, self.invoice)
            self.assertTrue(frappe.db.exists(recovery.UPLOAD, self.invoice["id"]))
            self.assertFalse(frappe.db.exists(TX, self.invoice["id"]))
        finally:
            frappe.set_user("Administrator")
            user.add_roles(pilot.REP)
            frappe.clear_cache(user=pilot.REP_USER)
        frappe.set_user(pilot.REP_USER)
        self.assert_posted_once(v1.push(self.invoice))

    def test_unrelated_or_missing_approval_cannot_authorise_replay(self):
        first = recovery.backup_pending(self.invoice, conflict=True)["review"]
        other = self.event("sale", self.sale(2))
        second = recovery.backup_pending(other, conflict=True)["review"]
        self.approve(first)
        self.approve(second)
        for invalid in (second, test_route.key()):
            frappe.db.set_value(recovery.UPLOAD, self.invoice["id"], "review", invalid)
            self.assertNotIn(self.invoice["id"], v1.register(self.device)["approvedIds"])
            self.assertRaises(frappe.ValidationError, v1.push, self.invoice)
            self.assertFalse(frappe.db.exists(TX, self.invoice["id"]))
        frappe.db.set_value(recovery.UPLOAD, self.invoice["id"], "review", first)
        self.assert_posted_once(v1.push(self.invoice))

    def test_conflict_after_invoice_insert_rolls_back_and_renews_review(self):
        key = self.invoice["id"]
        prior = recovery.backup_pending(self.invoice, conflict=True)["review"]
        self.approve(prior)
        with patch.object(finance, "receive", side_effect=FieldConflict("Check allocation")):
            blocked = v1.push(self.invoice)
        self.assertEqual(blocked["state"], "Pending")
        self.assertNotEqual(blocked["conflict"], prior)
        self.assertFalse(frappe.db.exists(TX, key))
        self.assertFalse(frappe.db.count("Sales Invoice"))
        self.assertFalse(frappe.db.count("Payment Entry"))
        self.assertFalse(frappe.db.count("GL Entry", {"voucher_type": "Sales Invoice"}))
        self.assertFalse(frappe.db.count("Stock Ledger Entry", {"voucher_type": "Sales Invoice"}))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])
        self.approve(prior)
        self.assertEqual(v1.push(self.invoice), blocked)
        self.assertNotIn(key, v1.register(self.device)["approvedIds"])
        self.approve(blocked["conflict"])
        self.assertIn(key, v1.register(self.device)["approvedIds"])
        receipt = v1.push(self.invoice)
        self.assertEqual(v1.push(self.invoice), receipt)
        self.assert_posted_once(receipt)

    def test_replacement_recovers_checkpoint_and_fences_old_device(self):
        key = self.invoice["id"]
        review = recovery.backup_pending(self.invoice, conflict=True)["review"]
        replacement = self.replace()
        self.assertRaises(frappe.PermissionError, v1.push, self.invoice)
        event = recovery.restore_pending(replacement, key)["event"]
        self.assertEqual(event, self.invoice | {"deviceId": replacement})
        self.assertEqual(v1.push(event)["conflict"], review)
        self.approve(review)
        self.assertEqual(v1.register(replacement)["approvedIds"], [key])
        receipt = v1.push(event)
        self.assertEqual(v1.push(event), receipt)
        self.assertRaises(frappe.PermissionError, recovery.backup_pending, self.invoice, True)
        self.assert_posted_once(receipt)

    def test_replay_reads_current_record_after_waiting_for_device_lock(self):
        # Another request can establish its snapshot before the writer commits.
        # Keep this bench rollback-only. Check InnoDB contention, then inject that
        # earlier snapshot into ordinary reads. Only a current read sees the writer.
        with self.primary_connection(), self.secondary_connection():
            frappe.set_user(pilot.REP_USER)
            self.assertIsNone(frappe.db.get_value(TX, self.invoice["id"]))
            with self.primary_connection():
                receipt = v1.push(self.invoice)
            self.assertIsNone(
                frappe.db.get_value(
                    "Route Assignment", pilot.REP_USER, for_update=True, skip_locked=True
                )
            )
        read = frappe.db.get_values

        def snapshot(dt, filters=None, *args, **kwargs):
            if dt == TX and filters == self.invoice["id"] and not kwargs.get("for_update"):
                return []
            return read(dt, filters, *args, **kwargs)

        with patch.object(frappe.local.db, "get_values", side_effect=snapshot):
            self.assertEqual(v1.push(self.invoice), receipt)
        self.assert_posted_once(receipt)

    def test_pending_review_is_not_bypassed_by_a_stale_read(self):
        review = recovery.backup_pending(self.invoice, conflict=True)["review"]
        read = frappe.db.get_values

        def snapshot(dt, filters=None, *args, **kwargs):
            if (
                dt == recovery.UPLOAD
                and filters == self.invoice["id"]
                and not kwargs.get("for_update")
            ):
                return []
            return read(dt, filters, *args, **kwargs)

        with patch.object(frappe.local.db, "get_values", side_effect=snapshot):
            self.assertEqual(v1.push(self.invoice).get("conflict"), review)
        self.assertFalse(frappe.db.count("Sales Invoice"))
        self.assertTrue(frappe.db.exists(recovery.UPLOAD, self.invoice["id"]))

    def test_replacement_only_offers_recoverable_checkpoints(self):
        with patch.dict(frappe.conf, field_sales_mobile={"recovery": False}):
            review = recovery.backup_pending(self.invoice, conflict=True)["review"]
        other = self.event("sale", self.sale(2))
        recovery.backup_pending(other)
        replacement = self.replace()
        self.assertEqual(v1.register(replacement)["pendingIds"], [other["id"]])
        self.assertRaises(
            frappe.PermissionError, recovery.restore_pending, replacement, self.invoice["id"]
        )
        self.assertEqual(frappe.db.get_value(recovery.UPLOAD, self.invoice["id"], "review"), review)
        self.assertEqual(
            recovery.restore_pending(replacement, other["id"])["event"]["id"], other["id"]
        )

    def test_posted_receipt_after_approved_replacement_still_requires_exact_event(self):
        recovery.backup_pending(self.invoice)
        receipt = v1.push(self.invoice)
        replacement = self.replace()
        self.assertRaises(frappe.PermissionError, v1.push, self.invoice)
        retry = self.invoice | {"deviceId": replacement}
        self.assertEqual(v1.push(retry), receipt)
        self.assertEqual(recovery.backup_pending(retry)["state"], "Recorded")
        self.assertRaises(frappe.ValidationError, v1.push, retry | {"sessionId": test_route.key()})
        self.assertEqual(frappe.db.get_value(TX, self.invoice["id"], "device"), self.device)
        self.assert_posted_once(receipt)

    def test_new_activation_is_not_proof_of_receipt_handoff(self):
        receipt = v1.push(self.invoice)
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Revoked")
        replacement = test_route.key()
        frappe.set_user(pilot.REP_USER)
        v1.register(replacement)
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(replacement, "Active")
        frappe.set_user(pilot.REP_USER)
        retry = self.invoice | {"deviceId": replacement}
        self.assertRaises(frappe.PermissionError, v1.push, retry)
        self.assertRaises(frappe.PermissionError, recovery.backup_pending, retry, True)
        self.assert_posted_once(receipt)

    def test_matching_legacy_checkpoint_after_lost_ack_is_reconciled(self):
        receipt = v1.push(self.invoice)
        # Simulate a pre-upgrade backup that arrived after a committed post.
        recovery._save(recovery.scope(self.device, lock=True), self.invoice, True)
        replacement = self.replace()
        key = self.invoice["id"]
        event = recovery.restore_pending(replacement, key)["event"]
        self.assertEqual(v1.push(event), receipt)
        self.assertEqual(v1.register(replacement)["pendingIds"], [])
        self.assert_posted_once(receipt)

    def test_approval_key_cannot_rebind_a_boolean_to_a_quantity(self):
        key = test_route.key()
        args = ("stock_discrepancy", self.session_id, "Review count")
        first = approvals.request(*args, {"opening": True}, key=key)
        self.assertEqual(approvals.request(*args, {"opening": True}, key=key), first)
        self.assertRaises(frappe.ValidationError, approvals.request, *args, {"opening": 1}, key=key)

    def test_corrupt_encrypted_record_does_not_disclose_configuration_or_destroy_backup(self):
        self.invoice.update(offline=True, offlinePermit="invalid-permit")
        self.invoice["payload"]["offline"] = True
        recovery.backup_pending(self.invoice)
        with self.assertRaisesRegex(frappe.ValidationError, "offline permission"):
            v1.push(self.invoice)
        replacement = self.replace()
        key = self.invoice["id"]
        frappe.db.set_value(recovery.UPLOAD, key, "sealed_event", "invalid-backup")
        with self.assertRaisesRegex(frappe.ValidationError, "saved transaction"):
            recovery.restore_pending(replacement, key)
        self.assertEqual(
            frappe.db.get_value(recovery.UPLOAD, key, "sealed_event"), "invalid-backup"
        )
        self.assertFalse(frappe.db.exists(TX, key))
