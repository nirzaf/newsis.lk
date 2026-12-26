"""Real vouchers and reports on the isolated site. No provider traffic or commits."""

from unittest.mock import patch
import frappe
from frappe.tests import IntegrationTestCase
from newsis_field_sales import customer_sms as sms
from newsis_field_sales.tests import test_route


class TestCustomerSMS(IntegrationTestCase):
    tearDown = test_route.TestRoute.tearDown
    send = test_route.TestRoute.send
    event = test_route.TestRoute.event
    sale = test_route.TestRoute.sale
    rejected = test_route.TestRoute.rejected

    def setUp(self):
        test_route.TestRoute.setUp(self)
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        self.company = frappe.db.get_single_value("Field Sales Settings", "company")
        frappe.db.set_value("Customer", self.customer, "mobile_no", "0770000000")
        cfg = patch.dict(
            frappe.conf,
            newsis_sms={"enabled": True, "token": "fixture", "company": self.company},
        )
        cfg.start()
        self.addCleanup(cfg.stop)

    def test_receipt(self):
        self.send("sale", self.sale())
        frappe.set_user("Administrator")
        self.assertEqual(frappe.db.count(sms.TABLE), 1)
        row = frappe.get_doc(sms.TABLE, {"kind": "Payment"})
        sms.payment_received(frappe.get_doc("Payment Entry", row.reference))
        self.assertEqual(frappe.db.count(sms.TABLE), 1)
        with (
            patch.object(frappe.db, "commit"),
            patch.object(sms.requests, "post") as post,
        ):
            post.return_value.status_code = 200
            post.return_value.json.return_value = {"status": "success"}
            sms.dispatch()
            sms.dispatch()
            self.assertEqual(post.call_count, 1)
            body = post.call_args.kwargs["json"]
            self.assertEqual(body["recipient"], "94770000000")
            self.assertEqual(body["sender_id"], "NEWSIS")
            token = body["message"].split("#")[-1]
        self.assertEqual(row.reload().state, "Accepted")
        self.assertNotIn(token, row.as_json())
        self.assertIsNone(
            frappe.db.get_value(sms.TABLE, {"token_digest": token}, "name")
        )
        with patch.dict(frappe.conf.newsis_sms, company="Different company"):
            self.assertRaises(frappe.PermissionError, sms.invoice_pdf, token)
        frappe.set_user("Guest")
        self.assertRaises(frappe.PermissionError, sms.invoice_pdf, "a" * 43)
        sms.invoice_pdf(token)
        self.assertTrue(frappe.local.response.filecontent.startswith(b"%PDF"))
        frappe.set_user("Administrator")
        with patch.object(
            sms,
            "now_datetime",
            return_value=frappe.utils.add_days(frappe.utils.now_datetime(), 2),
        ):
            self.assertRaises(frappe.PermissionError, sms.invoice_pdf, token)
        frappe.get_doc("Payment Entry", row.reference).cancel()
        frappe.set_user("Guest")
        self.assertRaises(frappe.PermissionError, sms.invoice_pdf, token)
        frappe.set_user("Administrator")
        with patch.object(
            sms,
            "now_datetime",
            return_value=frappe.utils.add_days(frappe.utils.now_datetime(), 2),
        ):
            sms.dispatch()
        self.assertFalse(row.reload().invoice_pdf)
        self.assertFalse(row.token_digest)

    def test_balance(self):
        self.send("sale", self.sale() | dict(cash=0))
        args = (self.company, self.customer)
        self.assertRaises(frappe.PermissionError, sms.balance, *args)
        frappe.set_user("Administrator")
        preview = sms.balance(*args)
        self.assertEqual(preview["expected"], str(3 * self.rate))
        self.assertEqual(preview["mobile"], "94770000000")
        self.assertRaises(
            frappe.ValidationError,
            sms.balance,
            *args,
            "0770000000,0770000001",
            preview["expected"],
        )
        self.assertRaises(frappe.ValidationError, sms.balance, *args, "0770000001", "1")
        for _ in range(2):
            self.assertEqual(
                sms.balance(*args, "+94 770 000 001", preview["expected"]), "Pending"
            )
        self.assertEqual(frappe.db.count(sms.TABLE), 1)
        self.assertEqual(sms.contact(self.customer), "94770000000")
        row = frappe.get_doc(sms.TABLE, {"kind": "Balance"})
        self.assertEqual(row.mobile, "94770000001")
        with (
            patch.object(frappe.db, "commit"),
            patch.object(
                sms.requests, "post", side_effect=sms.requests.Timeout
            ) as post,
        ):
            sms.dispatch()
            sms.dispatch()
            self.assertEqual(post.call_count, 1)
        self.assertEqual(row.reload().state, "Review")

    def test_stale_balance_and_rollback(self):
        self.send("sale", self.sale() | dict(cash=0))
        frappe.set_user("Administrator")
        args = (self.company, self.customer)
        preview = sms.balance(*args)
        frappe.db.savepoint("before_queue")
        sms.balance(*args, preview["mobile"], preview["expected"])
        frappe.db.rollback(save_point="before_queue")
        self.assertFalse(frappe.db.count(sms.TABLE))
        sms.balance(*args, preview["mobile"], preview["expected"])
        with (
            patch.object(frappe.db, "commit"),
            patch.object(sms.requests, "post") as post,
            patch.object(sms, "current_balance", return_value=0),
        ):
            sms.dispatch()
            post.assert_not_called()
        self.assertEqual(
            frappe.db.get_value(sms.TABLE, {"kind": "Balance"}, "state"), "Review"
        )

    def test_ambiguous_delivery_and_explicit_rejection(self):
        self.send("sale", self.sale() | dict(cash=0))
        frappe.set_user("Administrator")
        args = (self.company, self.customer)
        preview = sms.balance(*args)
        sms.balance(*args, preview["mobile"], preview["expected"])
        row = frappe.get_doc(sms.TABLE, {"kind": "Balance"})
        with (
            patch.object(frappe.db, "commit"),
            patch.object(sms.requests, "post") as post,
        ):
            post.return_value.status_code = 200
            post.return_value.json.return_value = {"status": "error"}
            sms.dispatch()
            sms.dispatch()
            self.assertEqual(post.call_count, 1)
            self.assertEqual(row.reload().state, "Review")
            frappe.db.set_value(sms.TABLE, row.name, "state", "Sending")
            with patch.object(
                sms,
                "now_datetime",
                return_value=frappe.utils.add_days(frappe.utils.now_datetime(), 1),
            ):
                sms.dispatch()
            self.assertEqual(row.reload().state, "Review")
            self.assertEqual(post.call_count, 1)

    def test_missing_mobile(self):
        frappe.db.set_value("Customer", self.customer, "mobile_no", "invalid")
        self.send("sale", self.sale())
        frappe.set_user("Administrator")
        self.assertEqual(
            frappe.db.get_value(sms.TABLE, {"kind": "Payment"}, "state"), "Review"
        )
        with patch.object(sms.requests, "post") as post:
            sms.dispatch()
            post.assert_not_called()

    def test_order(self):
        sale = self.sale(1)
        _, ref = self.send(
            "order",
            dict(
                customerId=self.customer,
                lines=sale["lines"],
                total=sale["total"],
                delivery=frappe.utils.today(),
                special=False,
                reason="",
            ),
        )
        frappe.set_user("Administrator")
        order = frappe.get_doc("Sales Order", ref)
        with patch.dict(frappe.conf, newsis_sms={}):
            sms.website_order(order, "0770000002", 33)
            self.assertEqual(frappe.db.count(sms.TABLE), 0)
        for _ in range(2):
            sms.website_order(order, "0770000002", 33)
        self.assertEqual(frappe.db.count(sms.TABLE), 1)
        row = frappe.get_doc(sms.TABLE, {"kind": "Order"})
        self.assertEqual(row.mobile, "94770000002")
        self.assertIn("#33 confirmed", sms.prepare(row))

    def test_single_link_for_two_invoices_and_advance_without_invoice(self):
        sales = [self.send("sale", self.sale(1) | dict(cash=0)) for _ in range(2)]
        _, payment = self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cash",
                amount=2 * self.rate,
                allocations=[
                    dict(invoiceId=event, amount=self.rate) for event, _ in sales
                ],
            ),
        )
        _, advance = self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cash",
                amount=self.rate,
                advance=self.rate,
                allocations=[],
            ),
        )
        frappe.set_user("Administrator")
        self.assertEqual(frappe.db.count(sms.TABLE), 2)
        receipt = frappe.get_doc(sms.TABLE, {"reference": payment})
        self.assertEqual(sms.invoices(receipt), sorted(name for _, name in sales))
        self.assertEqual(sms.prepare(receipt).count("https://"), 1)
        prepayment = frappe.get_doc(sms.TABLE, {"reference": advance})
        self.assertNotIn("https://", sms.prepare(prepayment))
        self.assertFalse(prepayment.invoice_pdf)
