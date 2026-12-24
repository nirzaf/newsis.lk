"""Synthetic route configuration and attendance records. No database writes."""

import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import frappe

from newsis_field_sales.tour import ordered_customers, record_attendance


class TestTour(TestCase):
    def setUp(self):
        self.ctx = SimpleNamespace(device="synthetic-device", route="Route ව")
        self.route = dict(driver="Driver A", helper="Helper B", qr="test-stop-ව")
        settings = {"routes": {self.ctx.route: self.route}}
        self.enterContext(patch.dict(frappe.conf, field_sales_mobile=settings))
        self.record = SimpleNamespace(
            kind="checkin",
            session_id="shift",
            occurred="2026-01-08T06:01:00.000Z",
            details=json.dumps({"accuracy": 3, "stock": {"sample": 5}}),
        )
        # Same UTF-8 Web Crypto fixture as tests/tour.test.tsx.
        self.proof = dict(
            scannedAt="2026-01-08T06:00:00.000Z",
            digest="45ae8abf3021700d464e4953f1cd0e461186e12c2c1138978d9658bd527369a6",
        )

    def test_order_is_stable_scoped_and_does_not_duplicate_stops(self):
        rows = [dict(id=key) for key in ("A", "B", "C", "D")]
        self.route["sequence"] = ["other-route", "C", {}, "A", "C"]
        self.assertEqual(
            [r["id"] for r in ordered_customers(self.ctx, rows)], ["C", "A", "B", "D"]
        )
        self.route["sequence"] = "invalid"
        self.assertEqual(
            [r["id"] for r in ordered_customers(self.ctx, rows)], list("ABCD")
        )

    def test_crew_is_server_owned_and_only_verified_metadata_is_added(self):
        record_attendance(
            self.ctx, dict(driver="spoof", qrProof=self.proof), self.record
        )
        self.assertEqual(
            json.loads(self.record.details),
            dict(
                accuracy=3,
                stock={"sample": 5},
                route="Route ව",
                driver="Driver A",
                helper="Helper B",
                qrVerified=True,
                qrScannedAt=self.proof["scannedAt"],
            ),
        )

    def test_legacy_payload_and_unapproved_or_malformed_scans(self):
        record_attendance(self.ctx, {}, self.record)
        self.assertFalse(json.loads(self.record.details)["qrVerified"])
        for payload in (
            {"qr": "raw"},
            {"route": "different"},
            {"qrProof": None},
            {"qrProof": self.proof | {"digest": "0" * 64}},
            {"qrProof": self.proof | {"digest": ["invalid"]}},
            {"qrProof": self.proof | {"scannedAt": "2026-01-08T06:09:00.000Z"}},
        ):
            with self.assertRaises(frappe.ValidationError):
                record_attendance(self.ctx, payload, self.record)
        for code in (None, False, True, "", "   ", "other"):
            self.route["qr"] = code
            with self.assertRaises(frappe.ValidationError):
                record_attendance(self.ctx, dict(qrProof=self.proof), self.record)

    def test_checkout_proof_is_specific_to_the_device_action_and_session(self):
        self.record.kind = "checkout"
        with self.assertRaises(frappe.ValidationError):
            record_attendance(self.ctx, dict(qrProof=self.proof), self.record)
        self.proof["digest"] = (
            "55158bced12f2c431eb5003e46acf5c54e4cadd5474711965e2abf9d99cca8e7"
        )
        payload = dict(qrProof=self.proof)
        with self.assertRaises(frappe.ValidationError):
            record_attendance(
                self.ctx, payload, self.record, started_at=self.record.occurred
            )
        record_attendance(
            self.ctx, payload, self.record, started_at=self.proof["scannedAt"]
        )
        self.assertTrue(json.loads(self.record.details)["qrVerified"])
        self.record.session_id = "another-shift"
        with self.assertRaises(frappe.ValidationError):
            record_attendance(self.ctx, payload, self.record)
        self.record.session_id = "shift"
        self.ctx.device = "different-device"
        with self.assertRaises(frappe.ValidationError):
            record_attendance(self.ctx, payload, self.record)
