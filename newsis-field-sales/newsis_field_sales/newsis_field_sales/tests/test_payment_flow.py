"""Real vouchers only on the rollback-protected, disposable sales-test.local fixture."""

from unittest.mock import patch
from uuid import UUID, uuid5

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot
from newsis_field_sales.access import insert
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route


class TestPaymentFlow(IntegrationTestCase):
    # Share the guarded device approval and savepoint without inheriting unrelated tests.
    setUp = test_route.TestRoute.setUp
    tearDown = test_route.TestRoute.tearDown
    send = test_route.TestRoute.send
    event = test_route.TestRoute.event
    sale = test_route.TestRoute.sale
    rejected = test_route.TestRoute.rejected

    def test_split_sale_replay_and_clearance(self):
        frappe.set_user("Administrator")
        settings = frappe.get_single("Field Sales Settings")
        mode = insert(
            "Mode of Payment",
            mode_of_payment="Test terminal",
            type="Bank",
            enabled=1,
            accounts=[
                dict(company=settings.company, default_account=settings.bank_account)
            ],
        )
        bank = insert("Bank", bank_name="Test remitting bank")
        frappe.set_user(pilot.REP_USER)
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        card = dict(method="Card", amount=self.rate, referenceNo="TX-123")
        transfer = dict(
            method="Bank",
            amount=self.rate,
            bankId=bank.name,
            referenceNo="TR-123",
            photo=test_route.evidence()["photo"],
        )
        sale = self.sale(3) | dict(payments=[card, transfer])
        options = dict(checkoutMethods=["Bank", "Card"], cardMode=mode.name)
        with patch.dict(frappe.conf, field_sales_mobile=options):
            self.rejected(self.event("sale", sale))
            options["splitPayments"] = True
            self.rejected(
                self.event(
                    "sale",
                    sale | dict(payments=[card, transfer | dict(photo="invalid")]),
                )
            )
            self.assertEqual(frappe.db.count("Payment Entry"), 0)
            self.assertEqual(frappe.db.count("Cheque Register"), 0)
            parent, invoice = self.send("sale", sale)  # sends the same event twice
            held = [str(uuid5(UUID(parent), method)) for method in ("Card", "Bank")]
            self.assertEqual(frappe.db.count("Payment Entry"), 1)
            self.assertEqual(frappe.db.count("Cheque Register"), 2)
            self.assertTrue(
                frappe.db.exists(
                    "File",
                    dict(
                        attached_to_doctype="Cheque Register",
                        attached_to_name=held[1],
                        is_private=1,
                    ),
                )
            )
            self.assertEqual(
                frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"),
                2 * self.rate / 100,
            )
            self.assertRaises(
                frappe.PermissionError, v1.verify_collection, held[0], "Cleared"
            )
            frappe.set_user(pilot.MANAGER_USER)
            options.pop("cardMode")
            self.assertRaises(
                frappe.ValidationError, v1.verify_collection, held[0], "Cleared"
            )
            options["cardMode"] = mode.name
            for key, expected in zip(held, [mode.name, "Wire Transfer"]):
                result = v1.verify_collection(key, "Cleared")
                self.assertEqual(v1.verify_collection(key, "Cleared"), result)
                entry = frappe.get_doc("Payment Entry", result["reference"])
                self.assertEqual(entry.mode_of_payment, expected)
                self.assertEqual(entry.paid_to, settings.bank_account)
                self.assertEqual(entry.references[0].reference_name, invoice)
            self.assertEqual(frappe.db.count("Payment Entry"), 3)
            frappe.set_user(pilot.REP_USER)
            report = v1.bootstrap(self.device, "2")["report"]
            self.assertEqual(
                report["receipts"][parent], dict(Card="Cleared", Bank="Cleared")
            )
            self.assertEqual(
                sum(day["collections"] for day in report["days"]), 3 * self.rate
            )
            self.assertEqual(
                frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"), 0
            )
