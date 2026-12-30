"""Exercise actual ERPNext controller paths on a disposable training site."""

from uuid import uuid4
from datetime import datetime, timezone
import io
import base64
from PIL import Image
import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales.api import v1
from newsis_field_sales import pilot


def key():
    return str(uuid4())


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def approve_training_bank():
    from newsis_field_sales import settings
    from newsis_field_sales.access import insert

    frappe.set_user("Administrator")
    bank = insert("Bank", bank_name="Training Bank")
    frappe.set_user(pilot.MANAGER_USER)
    version = settings.business_settings()["version"]
    settings.save_business_settings(version, {"chequeBanks": [bank.name]}, "Test cheque approval")
    frappe.set_user(pilot.REP_USER)


def evidence():
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), color="#99bb55").save(buf, "JPEG")
    return dict(
        latitude=7.29,
        longitude=80.63,
        accuracy=5,
        photo="data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(),
    )


class TestRoute(IntegrationTestCase):
    def setUp(self):
        pilot.guard()
        self.assertEqual(frappe.local.site, "sales-test.local")
        frappe.db.savepoint("route_test")
        self.device = key()
        self.session_id = key()
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.register(self.device)["status"], "Pending")
        self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device)
        self.assertRaises(frappe.PermissionError, v1.dashboard)
        self.assertRaises(
            frappe.PermissionError, v1.device_status, self.device, "Active"
        )
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Active")
        frappe.set_user(pilot.REP_USER)
        self.data = v1.bootstrap(self.device)
        self.customer = self.data["customers"][0]["id"]
        self.stock = {i["sku"]: i["stock"] for i in self.data["products"]}
        self.sku = self.data["products"][0]["sku"]
        self.rate = self.data["products"][0]["price"]

    def event(self, kind, payload):
        return dict(
            id=key(),
            type=kind,
            payload=payload,
            createdAt=timestamp(),
            location=dict(latitude=7.29,longitude=80.63,accuracy=5),
            sessionId=self.session_id,
            deviceId=self.device,
        )

    def send(self, kind, payload):
        event = self.event(kind, payload)
        result = v1.push(event)
        self.assertEqual(v1.push(event), result)
        return event["id"], result["reference"]

    def sale(self, count=3):
        return dict(
            customerId=self.customer,
            reference="TEST-" + key(),
            cash=self.rate,
            total=count * self.rate,
            lines=[
                dict(sku=self.sku, qty=count, price=self.rate, taxBps=0, discountBps=0)
            ],
        )

    def test_reapprove_requires_current_revocation_and_free_slot(self):
        other = key()
        v1.register(other)
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Revoked")
        revision = str(frappe.db.get_value("Registered Mobile Device", self.device, "modified"))
        self.assertRaises(frappe.ValidationError, v1.device_status, self.device, "Active")
        self.assertRaises(frappe.ValidationError, v1.device_status, self.device, "Active", "stale")
        frappe.set_user(pilot.REP_USER)
        self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device, "2", browse="1")
        self.assertRaises(frappe.PermissionError, v1.device_status, self.device, "Active", revision)
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(other, "Active")
        self.assertRaises(frappe.ValidationError, v1.device_status, self.device, "Active", revision)
        v1.device_status(other, "Revoked")
        self.assertEqual(v1.device_status(self.device, "Active", revision)["status"], "Active")

    def test_live_access_policy_on_disposable_site(self):
        from unittest.mock import patch

        with patch.dict(frappe.conf, field_sales_pilot=0, field_sales_posting=0):
            self.assertEqual(v1.session()["user"], pilot.REP_USER)
            self.assertEqual(v1.register(self.device)["status"], "Active")
            self.assertTrue(v1.register(self.device)["readOnly"])
            directory = v1.bootstrap(self.device, "2", browse="1")
            self.assertTrue(directory["readOnly"])
            self.assertTrue(directory["products"])
            self.assertTrue(directory["customers"])
            self.assertEqual(directory["invoices"], [])
            self.assertFalse(any(c["outstanding"] or c["creditLimit"] for c in directory["customers"]))
            self.assertRaises(frappe.PermissionError, v1.dashboard)
            self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device)
            self.assertRaises(
                frappe.PermissionError, v1.push, self.event("checkin", {})
            )
            frappe.conf.field_sales_posting = 1
            self.assertEqual(v1.bootstrap(self.device)["user"], pilot.REP_USER)
            missing = self.event("checkin", dict(stock=self.stock))
            self.rejected(missing)
            frappe.set_user("Administrator")
            self.assertIn(
                missing["id"], [i["event"] for i in v1.dashboard()["incidents"]]
            )
            self.assertRaises(frappe.PermissionError, v1.register, self.device)
            frappe.set_user(pilot.MANAGER_USER)
            self.assertEqual(v1.session()["roles"], ["Field Sales Manager"])
            self.assertRaises(
                frappe.PermissionError, v1.approve_adjustment, self.session_id, "Denied"
            )
            self.assertRaises(frappe.PermissionError, v1.issue_invoice, key(), 1)
            self.assertRaises(frappe.PermissionError, v1.register, self.device)
            frappe.set_user(pilot.REP_USER)
            self.send("checkin", dict(stock=self.stock, **evidence()))

    def test_production_admin_management(self):
        from unittest.mock import patch
        from newsis_field_sales.access import authorized
        from newsis_field_sales.install import ACCOUNTS, MANAGER, STOCK

        with patch.dict(frappe.conf, field_sales_pilot=0, field_sales_posting=0):
            frappe.set_user("Administrator")
            self.assertEqual(set(v1.session()["roles"]), {MANAGER, ACCOUNTS, STOCK})
            for role in (MANAGER, ACCOUNTS, STOCK):
                self.assertEqual(authorized(role), "Administrator")
            self.assertFalse(v1.dashboard()["postingEnabled"])
            request = (key(), pilot.WAREHOUSE, "Unload", {self.sku: 1})
            self.assertRaises(frappe.PermissionError, v1.transfer, *request)
            self.assertRaises(
                frappe.PermissionError, v1.verify_collection, key(), "Cleared"
            )
            self.assertRaises(
                frappe.PermissionError, v1.approve_adjustment, self.session_id, "Review"
            )
            self.assertRaises(frappe.PermissionError, v1.register, self.device)
            frappe.conf.field_sales_posting = 1
            self.assertTrue(v1.dashboard()["postingEnabled"])
            result = v1.transfer(*request)
            self.assertEqual(result, v1.transfer(*request))
            for user in (pilot.MANAGER_USER, pilot.REP_USER):
                frappe.set_user(user)
                self.assertRaises(frappe.PermissionError, v1.transfer, *request)
                self.assertRaises(
                    frappe.PermissionError, v1.verify_collection, key(), "Cleared"
                )
                self.assertRaises(
                    frappe.PermissionError,
                    v1.approve_adjustment,
                    self.session_id,
                    "Review",
                )

    def test_area_from_primary_address(self):
        from newsis_field_sales.access import insert

        self.assertNotIn("area", self.data["customers"][0])
        first = v1.bootstrap(self.device, "2", "full")
        self.assertTrue(all(c["area"] == "" for c in first["customers"]))
        frappe.set_user("Administrator")
        address = insert(
            "Address",
            address_title=key(),
            address_type="Billing",
            address_line1="1 Kandy Road",
            city="Akurana",
            country="Sri Lanka",
            links=[dict(link_doctype="Customer", link_name=self.customer)],
        )
        frappe.db.set_value("Customer", self.customer, "customer_primary_address", address.name)
        frappe.set_user(pilot.REP_USER)
        changed = v1.bootstrap(self.device, "2", first["revisions"])
        areas = {c["id"]: c["area"] for c in changed["customers"]}
        self.assertEqual(areas[self.customer], "Akurana")
        self.assertEqual(set(areas), {c["id"] for c in self.data["customers"]})

    def test_master_refresh(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from newsis_field_sales.catalog import _thumbnail

        first = v1.bootstrap(self.device, "2", "full")
        second = v1.bootstrap(self.device, "2", first["revisions"])
        self.assertEqual(first["revisions"], second["revisions"])
        for section in ("products", "customers", "invoices"):
            self.assertNotIn(section, second)
        version = first["revisions"].split(".")
        version[1] = "stale"
        changed = v1.bootstrap(self.device, "2", ".".join(version))
        self.assertEqual(changed["customers"], first["customers"])
        self.assertNotIn("products", changed)
        with TemporaryDirectory() as folder:
            root = Path(folder)
            public = root / "files"
            public.mkdir()
            Image.new("RGB", (500, 240)).save(public / "my product.jpg")
            Image.new("RGB", (500, 240)).save(root / "secret.jpg")
            image = _thumbnail(public, "/files/my%20product.jpg")
            self.assertTrue(image.startswith("data:image/jpeg;base64,"))
            self.assertIsNone(_thumbnail(public, "/files/%2e%2e/secret.jpg"))
            self.assertIsNone(_thumbnail(public, "https://example.org/image.png"))

    def test_incomplete_settings(self):
        from unittest.mock import patch

        frappe.set_user("Administrator")
        options = v1.setup_options()
        missing = dict(options["values"], bank_account="")
        self.assertRaises(
            frappe.ValidationError, v1.save_setup, missing, options["revision"], 0, 0
        )
        frappe.db.set_single_value("Field Sales Settings", "bank_account", None)
        options = v1.setup_options()
        with patch.dict(frappe.conf, field_sales_pilot=0, field_sales_posting=0):
            self.assertTrue(v1.save_setup(missing, options["revision"], 0, 0)["saved"])
            self.assertFalse(v1.setup_options()["values"]["bank_account"])
            frappe.conf.field_sales_posting = 1
            frappe.set_user(pilot.REP_USER)
            self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device)

    def test_manager_settings(self):
        self.assertRaises(frappe.PermissionError, v1.setup_options)
        frappe.set_user("Administrator")
        options = v1.setup_options()
        self.assertTrue(options["sellers"])
        for key, value in options["values"].items():
            self.assertIn(value, options["choices"][key])
        invalid = dict(options["values"], damaged=pilot.WAREHOUSE)
        self.assertRaises(
            frappe.ValidationError, v1.save_setup, invalid, options["revision"], 0, 0
        )
        self.assertTrue(
            v1.save_setup(options["values"], options["revision"], 125, 0)["saved"]
        )
        self.assertEqual(v1.setup_options()["discount"], 125)
        self.assertRaises(
            frappe.ValidationError,
            v1.save_setup,
            options["values"],
            options["revision"],
            0,
            1,
        )
        seller = next(iter(options["sellers"]))
        self.assertRaises(
            frappe.ValidationError,
            v1.assign_route,
            seller,
            pilot.WAREHOUSE,
            "Duplicate",
            [self.customer],
            1,
        )
        frappe.delete_doc("Vehicle Assignment", pilot.REP_USER)
        frappe.delete_doc("Route Assignment", pilot.REP_USER)
        self.assertEqual(
            v1.assign_route(seller, pilot.WAREHOUSE, "Fresh route", [self.customer], 1)[
                "assigned"
            ],
            pilot.REP_USER,
        )

    def test_multiple_routes(self):
        from newsis_field_sales import visibility
        from newsis_field_sales.access import insert

        frappe.set_user("Administrator")
        options = v1.setup_options()
        seller = next(iter(options["sellers"]))
        old = options["assignments"][pilot.REP_USER]
        primary = self.data["route"]
        second = insert("Field Sales Route", route_name="Second route", enabled=1).name
        shop = frappe.db.get_value("Customer", {"customer_name": "Training Shop 3"}, "name")
        insert("Field Route Stop", route=second, customer=shop, shop_name="Training Shop 3")
        args = (seller, pilot.WAREHOUSE, primary, [], 0, [second], old["revision"])
        self.assertEqual(v1.assign_route(*args)["assigned"], pilot.REP_USER)
        self.assertRaises(frappe.ValidationError, v1.assign_route, *args)
        frappe.set_user(pilot.REP_USER)
        self.assertRaises(frappe.ValidationError, v1.bootstrap, self.device, route="Other")
        selected = v1.bootstrap(self.device, route=second)
        self.assertEqual(set(selected["routes"]), {primary, second})
        self.assertEqual([c["id"] for c in selected["customers"]], [shop])
        self.assertRaises(frappe.ValidationError, v1.push, self.event(
            "checkin", dict(stock=self.stock, route="Other", **evidence())))
        self.send("checkin", dict(stock=self.stock, route=second, **evidence()))
        self.assertEqual(v1.bootstrap(self.device)["route"], second)
        self.assertEqual(visibility.scope(pilot.REP_USER), [shop])
        self.send("visit", dict(customerId=shop, outcome="sale", arrival=timestamp(),
                                remark="", **evidence()))
        self.assertRaises(frappe.ValidationError, v1.bootstrap, self.device, route=primary)
        frappe.set_user("Administrator")
        report = v1.dashboard()["routes"][0]
        self.assertEqual(report["route"], second)
        self.assertEqual(report["customerCount"], 1)
        rev = v1.setup_options()["assignments"][pilot.REP_USER]["revision"]
        self.assertRaises(frappe.ValidationError, v1.assign_route, seller, pilot.WAREHOUSE,
                          primary, [], 0, [], rev)
        frappe.set_user(pilot.REP_USER)
        self.send("checkout", dict(stock=self.stock, cash=0, **evidence()))
        self.assertEqual(v1.bootstrap(self.device, route=primary)["route"], primary)

    def test_attendance(self):
        point = dict(latitude=7.29, longitude=80.63, accuracy=5)
        self.rejected(self.event("checkin",dict(stock=self.stock,**point)))
        self.send("checkin", dict(stock=self.stock, **evidence()))
        self.assertRaises(frappe.PermissionError, v1.attendance, self.session_id)
        self.send("checkout", dict(stock=self.stock, cash=0, **evidence()))
        frappe.set_user(pilot.MANAGER_USER)
        details = v1.attendance(self.session_id)
        self.assertTrue(details["checkin"]["photo"].startswith("data:image/jpeg;base64,"))
        self.assertTrue(
            details["checkout"]["photo"].startswith("data:image/jpeg;base64,")
        )
        for entry in details.values():
            self.assertEqual(entry["location"], [7.29, 80.63])

    def test_no_pin(self):
        for kind in ("checkin", "customer"):
            with self.assertRaises(frappe.ValidationError):
                v1.HANDLERS[kind](None, {"accuracy": 1, "longitude": 10}, None)

    def test_assigned_price_cases_and_submitted_order(self):
        from unittest.mock import patch

        frappe.set_user("Administrator")
        if not frappe.db.exists("UOM", "CS"):
            pilot.insert("UOM", uom_name="CS", must_be_whole_number=1)
        product = frappe.get_doc("Item", self.sku)
        product.append("uoms", dict(uom="CS", conversion_factor=6))
        product.save()
        for buyer in (self.customer, "Training Shop 3"):
            pilot.insert(
                "Item Price",
                item_code=self.sku,
                uom="Pcs",
                price_list="RETAIL",
                customer=buyer,
                price_list_rate=100,
                valid_from=frappe.utils.today(),
            )
        frappe.set_user(pilot.REP_USER)
        enabled = dict(orders=True, specialOrders=True, submitOrders=True)
        with patch.dict(frappe.conf, field_sales_mobile=enabled):
            products = v1.bootstrap(self.device, "2")["products"]
            selected = next(item for item in products if item["sku"] == self.sku)
            self.assertEqual(selected["customerPrices"], {self.customer: 10000})
            self.assertEqual(selected["caseSize"], 6)
            self.send("checkin", dict(stock=self.stock, **evidence()))
            order = dict(
                customerId=self.customer,
                delivery=frappe.utils.today(),
                special=False,
                reason="",
                total=80000,
                lines=[
                    dict(
                        sku=self.sku,
                        qty=8,
                        caseSize=6,
                        price=10000,
                        taxBps=0,
                        discountBps=0,
                    )
                ],
            )
            self.rejected(
                self.event(
                    "order", dict(order, lines=[dict(order["lines"][0], caseSize=4)])
                )
            )
            _, submitted = self.send("order", order)
            self.assertEqual(
                frappe.db.get_value("Sales Order", submitted, "docstatus"), 1
            )
            self.rejected(self.event("order", dict(order, special=True)))
            statuses = v1.bootstrap(self.device, "2")["report"]["orders"]
            self.assertEqual(len(statuses), 1)
            self.assertNotIn("Draft", statuses.values())
            self.assertEqual(frappe.db.count("Sales Invoice"), 0)
            self.assertEqual(frappe.db.count("Payment Entry"), 0)

    def test_order_drafts_are_replay_safe_and_never_create_invoices(self):
        from unittest.mock import patch

        self.send("checkin", dict(stock=self.stock, **evidence()))
        order = self.sale(1)
        del order["reference"], order["cash"]
        order.update(
            delivery=frappe.utils.today(), special=False, reason="Office review"
        )
        with patch.dict(frappe.conf, field_sales_mobile=dict(orders=False, specialOrders=False)):
            self.rejected(self.event("order", order))
        with patch.dict(
            frappe.conf, field_sales_mobile=dict(orders=True, specialOrders=True, submitOrders=False)
        ):
            for invalid in (dict(special=True), dict(replaces=key()), dict(cash=1),
                            dict(payments=[]), dict(returnCredit={}), dict(special=0)):
                self.rejected(self.event("order", order | invalid))
            self.rejected(
                self.event("order", dict(order, customerId="Training Shop 3")),
                frappe.PermissionError,
            )
            self.rejected(
                self.event(
                    "order",
                    dict(order, lines=[dict(order["lines"][0], caseSize=99999)]),
                )
            )
            for reason in ("", "Office review"):
                _, reference = self.send("order", dict(order, reason=reason))
                saved = frappe.get_doc("Sales Order", reference)
                self.assertEqual(saved.docstatus, 0)
                self.assertEqual(saved.customer, self.customer)
                self.assertEqual(saved.items[0].qty, 1)
                self.assertEqual(saved.items[0].item_code, self.sku)
                self.assertEqual(saved.grand_total, self.rate / 100)
        self.assertEqual(
            v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku]
        )
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)

    def test_overnight_replay_preserves_shift_and_cash_across_colombo_midnight(self):
        from datetime import timedelta
        from zoneinfo import ZoneInfo

        boundary = datetime.now(ZoneInfo("Asia/Colombo")).replace(
            hour=0, minute=0, second=0, microsecond=0
        ) - timedelta(days=1)
        events = [
            self.event("checkin", dict(stock=self.stock, **evidence())),
            self.event("sale", self.sale(1)),
            self.event("sale", self.sale(1)),
            self.event("checkout", dict(cash=2 * self.rate, **evidence())),
        ]
        for event, minutes in zip(events, (-10, -1, 1, 10), strict=True):
            event["createdAt"] = (boundary + timedelta(minutes=minutes)).astimezone(timezone.utc).isoformat()
        receipts = [v1.push(event) for event in events]
        for event, receipt in reversed(list(zip(events, receipts, strict=True))):
            self.assertEqual(v1.push(event), receipt)
            row = frappe.get_doc("Mobile Sync Transaction", event["id"])
            self.assertEqual((row.session_id, row.agent, row.warehouse, row.occurred),
                             (self.session_id, pilot.REP_USER, pilot.WAREHOUSE, event["createdAt"]))
        closing = frappe.get_doc("Field Sales Settlement", receipts[-1]["reference"])
        self.assertEqual(closing.workday, self.session_id)
        self.assertEqual(closing.state, "Balanced")
        self.assertEqual(closing.expected * 100, 2 * self.rate)
        self.assertEqual(frappe.db.count("Field Sales Settlement"), 1)
        self.assertEqual(frappe.db.count("Payment Entry"), 2)
        self.assertEqual(frappe.db.count("Sales Invoice"), 2)

    def test_route(self):
        self.assertEqual(len(self.data["customers"]), 2)
        self.send("checkin", dict(stock=self.stock, **evidence()))
        self.send(
            "visit",
            dict(
                customerId=self.customer,
                outcome="sale",
                arrival=timestamp(),
                remark="",
                **evidence(),
            ),
        )
        sale_id, number = self.send("sale", self.sale())
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", number, "outstanding_amount"),
            2 * self.rate / 100,
        )
        self.assertEqual(
            v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 3
        )
        invoice2, _ = self.send("sale", self.sale())
        self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cash",
                amount=2 * self.rate,
                allocations=[
                    dict(invoiceId=i, amount=self.rate) for i in (sale_id, invoice2)
                ],
            ),
        )
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", number, "outstanding_amount"),
            self.rate / 100,
        )
        from newsis_field_sales.tests.test_returns import inspect_return

        for damaged in (True, False):
            _, approval = self.send(
                "return",
                dict(
                    invoiceId=invoice2,
                    sku=self.sku,
                    qty=1,
                    damaged=damaged,
                    reason="test",
                    photo=evidence()["photo"],
                ),
            )
            inspect_return(approval)
        self.stock[self.sku] -= 5
        self.assertEqual(
            v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku]
        )
        self.assertEqual(v1.catalog.inventory("DAMAGED GOODS STORE - NCH")[self.sku], 1)
        self.send(
            "checkout",
            dict(stock=self.stock, cash=4 * self.rate, remark="", **evidence()),
        )
        frappe.set_user(pilot.MANAGER_USER)
        result = v1.dashboard()
        self.assertEqual(result["settlements"][0]["status"], "Balanced")
        self.assertEqual(len(result["transactions"]), 8)

    def tearDown(self):
        frappe.set_user("Administrator")
        frappe.db.rollback(save_point="route_test")

    def rejected(self, event, exc=frappe.ValidationError):
        frappe.db.savepoint("bad_request")
        try:
            self.assertRaises(exc, v1.push, event)
        finally:
            frappe.db.rollback(save_point="bad_request")

    def test_permissions_and_conflict(self):
        self.assertFalse(
            frappe.has_permission("Customer", "read", doc="Training Shop 3")
        )
        self.assertFalse(frappe.has_permission("Sales Invoice", "create"))
        self.assertFalse(frappe.has_permission("Payment Entry", "create"))
        self.assertFalse(frappe.has_permission("Stock Entry", "create"))
        self.assertEqual(len(frappe.get_list("Customer")), 2)
        self.rejected(self.event("sale", self.sale()), frappe.DoesNotExistError)
        self.rejected(
            self.event(
                "checkin", dict(stock=self.stock, **(evidence() | {"photo": "invalid"}))
            )
        )
        self.assertFalse(frappe.db.exists("Field Sales Session", self.session_id))
        event = self.event("checkin", dict(stock=self.stock, **evidence()))
        v1.push(event)
        event["payload"]["accuracy"] = 6
        self.rejected(event)
        invalid = self.sale()
        invalid["lines"][0]["price"] -= 1
        self.rejected(self.event("sale", invalid))
        self.rejected(self.event("sale", self.sale(51)))
        self.rejected(
            self.event("sale", dict(self.sale(), customerId="Training Shop 3")),
            frappe.PermissionError,
        )
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 50)
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)
        frappe.set_user(pilot.MANAGER_USER)
        self.assertEqual(v1.device_status(self.device, "Revoked")["status"], "Revoked")
        frappe.set_user(pilot.REP_USER)
        self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device)
        self.rejected(event, frappe.PermissionError)
        self.assertEqual(frappe.get_list("Customer"), [])

    def test_enrolment_and_settlement(self):
        self.send("checkin", dict(stock=self.stock, **evidence()))
        p = dict(
            name="Pilot Shop",
            phone="0810000011",
            contactName="Pilot Contact",
            category="Retailer",
            email="shop@example.com",
            mobile="0770000012",
            address="Test Road",
            creditLimit=999999,
            **evidence(),
        )
        new, shop = self.send("customer", p)
        self.assertEqual(shop, "Pilot Shop")
        repeated, pending = self.send("customer", p)
        self.assertTrue(frappe.db.get_value("Customer", pending, "disabled"))
        self.assertEqual(frappe.db.get_value("Field Approval", repeated, "state"), "Pending")
        self.rejected(self.event("sale", dict(self.sale(1), customerId=repeated)), frappe.PermissionError)
        self.assertEqual(len(v1.bootstrap(self.device)["customers"]), 3)
        saved = next(
            c for c in v1.bootstrap(self.device, "2")["customers"] if c["id"] == shop
        )
        for field in ("phone", "mobile", "address", "contactName", "email"):
            self.assertEqual(saved[field], p[field])
        self.customer = new
        # Online sales no longer require an individual limit. Exercise the
        # cash-only policy explicitly before settling the single cash sale.
        from unittest.mock import patch
        with patch.dict(frappe.conf, field_sales_mobile=dict(creditSales=False)):
            self.rejected(self.event("sale", self.sale()))
        sale_id, number = self.send("sale", self.sale(1))
        self.assertEqual(frappe.db.get_value("Sales Invoice", number, "customer"), shop)
        self.rejected(
            self.event(
                "return",
                dict(
                    invoiceId=sale_id,
                    sku=self.sku,
                    qty=2,
                    damaged=False,
                    reason="oversized",
                ),
            )
        )
        self.send(
            "checkout",
            dict(stock=self.stock, cash=0, remark="pending review", **evidence()),
        )
        self.rejected(self.event("sale", self.sale(1)))
        frappe.set_user(pilot.MANAGER_USER)
        day = v1.dashboard()["settlements"][0]
        self.assertEqual(day["status"], "Review")
        self.assertEqual(day["variance"], {self.sku: 1})
        self.assertEqual(day["difference"], -self.rate)

    def test_cheque_and_bank(self):
        approve_training_bank()
        self.send("checkin", dict(stock=self.stock, **evidence()))
        sale_id, number = self.send("sale", self.sale(4))
        front = evidence()["photo"]
        receipt = dict(
            customerId=self.customer,
            method="Cheque",
            amount=self.rate,
            allocations=[dict(invoiceId=sale_id, amount=self.rate)],
            bank="Training Bank",
            branch="Kandy",
            chequeDate=frappe.utils.today(),
            chequeNo="00017",
            photo=front,
            backPhoto=front,
        )
        self.rejected(self.event("payment", receipt | {"backPhoto": None}))
        cheque, _ = self.send("payment", receipt)
        self.rejected(self.event("payment", receipt))
        bounce, _ = self.send("payment", receipt | {"chequeNo": "00018"})
        bank, _ = self.send("payment", receipt | {"method": "Bank"})
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertRaises(
            frappe.PermissionError, v1.verify_collection, cheque, "Cleared"
        )
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(
            frappe.ValidationError, v1.verify_collection, cheque, "Cleared"
        )
        for code in [cheque, bounce]:
            v1.verify_collection(code, "Pending deposit")
            v1.verify_collection(code, "Deposited")
        v1.verify_collection(bounce, "Bounced")
        self.assertRaises(
            frappe.ValidationError, v1.verify_collection, bounce, "Cleared"
        )
        self.assertRaises(frappe.ValidationError,v1.verify_collection,bank,"Cleared")
        for code in [cheque, bank]:
            approved = v1.verify_collection(code, "Cleared", reference="TR-LEGACY-1" if code == bank else "")
            self.assertEqual(approved, v1.verify_collection(code, "Cleared"))
        self.assertEqual(frappe.db.count("Payment Entry"), 3)
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", number, "outstanding_amount"),
            self.rate / 100,
        )

    def test_stock(self):
        self.assertRaises(
            frappe.PermissionError,
            v1.transfer,
            key(),
            pilot.WAREHOUSE,
            "Unload",
            {self.sku: 5},
        )
        self.assertRaises(
            frappe.PermissionError,
            v1.approve_adjustment,
            self.session_id,
            "Not authorised",
        )
        frappe.set_user(pilot.MANAGER_USER)
        for direction in ("Unload", "Load"):
            request = (key(), pilot.WAREHOUSE, direction, {self.sku: 5})
            move = v1.transfer(*request)
            self.assertEqual(move, v1.transfer(*request))
            self.assertRaises(
                frappe.ValidationError, v1.transfer, *request[:3], {self.sku: 1}
            )
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 50)
        self.assertEqual(frappe.db.count("Vehicle Loading Sheet"), 2)
        frappe.set_user(pilot.REP_USER)
        self.send("checkin", dict(stock=self.stock, **evidence()))
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(
            frappe.ValidationError,
            v1.transfer,
            key(),
            pilot.WAREHOUSE,
            "Unload",
            {self.sku: 1},
        )
        frappe.set_user(pilot.REP_USER)
        self.stock[self.sku] -= 1
        self.send(
            "checkout", dict(stock=self.stock, cash=0, remark="Short", **evidence())
        )
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 50)
        frappe.set_user(pilot.MANAGER_USER)
        posted = v1.approve_adjustment(self.session_id, "Recount confirmed")
        self.assertEqual(
            posted, v1.approve_adjustment(self.session_id, "Recount confirmed")
        )
        self.assertEqual(frappe.db.count("Stock Reconciliation"), 1)
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 49)

    def test_digital_invoices(self):
        from unittest.mock import patch
        from newsis_field_sales import invoices, notifications

        self.send("checkin", dict(stock=self.stock, **evidence()))
        settings = frappe.get_single("Field Sales Settings")
        frappe.set_user("Administrator")
        settings.sms_enabled = 1
        settings.save()
        frappe.set_user(pilot.REP_USER)
        event, number = self.send("sale", self.sale())
        self.assertRaises(frappe.PermissionError, v1.issue_invoice, number, 1)
        frappe.set_user("Administrator")
        self.assertEqual(frappe.db.count("Field Sales Notification"), 1)
        self.assertEqual(
            frappe.db.get_value("Field Sales Notification", event, "state"), "Pending"
        )
        self.assertRaises(frappe.ValidationError, v1.issue_invoice, number, 1)
        with patch.dict(frappe.conf, field_sales_invoice_downloads=True):
            self.assertRaises(frappe.ValidationError, v1.issue_invoice, number, 91)
            link = v1.issue_invoice(number, 1)
            self.assertEqual(invoices.redeem(link["token"]).name, number)
            v1.revoke_invoice(link["linkId"])
            self.assertRaises(frappe.PermissionError, invoices.redeem, link["token"])
            link = v1.issue_invoice(number, 1)
            with patch.object(
                invoices,
                "now_datetime",
                return_value=frappe.utils.add_days(frappe.utils.now_datetime(), 2),
            ):
                self.assertRaises(
                    frappe.PermissionError, invoices.redeem, link["token"]
                )
        with (
            patch.dict(
                frappe.conf,
                field_sales_sms={
                    "url": "https://example.invalid",
                    "token": "fixture",
                    "templates": {"invoice": "{reference}"},
                },
            ),
            patch.object(notifications.requests, "post") as post,
        ):
            post.return_value.status_code = 202
            notifications.retry_pending()
            notifications.retry_pending()
            post.assert_called_once()
            self.assertEqual(
                frappe.db.get_value("Field Sales Notification", event, "state"),
                "Accepted",
            )

    def test_catalogue_discount_and_free(self):
        self.assertTrue(
            all(
                p["discountBps"] == 0 and "maxDiscountBps" not in p
                for p in self.data["products"]
            )
        )
        data = v1.bootstrap(self.device, "2")
        rows = {p["sku"]: p for p in data["products"]}
        self.assertNotIn("TRAIN-004", self.stock)
        self.assertEqual(rows["TRAIN-004"]["stock"], 0)
        self.assertEqual(rows["TRAIN-004"]["price"], 32000)
        self.assertTrue(rows["TRAIN-005"]["catalogOnly"])
        self.assertEqual(rows["TRAIN-005"]["price"], 0)
        self.assertTrue(rows[self.sku]["freeIssueAllowed"])
        self.assertEqual(rows[self.sku]["maxDiscountBps"], 10000)
        self.assertEqual(rows[self.sku]["discountBps"], 0)
        self.stock.update({k: v["stock"] for k, v in rows.items()})
        self.rejected(
            self.event(
                "checkin", dict(stock=self.stock | {"TRAIN-004": 1}, **evidence())
            )
        )
        self.send("checkin", dict(stock=self.stock, **evidence()))
        request = self.sale(2)
        paid = request["lines"][0]
        free = paid | {"qty": 1, "freeIssue": True}
        paid["discountBps"] = 333
        discounted = self.rate - (self.rate * 333 + 5000) // 10000
        request.update(total=2 * discounted, lines=[paid, free], cash=0)
        self.rejected(
            self.event("sale", request | {"lines": [paid, free | {"qty": 49}]})
        )
        self.rejected(self.event("sale", request | {"lines": [paid, paid]}))
        self.rejected(
            self.event(
                "sale", request | {"lines": [paid | {"discountAmount": 50}, free]}
            )
        )
        self.rejected(
            self.event("sale", request | {"lines": [paid, free | {"discountBps": 500}]})
        )
        event, number = self.send("sale", request)
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 47)
        doc = frappe.get_doc("Sales Invoice", number)
        self.assertEqual(doc.items[0].amount, 2 * discounted / 100)
        self.assertEqual(doc.items[1].amount, 0)
        self.assertTrue(doc.items[1].is_free_item)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)
        request = dict(
            invoiceId=event, sku=self.sku, qty=1, damaged=False, reason="Trial"
        )
        from newsis_field_sales.tests.test_returns import inspect_return

        _, approval = self.send("return", request | {"freeIssue": True})
        cn = inspect_return(approval)
        self.assertEqual(frappe.db.get_value("Sales Invoice", cn, "grand_total"), 0)
        self.rejected(self.event("return", request | {"freeIssue": True}))
        current = v1.bootstrap(self.device, "2")["invoices"][0]
        self.assertEqual(current["id"], number)
        self.assertTrue(current["returnEligible"])
        self.assertEqual(current["customerId"], self.customer)
        _, approval = self.send("return", request | {"invoiceId": current["id"]})
        credit = inspect_return(approval)
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", credit, "grand_total"),
            -discounted / 100,
        )
        history = v1.bootstrap(self.device, "2")["invoices"][0]
        self.assertEqual(history["outstanding"], discounted)
        self.assertEqual(history["paid"], 0)
        self.assertEqual(history["returned"], {self.sku: 1, "free:" + self.sku: 1})
        self.assertEqual(history["lines"][0]["discountBps"], 333)
        self.assertEqual(history["lines"][1]["price"], self.rate)
        self.assertEqual(history["lines"][1]["amount"], 0)
        self.assertEqual(history["lines"][1]["discountBps"], 0)
        self.assertNotIn("discountAmount", history["lines"][1])
        self.assertTrue(history["lines"][1]["freeIssue"])
        old = v1.bootstrap(self.device)["invoices"][0]
        self.assertEqual(len(old["lines"]), 1)
        self.assertEqual(old["lines"][0]["price"], discounted)
        self.stock[self.sku] = 49
        self.send("checkout", dict(stock=self.stock, cash=0, remark="", **evidence()))

    def test_free_and_fixed(self):
        self.send("checkin", dict(stock=self.stock, **evidence()))
        p = self.sale(1)
        p["lines"][0]["freeIssue"] = True
        p["total"] = 0
        self.rejected(self.event("sale", p))
        _, gift = self.send("sale", p | {"cash": 0})
        self.assertEqual(frappe.db.count("Payment Entry"), 0)
        self.assertEqual(frappe.db.get_value("Sales Invoice", gift, "grand_total"), 0)
        p = self.sale(2)
        p["lines"][0]["discountAmount"] = 123
        p["total"] = p["cash"] = 2 * (self.rate - 123)
        _, sale = self.send("sale", p)
        data = v1.bootstrap(self.device, "2")
        docs = {i["id"]: i for i in data["invoices"]}
        self.assertEqual(docs[gift]["outstanding"], 0)
        self.assertEqual(docs[sale]["outstanding"], 0)
        self.assertEqual(docs[sale]["lines"][0].get("discountAmount"), 123)
        self.assertEqual(docs[sale]["lines"][0]["amount"], p["total"])
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 47)

    def test_authorisation_caps(self):
        self.send("checkin", dict(stock=self.stock, **evidence()))
        frappe.set_user("Administrator")
        settings = frappe.get_single("Field Sales Settings")
        settings.max_discount_bps = 500
        settings.free_issue_allowed = 0
        settings.save()
        frappe.set_user(pilot.REP_USER)
        p = self.sale(1)
        line = p["lines"][0]
        for change in [
            dict(discountBps=501),
            dict(discountAmount=self.rate // 20 + 1),
            dict(freeIssue=True),
        ]:
            delta = (
                self.rate
                if change.get("freeIssue")
                else change.get("discountAmount", (self.rate * 501 + 5000) // 10000)
            )
            self.rejected(
                self.event(
                    "sale",
                    p | dict(lines=[line | change], total=self.rate - delta, cash=0),
                )
            )
        p.update(cash=0, total=self.rate - self.rate // 20)
        line["discountAmount"] = self.rate // 20
        self.send("sale", p)
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 49)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)

    def test_unsupported_and_unavailable(self):
        frappe.set_user("Administrator")
        pilot.insert(
            "Item",
            item_code="TRAIN-SERVICE",
            item_name="Training Service",
            item_group="Products",
            is_stock_item=0,
            is_sales_item=1,
            stock_uom="Pcs",
        )
        pilot.insert(
            "Item Price",
            item_code="TRAIN-SERVICE",
            uom="Pcs",
            price_list="RETAIL",
            price_list_rate=90,
        )
        frappe.set_user(pilot.REP_USER)
        data = v1.bootstrap(self.device, "2")
        unsupported = next(r for r in data["products"] if r["sku"] == "TRAIN-SERVICE")
        self.assertEqual(unsupported["price"], 9000)
        self.assertTrue(unsupported["catalogOnly"])
        self.assertFalse(unsupported["freeIssueAllowed"])
        self.assertRaises(frappe.ValidationError, v1.bootstrap, self.device, "3")
        self.send("checkin", dict(stock=self.stock, **evidence()))
        p = self.sale(1)
        for row in data["products"]:
            if row["sku"] in ("TRAIN-004", "TRAIN-005", "TRAIN-SERVICE"):
                line = p["lines"][0] | {"sku": row["sku"], "price": row["price"]}
                self.rejected(
                    self.event(
                        "sale", p | dict(lines=[line], total=row["price"], cash=0)
                    )
                )
        for change in (dict(discountBps=10000), dict(discountAmount=self.rate)):
            self.rejected(
                self.event(
                    "sale", p | dict(lines=[p["lines"][0] | change], total=0, cash=0)
                )
            )
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)
        self.assertEqual(v1.catalog.inventory(pilot.WAREHOUSE)[self.sku], 50)

    def test_external_invoice_is_view_only(self):
        frappe.set_user("Administrator")
        numbers = []
        for customer in [self.customer, "Training Shop 3"]:
            invoice = pilot.submit(
                "Sales Invoice",
                company=pilot.COMPANY,
                customer=customer,
                currency="LKR",
                selling_price_list="RETAIL",
                posting_date=frappe.utils.today(),
                due_date=frappe.utils.today(),
                update_stock=1,
                disable_rounded_total=1,
                items=[
                    dict(
                        item_code=self.sku,
                        qty=1,
                        rate=self.rate / 100,
                        warehouse=pilot.WAREHOUSE,
                        uom="Pcs",
                    )
                ],
            )
            numbers.append(invoice.name)
        frappe.set_user(pilot.REP_USER)
        data = v1.bootstrap(self.device, "2")
        self.assertEqual([i["id"] for i in data["invoices"]], numbers[:1])
        external = data["invoices"][0]
        self.assertFalse(external["returnEligible"])
        self.assertEqual(external["outstanding"], self.rate)
        self.assertNotIn("returnEligible", v1.bootstrap(self.device)["invoices"][0])
        self.stock[self.sku] -= 2
        self.send("checkin", dict(stock=self.stock, **evidence()))
        self.rejected(
            self.event(
                "return",
                dict(
                    invoiceId=external["id"],
                    sku=self.sku,
                    qty=1,
                    damaged=False,
                    reason="Test",
                ),
            )
        )
        self.assertEqual(frappe.db.count("Sales Return Inspection"), 0)
