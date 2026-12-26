"""Only run on the disposable, seeded sales-test.local site."""

import base64
import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import customer_overview, pilot
from newsis_field_sales.api import v1
from . import test_route


class TestOutlets(IntegrationTestCase):
    def setUp(self):
        # Reuse the existing guarded pilot fixture, including real device approval.
        self.route = test_route.TestRoute()
        self.route.setUp()
        self.addCleanup(self.route.tearDown)
        self.options = dict(
            towns=["Kandy"],
            categories=["Store"],
            channels=["Retail"],
            surveys=["Preferred product?"],
            displays=["Shelf labels"],
            outcomes=["stock_available", "non_usable"],
            competitor=True,
        )
        self.enterContext(patch.dict(frappe.conf, field_sales_mobile=self.options))
        self.route.send(
            "checkin", dict(stock=self.route.stock, **test_route.evidence())
        )

    def test_customer_overview_reads_only_the_registered_outlet(self):
        _, customer = self.route.send(
            "customer",
            dict(
                name="Overview sample",
                contactName="Owner",
                address="Training street",
                town="Kandy",
                category="Store",
                channel="Retail",
                phone="0810007154",
                **test_route.evidence(),
            ),
        )
        # Reading a customer alone does not confer private route-stop access.
        frappe.get_doc("Customer", customer).check_permission("read")
        self.assertRaises(frappe.PermissionError, customer_overview.outlet, customer)
        frappe.set_user("Guest")
        self.assertRaises(frappe.PermissionError, customer_overview.outlet, customer)
        frappe.set_user("Administrator")
        self.assertIn(
            "public/js/customer_overview.js", frappe.get_hooks("doctype_js")["Customer"]
        )
        stop = frappe.db.get_value("Field Route Stop", {"customer": customer})
        file = frappe.get_doc(
            "File",
            {"attached_to_doctype": "Field Route Stop", "attached_to_name": stop},
        )
        photo = (
            "data:image/jpeg;base64," + base64.b64encode(file.get_content()).decode()
        )
        self.assertEqual(
            customer_overview.outlet(customer),
            {"location": [7.29, 80.63], "photo": photo},
        )
        self.assertNotIn("photo", customer_overview.outlet(self.route.customer))
        frappe.db.set_value("Field Route Stop", stop, {"lat": 0, "lng": 0})
        self.assertEqual(customer_overview.outlet(customer), {"photo": photo})
        frappe.db.set_value("Field Route Stop", stop, {"lat": 7.25, "lng": 80.59})
        frappe.db.set_value("File", file.name, "file_name", "other.jpg")
        self.assertEqual(
            customer_overview.outlet(customer), {"location": [7.25, 80.59]}
        )
        frappe.set_user(pilot.REP_USER)

    def test_approval_holds_outlet_off_route_until_enabled(self):
        self.options["outletApproval"] = True
        key, shop = self.route.send(
            "customer",
            dict(
                name="Approval outlet",
                contactName="Owner",
                address="Training street",
                town="Kandy",
                category="Store",
                channel="Retail",
                phone="0810007154",
                **test_route.evidence(),
            ),
        )
        self.assertEqual(frappe.db.get_value("Customer", shop, "disabled"), 1)
        self.assertNotIn(
            shop, [c["id"] for c in v1.bootstrap(self.route.device, "2")["customers"]]
        )
        self.route.rejected(
            self.route.event("sale", dict(self.route.sale(), customerId=key)),
            frappe.PermissionError,
        )

    def test_registration_replay_primary_links_and_duplicate_identity(self):
        p = dict(
            name="Example outlet",
            phone="+94 81 000 0101",
            mobile="0770000012",
            contactName="Example owner",
            email="example-outlet@example.com",
            address="Training Street",
            address2="Unit 2",
            town="Kandy",
            category="Store",
            channel="Retail",
            **test_route.evidence(),
        )
        for invalid in (
            dict(nic="blocked"),
            dict(brNumber="blocked"),
            dict(town="Other"),
            dict(category=["!=", ""]),
            dict(channel=""),
            dict(phone="0000000101"),
            dict(address=" "),
            dict(mobile="0810000011"),
            dict(photo=""),
        ):
            self.route.rejected(self.route.event("customer", p | invalid))
        self.assertFalse(frappe.db.exists("Customer", dict(customer_name=p["name"])))
        key, shop = self.route.send("customer", p)
        route = v1.bootstrap(self.route.device, "2")
        saved = next(c for c in route["customers"] if c["id"] == shop)
        self.assertEqual((saved["area"], saved["phone"]), ("Kandy", "0810000101"))
        customer = frappe.get_doc("Customer", shop)
        address = frappe.get_doc("Address", customer.customer_primary_address)
        self.assertEqual(
            (address.address_line1, address.address_line2, address.city),
            ("Training Street", "Unit 2", "Kandy"),
        )
        self.assertEqual(frappe.db.count("Field Route Stop", {"customer": shop}), 1)
        for dt in ("Contact", "Address"):
            self.assertEqual(
                frappe.db.count(
                    "Dynamic Link",
                    dict(
                        link_doctype="Customer",
                        link_name=shop,
                        parenttype=dt,
                    ),
                ),
                1,
            )
        data = json.loads(
            frappe.db.get_value("Mobile Sync Transaction", key, "details")
        )
        self.assertEqual(
            set(data), {"latitude", "longitude", "town", "category", "channel"}
        )
        self.assertEqual(data["channel"], "Retail")
        other = dict(
            p,
            name="Another outlet",
            phone="0810000111",
            mobile="0770000111",
            email="another@example.com",
        )
        self.options["duplicateApproval"] = False
        for duplicate in (
            dict(phone="0810000101"),
            dict(phone="+94770000012"),
            dict(email=p["email"].upper()),
            dict(name="Example  outlet"),
        ):
            self.route.rejected(self.route.event("customer", other | duplicate))
        visit = dict(
            customerId=key,
            arrival=test_route.timestamp(),
            outcome="closed",
            remark="Closed for training",
            sequenceReason="New customer visit",
            **test_route.evidence(),
        )
        _, ref = self.route.send("visit", visit)
        self.assertEqual(frappe.db.get_value("Customer Visit", ref, "customer"), shop)

    def test_configured_visit_evidence_scoping_replay_and_no_posting(self):
        p = dict(
            customerId=self.route.customer,
            arrival=test_route.timestamp(),
            outcome="non_usable",
            remark="Temporary closure",
            competitor=dict(
                brand="Example",
                product="Sample",
                price=12345,
                stock=2,
                promotion="None",
            ),
            survey=[dict(question="Preferred product?", answer="Sample")],
            displays=["Shelf labels"],
            **test_route.evidence(),
        )
        self.route.rejected(
            self.route.event("visit", dict(p, customerId="Training Shop 3")),
            frappe.PermissionError,
        )
        for invalid in (
            dict(outcome="other"),
            dict(remark=" "),
            dict(outcome="stock_available", remark=""),
            dict(displays=["other"]),
            dict(displays=p["displays"] * 2),
            dict(survey=p["survey"] * 2),
            dict(survey=[dict(question="Other", answer="x")]),
            dict(competitor=dict(p["competitor"], price=-1)),
            dict(competitor=dict(p["competitor"], stock=True)),
            dict(photo=""),
            dict(competitor=dict(p["competitor"], nic="blocked")),
            dict(lines=[]),
        ):
            self.route.rejected(self.route.event("visit", p | invalid))
        with patch.dict(frappe.conf, field_sales_mobile={}):
            self.route.rejected(self.route.event("visit", p))
            self.route.rejected(self.route.event("visit", dict(p, outcome="closed")))
        key, ref = self.route.send("visit", p)
        record = frappe.get_doc("Mobile Sync Transaction", key)
        self.assertEqual(
            (record.customer, record.reference), (self.route.customer, ref)
        )
        data = json.loads(record.details)
        self.assertEqual(
            set(data),
            {"latitude", "longitude", "accuracy", "competitor", "survey", "displays"},
        )
        self.assertEqual(data["competitor"], p["competitor"])
        self.assertEqual(data["survey"], p["survey"])
        self.assertEqual(data["displays"], p["displays"])
        self.assertEqual(
            frappe.db.count(
                "File",
                dict(
                    attached_to_doctype="Customer Visit",
                    attached_to_name=ref,
                    is_private=1,
                ),
            ),
            1,
        )
        self.assertEqual(
            frappe.db.count("Customer Visit", {"workday": self.route.session_id}), 1
        )
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)
