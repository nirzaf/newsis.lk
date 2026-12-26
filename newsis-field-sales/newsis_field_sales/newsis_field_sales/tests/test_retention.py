"""Q28–29. Exercise real duty records on the guarded test site; stub only HRMS."""

import json
from datetime import date, timedelta
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, attendance, customer_overview, pilot
from newsis_field_sales.access import insert
from newsis_field_sales.api import v1
from . import test_route


class TestRetention(IntegrationTestCase):
    def setUp(self):
        self.route = test_route.TestRoute()
        self.route.setUp()
        self.addCleanup(self.route.tearDown)
        self.event = self.route.event(
            "checkin", dict(stock=self.route.stock, **test_route.evidence())
        )
        self.session = self.route.session_id
        self.key = self.event["id"]
        v1.push(self.event)

    def age(self, key, days=91):
        frappe.db.set_value(
            attendance.TX,
            key,
            "creation",
            frappe.utils.now_datetime() - timedelta(days=days),
        )

    def hr(self):
        return tuple(
            frappe.db.get_value(
                attendance.SESSION, self.session, ["hr_sync", "attendance_reference"]
            )
        )

    def test_jobs_are_private_and_hrms_absence_keeps_queue(self):
        for actor in (pilot.REP_USER, pilot.MANAGER_USER):
            frappe.set_user(actor)
            self.assertRaises(frappe.PermissionError, attendance.sync_hr)
            self.assertRaises(frappe.PermissionError, attendance.expire_evidence)
        frappe.set_user("Administrator")
        with (
            patch.object(attendance, "_hr_available", return_value=False),
            patch.object(attendance, "_submit_hr") as submit,
            patch.object(frappe, "publish_realtime") as notify,
        ):
            attendance.sync_hr()
            self.assertEqual(self.hr(), ("Pending", None))
            submit.assert_not_called()
            notify.assert_called_once_with(
                "field_hr",
                {"states": ["HRMS unavailable"]},
                room="role:Field Sales Manager",
                after_commit=True,
            )

    def test_hr_rollback_retry_colombo_and_replay(self):
        frappe.set_user("Administrator")
        at = "2025-01-10T20:00:00+00:00"
        frappe.db.set_value(attendance.SESSION, self.session, "started_at", at)
        frappe.db.set_value(attendance.TX, self.key, "occurred", at)
        employee = frappe.db.get_value(attendance.SESSION, self.session, "hr_employee")

        def fail(*args):
            frappe.db.set_value(
                attendance.SESSION, self.session, "started_at", "unfinished"
            )
            raise frappe.ValidationError

        with (
            patch.object(attendance, "_hr_available", return_value=True),
            patch.object(attendance, "_hr_records", return_value=[]) as records,
            patch.object(attendance, "_submit_hr", side_effect=fail) as submit,
        ):
            attendance.sync_hr()
            self.assertEqual(self.hr(), ("Retry", None))
            self.assertEqual(
                frappe.db.get_value(attendance.SESSION, self.session, "started_at"), at
            )
            submit.assert_called_once_with(employee, pilot.COMPANY, date(2025, 1, 11))
            submit.side_effect = None
            submit.return_value = "HR-1"
            attendance.sync_hr()
            self.assertEqual(self.hr(), ("Synced", "HR-1"))
            # An independently retried shift must reuse the already submitted record.
            frappe.db.set_value(attendance.SESSION, self.session, "hr_sync", "Pending")
            records.return_value = [
                frappe._dict(
                    name="HR-1", company=pilot.COMPANY, docstatus=1, status="Present"
                )
            ]
            attendance.sync_hr()
            attendance.sync_hr()
            self.assertEqual(self.hr(), ("Synced", "HR-1"))
            self.assertEqual(submit.call_count, 2)

    def test_hr_never_overwrites_or_crosses_employee_or_company(self):
        frappe.set_user("Administrator")
        with (
            patch.object(attendance, "_hr_available", return_value=True),
            patch.object(attendance, "_hr_records") as records,
            patch.object(attendance, "_submit_hr") as submit,
        ):
            for status, state in (("Present", 0), ("On Leave", 1), ("Present", 2)):
                records.return_value = [
                    frappe._dict(
                        name="HR-2",
                        company=pilot.COMPANY,
                        docstatus=state,
                        status=status,
                    )
                ]
                attendance.sync_hr()
                self.assertEqual(self.hr()[0], "Review")
            day = frappe.get_doc(attendance.SESSION, self.session)
            self.assertEqual(
                attendance._attendance(day, "Other Company"), ("Review", None)
            )
            day.agent = pilot.MANAGER_USER
            self.assertEqual(
                attendance._attendance(day, pilot.COMPANY), ("Review", None)
            )
            self.assertEqual(records.call_count, 3)
            submit.assert_not_called()

    def test_configured_cutoff_approval_upload_and_replay(self):
        self.age(self.key, 31)
        approvals.request(
            "stock_discrepancy", self.session, "Recount", {}, key=self.key
        )
        frappe.set_user("Administrator")
        attendance.expire_evidence()
        with patch.dict(frappe.conf, field_sales_mobile={"retentionDays": 30}):
            attendance.expire_evidence()
            self.assertTrue(v1.attendance(self.session)["checkin"]["photo"])
            approvals.decide_request(self.key, "Rejected", "Correct count")
            frappe.db.savepoint("pending_evidence")
            insert(
                "Field Pending Upload",
                event_id=self.key,
                agent=pilot.REP_USER,
                device=self.route.device,
                source_device=self.route.device,
                fingerprint="synthetic",
                state="Saved",
            )
            attendance.expire_evidence()
            self.assertTrue(v1.attendance(self.session)["checkin"]["photo"])
            frappe.db.rollback(save_point="pending_evidence")
            attendance.expire_evidence()
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.push(self.event), {"reference": self.session})
        frappe.set_user("Administrator")
        self.assertEqual(
            v1.attendance(self.session)["checkin"], {"photo": None, "location": None}
        )

    def test_sale_preserves_voucher_and_redacts_version_on_both_sides(self):
        event = self.route.event("sale", self.route.sale(1))
        result = v1.push(event)
        key = event["id"]
        frappe.set_user("Administrator")
        self.age(key)
        before = frappe.get_doc(attendance.TX, key)
        original = json.loads(before.details)
        self.assertIn("latitude", original)
        version = insert(
            "Version",
            ref_doctype=attendance.TX,
            docname=key,
            data=frappe.as_json(
                {
                    "changed": [
                        [
                            "details",
                            before.details.replace("\n", "<br>"),
                            before.details,
                        ],
                        ["state", "Syncing", "Synced"],
                    ]
                }
            ),
        )
        attendance.expire_evidence()
        attendance.expire_evidence()
        after = frappe.get_doc(attendance.TX, key)
        for field in (
            "event_id",
            "digest",
            "reference",
            "amount",
            "cash",
            "customer",
            "agent",
            "device",
        ):
            self.assertEqual(before.get(field), after.get(field))
        clean = {
            k: v
            for k, v in original.items()
            if k not in ("latitude", "longitude", "accuracy")
        }
        self.assertEqual(json.loads(after.details), clean)
        diff = json.loads(frappe.db.get_value("Version", version.name, "data"))[
            "changed"
        ]
        self.assertEqual([json.loads(value) for value in diff[0][1:]], [clean, clean])
        self.assertEqual(diff[1], ["state", "Syncing", "Synced"])
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.push(event), result)

    def test_edited_outlet_and_visit_lose_only_old_evidence(self):
        key, customer = self.route.send(
            "customer",
            dict(
                name="Retention sample",
                contactName="Owner",
                phone="0810007154",
                category="Retailer",
                address="Training street",
                **test_route.evidence(),
            ),
        )
        visit_id, visit = self.route.send(
            "visit",
            dict(
                customerId=customer,
                arrival=test_route.timestamp(),
                outcome="closed",
                remark="Closed",
                sequenceReason="Route change",
                **test_route.evidence(),
            ),
        )
        frappe.set_user("Administrator")
        stop = frappe.db.get_value(attendance.STOP, {"customer": customer})
        self.age(key)
        self.age(visit_id)
        self.assertIn("photo", customer_overview.outlet(customer))
        frappe.db.set_value(attendance.STOP, stop, "address", "Updated street")
        attendance.expire_evidence()
        self.assertEqual(customer_overview.outlet(customer), {})
        for dt, name in ((attendance.STOP, stop), (attendance.VISIT, visit)):
            self.assertEqual(
                tuple(frappe.db.get_value(dt, name, ["lat", "lng"])), (0, 0)
            )
            self.assertFalse(
                frappe.db.exists(
                    "File", dict(attached_to_name=name, attached_to_doctype=dt)
                )
            )
        self.assertEqual(
            frappe.db.get_value(attendance.STOP, stop, "address"), "Updated street"
        )
        self.assertEqual(
            frappe.db.get_value(attendance.VISIT, visit, "remark"), "Closed"
        )
        self.assertTrue(v1.attendance(self.session)["checkin"]["photo"])
        self.assertEqual(
            tuple(
                frappe.db.get_value(attendance.VISIT, visit, ["distance", "exception"])
            ),
            (0, 0),
        )
        frappe.set_user(pilot.REP_USER)
        customers = v1.bootstrap(self.route.device, "2")["customers"]
        outlet = next(row for row in customers if row["id"] == customer)
        self.assertNotIn("latitude", outlet)
        self.assertNotIn("longitude", outlet)
