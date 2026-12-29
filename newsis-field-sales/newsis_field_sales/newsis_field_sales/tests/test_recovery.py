"""Real, rollback-only checks on the disposable training bench."""

import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, pilot, recovery
from newsis_field_sales.access import FieldConflict, scope
from newsis_field_sales.api import v1
from newsis_field_sales.tests.test_route import evidence


def key():
    return str(uuid4())


class TestRecovery(IntegrationTestCase):
    def setUp(self):
        pilot.guard()
        self.assertEqual(frappe.local.site, "sales-test.local")
        frappe.db.savepoint("recovery_test")
        self.device = key()
        frappe.set_user(pilot.REP_USER)
        self.assertNotIn("bankDirectory", v1.register(self.device))
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Active")
        frappe.set_user(pilot.REP_USER)
        self.grant = v1.register(self.device)
        self.checkin = {
            "id": key(),
            "sessionId": key(),
            "deviceId": self.device,
            "type": "checkin",
            "createdAt": datetime.now(timezone.utc).isoformat(),
            "payload": dict(
                stock={
                    i["sku"]: i["stock"] for i in v1.bootstrap(self.device)["products"]
                },
                **evidence(),
            ),
            "offline": True,
            "offlinePermit": self.grant["offlinePermit"],
        }

    def test_directory_matches_bootstrap_and_requires_active_device(self):
        directory = self.grant["bankDirectory"]
        options = v1.bootstrap(self.device, pricingVersion="2")["policy"]
        self.assertEqual(directory["bankRevision"], options["version"])
        for key in ("banks", "chequeBanks", "checkoutMethods"):
            self.assertEqual(directory[key], options[key])
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Revoked")
        frappe.set_user(pilot.REP_USER)
        self.assertNotIn("bankDirectory", v1.register(self.device))

    def tearDown(self):
        frappe.set_user("Administrator")
        frappe.db.rollback(save_point="recovery_test")

    def replace(self):
        other = key()
        for _ in range(2):
            self.assertEqual(v1.register(other)["status"], "Pending")
        requests = frappe.get_all(
            "Field Approval",
            filters=dict(
                kind="device_replacement", requester=pilot.REP_USER, subject=other
            ),
            pluck="name",
        )
        self.assertEqual(len(requests), 1)
        self.assertRaises(
            frappe.PermissionError, approvals.decide_request, requests[0], "Approved"
        )
        frappe.set_user(pilot.MANAGER_USER)
        receipt = approvals.decide_request(requests[0], "Approved")
        self.assertEqual(approvals.decide_request(requests[0], "Approved"), receipt)
        self.assertEqual(receipt["result"], other)
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.register(self.device)["status"], "Revoked")
        self.assertEqual(v1.register(other)["status"], "Active")
        return other

    def test_encrypted_transfer_and_retry(self):
        event = self.checkin
        for _ in range(2):
            self.assertEqual(recovery.backup_pending(event)["state"], "Saved")
        row = frappe.get_doc(recovery.UPLOAD, event["id"])
        self.assertNotIn(event["payload"]["photo"], row.sealed_event)
        self.assertNotIn(event["offlinePermit"], row.sealed_event)
        self.assertFalse(frappe.has_permission(recovery.UPLOAD, "read", doc=row))
        self.assertRaises(
            frappe.ValidationError,
            recovery.backup_pending,
            dict(event, sessionId=key()),
        )
        self.assertRaises(
            frappe.PermissionError, recovery.restore_pending, self.device, event["id"]
        )
        other = self.replace()
        self.assertRaises(
            frappe.PermissionError, recovery.restore_pending, self.device, event["id"]
        )
        self.assertEqual(v1.register(other)["pendingIds"], [event["id"]])
        recovered = recovery.restore_pending(other, event["id"])["event"]
        self.assertEqual(recovered, dict(event, deviceId=other))
        self.assertEqual(v1.push(recovered), v1.push(recovered))
        self.assertEqual(
            frappe.db.count("Mobile Sync Transaction", {"event_id": event["id"]}), 1
        )
        self.assertFalse(frappe.db.exists(recovery.UPLOAD, event["id"]))
        self.assertEqual(v1.register(other)["pendingIds"], [])

    def test_open_shift_moved_and_original_evidence_retained(self):
        v1.push(self.checkin)
        other = self.replace()
        self.assertEqual(v1.register(other)["openSession"], self.checkin["sessionId"])
        self.assertEqual(
            frappe.db.get_value(
                "Mobile Sync Transaction", self.checkin["id"], "device"
            ),
            self.device,
        )
        self.assertRaises(frappe.PermissionError, v1.push, self.checkin)

    def test_conflict_only_supervisor_can_release_exact_event(self):
        ctx = scope(self.device, lock=True)
        recovery.backup_pending(self.checkin)

        def conflict():
            raise FieldConflict("Vehicle count changed")

        blocked = recovery.deliver(ctx, self.checkin, conflict)
        self.assertEqual(blocked["state"], "Pending")
        self.assertEqual(v1.push(self.checkin), blocked)
        self.assertFalse(
            frappe.db.exists("Mobile Sync Transaction", self.checkin["id"])
        )
        self.assertRaises(
            frappe.PermissionError,
            approvals.decide_request,
            blocked["conflict"],
            "Approved",
        )
        frappe.set_user(pilot.MANAGER_USER)
        approvals.decide_request(blocked["conflict"], "Approved")
        frappe.set_user(pilot.REP_USER)
        self.assertIn(self.checkin["id"], v1.register(self.device)["approvedIds"])
        self.assertRaises(
            frappe.ValidationError, v1.push, dict(self.checkin, sessionId=key())
        )
        self.assertEqual(v1.push(self.checkin), v1.push(self.checkin))

    def test_rejected_conflict_still_blocks_and_preserves_backup(self):
        recovery.backup_pending(self.checkin, conflict=True)
        review = v1.push(self.checkin)["conflict"]
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(
            frappe.ValidationError, approvals.decide_request, review, "Rejected"
        )
        approvals.decide_request(review, "Rejected", "Recount required")
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.push(self.checkin)["state"], "Rejected")
        self.assertTrue(
            frappe.db.get_value(recovery.UPLOAD, self.checkin["id"], "sealed_event")
        )

    def test_expired_offline_window_and_wrong_device(self):
        original = json.loads(recovery.decrypt(self.grant["offlinePermit"]))
        self.assertEqual(original[3] - original[2], 12 * 3600)
        start = int((datetime.now(timezone.utc) - timedelta(hours=12)).timestamp())
        expired = recovery.encrypt(
            json.dumps([pilot.REP_USER, self.device, start, start + 12 * 3600])
        )
        self.assertRaises(
            frappe.ValidationError, v1.push, dict(self.checkin, offlinePermit=expired)
        )
        wrong = recovery.encrypt(json.dumps([pilot.REP_USER, key(), *original[2:]]))
        self.assertRaises(
            frappe.ValidationError, v1.push, dict(self.checkin, offlinePermit=wrong)
        )
        self.assertFalse(
            frappe.db.exists("Mobile Sync Transaction", self.checkin["id"])
        )
