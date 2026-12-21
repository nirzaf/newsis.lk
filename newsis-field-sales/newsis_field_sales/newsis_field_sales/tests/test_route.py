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
        for damaged in (True, False):
            self.send(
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
            phone="0000000011",
            address="Test Road",
            creditLimit=999999,
            **evidence(),
        )
        new, shop = self.send("customer", p)
        self.assertEqual(shop, "Pilot Shop")
        self.rejected(self.event("customer", p))
        self.assertEqual(len(v1.bootstrap(self.device)["customers"]), 3)
        self.customer = new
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
        for code in [cheque, bank]:
            approved = v1.verify_collection(code, "Cleared")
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
