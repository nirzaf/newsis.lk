"""Client-decision regressions on the same disposable, rollback-only route fixture."""

import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, field_requests, locations, pilot
from newsis_field_sales.access import insert
from newsis_field_sales.api import v1
from . import test_route as fixture


class TestFieldRequests(IntegrationTestCase):
    event = fixture.TestRoute.event
    send = fixture.TestRoute.send
    rejected = fixture.TestRoute.rejected
    sale = fixture.TestRoute.sale
    setUp = fixture.TestRoute.setUp
    tearDown = fixture.TestRoute.tearDown

    def start(self, **options):
        self.send("checkin", dict(stock=self.stock, **options, **fixture.evidence()))

    def review(self, request_id, decision="Approved", reason=""):
        self.assertRaises(
            frappe.PermissionError,
            approvals.decide_request,
            request_id,
            decision,
            reason,
        )
        frappe.set_user(pilot.MANAGER_USER)
        try:
            reviewed = approvals.decide_request(request_id, decision, reason)
            self.assertEqual(
                reviewed, approvals.decide_request(request_id, decision, reason)
            )
            self.assertEqual(reviewed["state"], decision)
            self.assertEqual(
                len(
                    json.loads(
                        frappe.db.get_value("Field Approval", request_id, "history")
                    )
                ),
                2,
            )
            return reviewed["result"]
        finally:
            frappe.set_user(pilot.REP_USER)

    def test_ids_owner_and_duplicate_hold(self):
        self.start()
        registration = dict(
            name="Synthetic outlet",
            phone="0810000251",
            contactName="Test owner",
            address="Test lane",
            nic="199200123456",
            brNumber="PV-12345",
            category="Retailer",
            **fixture.evidence(),
        )
        for invalid in (
            dict(contactName=" "),
            dict(nic="990001234V"),
            dict(brNumber="AAA"),
            dict(photo=""),
            dict(latitude=None),
        ):
            self.rejected(self.event("customer", registration | invalid))
        key, shop = self.send("customer", registration)
        self.assertFalse(frappe.db.get_value("Customer", shop, "disabled"))
        self.assertRaises(frappe.PermissionError, field_requests.outlet_identity, shop)
        self.assertFalse(frappe.has_permission(field_requests.IDENTITY, "read"))
        values = frappe.db.get_value(
            field_requests.IDENTITY, {"customer": shop}, ["nic", "br"], as_dict=True
        )
        self.assertTrue(all(set(value) == {"*"} for value in values.values()))
        details = frappe.db.get_value("Mobile Sync Transaction", key, "details")
        for identifier in ("nic", "brNumber"):
            self.assertNotIn(registration[identifier], details)
        frappe.set_user(pilot.MANAGER_USER)
        self.assertEqual(
            field_requests.outlet_identity(shop), {"nic": "••••456", "br": "••••345"}
        )
        frappe.set_user(pilot.REP_USER)
        for i, match in enumerate(
            (
                dict(nic="199200123456", brNumber="PV45678"),
                dict(nic="920012345V", brNumber="pv 12345"),
            )
        ):
            current = (
                registration
                | dict(name=f"Training branch {i}", phone=f"081000025{i + 2}")
                | match
            )
            approval, pending = self.send("customer", current)
            self.assertTrue(frappe.db.get_value("Customer", pending, "disabled"))
            self.rejected(
                self.event("sale", dict(self.sale(1), customerId=approval)),
                frappe.PermissionError,
            )
            self.assertRaises(frappe.PermissionError, approvals.approval_evidence, approval)
            frappe.set_user(pilot.MANAGER_USER)
            self.assertTrue(approvals.approval_evidence(approval)["photo"].startswith("data:image/jpeg;base64,"))
            summary=next(r["summary"] for r in approvals.approval_inbox()["rows"] if r["id"]==approval)
            self.assertIn("•••",summary)
            self.assertNotIn(current["nic"],summary)
            frappe.set_user(pilot.REP_USER)
            self.assertEqual(self.review(approval), pending)
            self.assertFalse(frappe.db.get_value("Customer", pending, "disabled"))

    def test_desk_directory_requires_address_editor(self):
        with patch.object(frappe, "has_permission", return_value=False):
            self.assertRaises(frappe.PermissionError, locations.address_options)
        try:
            frappe.set_user("Guest")
            self.assertRaises(frappe.PermissionError, locations.address_options)
            frappe.set_user("Administrator")
            self.assertEqual(len(locations.address_options()), 25)
            self.assertIn("public/js/address.js", frappe.get_hooks("doctype_js")["Address"])
        finally:
            frappe.set_user(pilot.REP_USER)

    def test_district_and_city_are_reviewed_and_persisted_together(self):
        self.start()
        registration = dict(
            name="Location test outlet", contactName="Owner", phone="0810000289",
            address="First road", category="Retailer", district="Kandy", town="Kandy",
            **fixture.evidence(),
        )
        self.rejected(self.event("customer", registration | dict(district="Colombo")))
        _, shop = self.send("customer", registration)
        address = frappe.db.get_value("Customer", shop, "customer_primary_address")
        def saved():
            return frappe.db.get_value("Address", address, ["city", "county", "state"])
        self.assertEqual(tuple(saved()), ("Kandy", "Kandy", "Central"))
        payload = dict(
            request="customer_change", target=shop, reason="Moved",
            changes=dict(address="New street", district="Jaffna", town="Nallur"),
        )
        self.rejected(self.event("customer", payload | dict(changes=dict(town="Kandy"))))
        key, _ = self.send("customer", payload)
        self.assertEqual(tuple(saved()), ("Kandy", "Kandy", "Central"))
        self.assertEqual(self.review(key), shop)
        self.assertEqual(tuple(saved()), ("Nallur", "Jaffna", "Northern"))

    def test_updates_are_approved_rejectable_and_replay_safe(self):
        self.start()
        payload = dict(
            request="customer_change",
            target=self.customer,
            reason="New contact",
            changes=dict(phone="0810000231", contactName="Updated owner"),
        )
        self.rejected(
            self.event("customer", payload | dict(changes={"creditLimit": "10000"}))
        )
        self.rejected(
            self.event("customer", payload | dict(target="Training Shop 3")),
            frappe.PermissionError,
        )
        original = frappe.db.get_value(
            "Field Route Stop", {"customer": self.customer}, "phone"
        )
        key, _ = self.send("customer", payload)
        self.review(key, "Rejected", "Confirm owner")
        self.assertEqual(
            frappe.db.get_value(
                "Field Route Stop", {"customer": self.customer}, "phone"
            ),
            original,
        )
        fresh, _ = self.send("customer", payload)
        self.assertEqual(self.review(fresh), self.customer)
        saved = next(
            c
            for c in v1.bootstrap(self.device, "2")["customers"]
            if c["id"] == self.customer
        )
        self.assertEqual(saved["phone"], "0810000231")
        self.assertEqual(saved["contactName"], "Updated owner")

    def test_sharing_and_one_time_visit_are_separate(self):
        self.start()
        target = "Training Shop 3"
        visit = dict(
            customerId=target,
            arrival=fixture.timestamp(),
            outcome="closed",
            remark="Closed",
            latitude=7.3,
            longitude=80.6,
            accuracy=2,
        )
        self.rejected(self.event("visit", visit), frappe.PermissionError)
        key, _ = self.send(
            "customer", dict(request="out_of_route", target=target, reason="Detour")
        )
        self.rejected(self.event("visit", visit), frappe.PermissionError)
        self.review(key)
        self.assertEqual(
            v1.bootstrap(self.device, "2")["policy"]["approvedVisits"], [target]
        )
        self.send("visit", visit)
        self.rejected(self.event("visit", visit), frappe.PermissionError)
        self.rejected(
            self.event("sale", dict(self.sale(1), customerId=target)),
            frappe.PermissionError,
        )
        key, _ = self.send(
            "customer",
            dict(request="shared_customer", target=target, reason="Share this outlet"),
        )
        self.assertNotIn(
            target, [c["id"] for c in v1.bootstrap(self.device)["customers"]]
        )
        self.review(key)
        self.assertIn(target, [c["id"] for c in v1.bootstrap(self.device)["customers"]])
        self.assertEqual(
            frappe.db.count(
                "Field Route Stop", {"customer": target, "route": self.data["route"]}
            ),
            1,
        )

    def test_route_switch_and_visit_reasons(self):
        frappe.set_user("Administrator")
        route = insert(
            "Field Sales Route", route_name="Temporary route", enabled=1
        ).name
        insert(
            "Field Route Stop",
            route=route,
            customer="Training Shop 3",
            shop_name="Training Shop 3",
        )
        options = v1.setup_options()
        user = next(iter(options["sellers"]))
        primary = self.data["route"]
        v1.assign_route(
            user,
            pilot.WAREHOUSE,
            primary,
            [],
            0,
            [route],
            options["assignments"][pilot.REP_USER]["revision"],
        )
        frappe.set_user(pilot.REP_USER)
        self.start(route=primary)
        payload = dict(
            customerId=self.data["customers"][1]["id"],
            arrival=fixture.timestamp(),
            outcome="no_sale",
            reasonCode="no_demand",
            latitude=7.5,
            longitude=81.2,
            accuracy=9,
        )
        self.rejected(self.event("visit", dict(payload, remark="No demand")))
        payload["sequenceReason"] = "Requested call"
        self.rejected(self.event("visit", payload))
        key, visit = self.send("visit", dict(payload, remark="Enough stock"))
        self.assertEqual(
            frappe.db.get_value("Customer Visit", visit, "outcome"), "no_demand"
        )
        self.assertEqual(
            json.loads(frappe.db.get_value("Mobile Sync Transaction", key, "details"))[
                "sequenceReason"
            ],
            "Requested call",
        )
        request = dict(request="route_change", target=route, reason="Coverage")
        self.rejected(self.event("customer", dict(request, target="Unassigned")))
        key, _ = self.send("customer", request)
        self.assertEqual(v1.bootstrap(self.device)["route"], primary)
        old_sale = dict(self.event("sale", self.sale(1)), route=primary)
        new_sale = dict(
            self.event("sale", dict(self.sale(1), customerId="Training Shop 3")),
            route=route,
        )
        self.rejected(new_sale)
        self.review(key)
        refreshed = v1.bootstrap(self.device, "2")
        self.assertEqual(refreshed["route"], route)
        self.assertEqual(
            refreshed["policy"]["routeSwitch"],
            {"from": primary, "to": route, "sessionId": self.session_id},
        )
        self.assertEqual([c["id"] for c in refreshed["customers"]], ["Training Shop 3"])
        # Download is a preview, never an acknowledgement. An offline rep can
        # still upload outstanding work before switching or retry a lost receipt.
        self.assertEqual(v1.bootstrap(self.device, "2", route=primary)["route"], primary)
        self.assertEqual(v1.bootstrap(self.device)["route"], primary)
        receipt = v1.push(old_sale)
        self.assertEqual(v1.push(old_sale), receipt)
        self.assertEqual(v1.bootstrap(self.device)["route"], primary)
        self.rejected(dict(new_sale, route="Unassigned"))
        self.rejected(dict(new_sale, payload=self.sale(1)), frappe.PermissionError)
        self.assertEqual(v1.bootstrap(self.device)["route"], primary)
        # Simulate a session upgraded after the route request was submitted.
        frappe.db.set_value("Mobile Sync Transaction", key, "source_route", None)
        self.assertEqual(v1.push(new_sale), v1.push(new_sale))
        self.assertEqual(v1.bootstrap(self.device)["route"], route)
        self.assertNotIn("routeSwitch", v1.bootstrap(self.device, "2")["policy"])
        self.assertEqual(v1.push(old_sale), receipt)
        self.rejected(dict(self.event("sale", self.sale(1)), route=primary))
        for event_id, origin in (
            (key, primary),
            (old_sale["id"], primary),
            (new_sale["id"], route),
        ):
            self.assertEqual(
                frappe.db.get_value("Mobile Sync Transaction", event_id, "source_route"),
                origin,
            )
