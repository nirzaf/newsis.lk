"""Real vouchers and reports on the isolated site. No provider traffic or commits."""

from io import BytesIO
from unittest.mock import patch

from pypdf import PdfReader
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
        _, invoice = self.send("sale", self.sale())
        frappe.set_user("Administrator")
        self.assertEqual(frappe.db.count(sms.TABLE), 2)
        row = frappe.get_doc(sms.TABLE, {"kind": "Payment", "reference": ["!=", invoice]})
        sms.payment_received(frappe.get_doc("Payment Entry", row.reference))
        self.assertEqual(frappe.db.count(sms.TABLE), 2)
        with (
            patch.object(frappe.db, "commit"),
            patch.object(sms.requests, "post") as post,
        ):
            post.return_value.status_code = 200
            post.return_value.json.return_value = {"status": "success"}
            sms.dispatch()
            sms.dispatch()
            self.assertEqual(post.call_count, 2)
            bodies = [call.kwargs["json"] for call in post.call_args_list]
            body, = [b for b in bodies if "Payment received" in b["message"]]
            notice, = [b for b in bodies if invoice in b["message"]]
            self.assertNotEqual(notice["message"].split("#")[-1], body["message"].split("#")[-1])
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

    def test_credit_and_cash_invoice_links(self):
        _, credit = self.send("sale", self.sale() | dict(cash=0))
        _, cash = self.send("sale", self.sale(1))
        frappe.set_user("Administrator")
        for reference in (credit, cash):
            doc = frappe.get_doc("Sales Invoice", reference)
            sms.invoice_submitted(doc)
            row = frappe.get_doc(sms.TABLE, {"reference": reference})
            self.assertTrue(sms.invoice_notice(row))
            with patch.object(frappe.db, "commit"), patch.object(sms.requests, "post") as post:
                post.return_value.status_code = 200
                post.return_value.json.return_value = {"status": "success"}
                sms.send_one(row.name)
                sms.send_one(row.name)
                post.assert_called_once()
                message = post.call_args.kwargs["json"]["message"]
                self.assertIn(reference, message)
                self.assertNotIn("due", message.lower())
                self.assertIn("https://portal.newsis.lk/newsis-receipt#", message)
                token = message.split("#")[-1]
            self.assertEqual(row.reload().invoice_names, sms.json.dumps([reference]))
            frappe.set_user("Guest")
            sms.invoice_pdf(token)
            self.assertTrue(frappe.local.response.filecontent.startswith(b"%PDF"))
            frappe.set_user("Administrator")
            frappe.db.set_value("Customer", self.customer, "mobile_no", "0770000001")
            self.assertRaises(frappe.PermissionError, sms.invoice_pdf, token)
            frappe.db.set_value("Customer", self.customer, "mobile_no", "0770000000")
            if reference == credit:
                doc.cancel()
                self.assertRaises(frappe.PermissionError, sms.invoice_pdf, token)
        self.assertEqual(frappe.db.count(sms.TABLE), 3)

    def test_invoice_layout_keeps_amounts_and_paginated_items(self):
        from newsis_field_sales import desk_invoice, invoice_layout

        _, name = self.send("sale", self.sale(1))
        frappe.set_user("Administrator")
        doc = frappe.get_doc("Sales Invoice", name)
        for size in desk_invoice.PAPERS:
            rendered = frappe.render_template(desk_invoice.template(size), {"doc": doc})
            self.assertIn("Payment Summary", rendered)
            self.assertIn(name, rendered)
            self.assertIn("data:image/png;base64,", rendered)
            self.assertNotIn("NEWSIS_WORDMARK", rendered)
            self.assertEqual('colspan="6"' in rendered, size == "Narrow")
        pdf = PdfReader(BytesIO(invoice_layout.invoice_pdf(doc)))
        self.assertEqual(len(pdf.pages), 1)
        page = pdf.pages[0]
        self.assertAlmostEqual(float(page.mediabox.width), 595, delta=1)
        self.assertAlmostEqual(float(page.mediabox.height), 842, delta=1)
        text = page.extract_text()
        for expected in (name, "Invoice total (LKR)", "Paid or credited",
                         "Customer Signature and Seal", "Sales Person Signature",
                         "Payment Summary", "Total Gross Value", "Sales Territory",
                         "Outstanding (LKR)", invoice_layout.money(doc.grand_total)):
            self.assertIn(expected, text)

        # Exercise pagination using an in-memory copy, never post extra lines.
        from copy import deepcopy
        doc.items = [deepcopy(doc.items[0]) for _ in range(42)]
        for i, item in enumerate(doc.items):
            item.item_name = f"Sample item with a long product name and size number {i}"
            item.item_code = f"TEST-{i:03d}"
        pages = PdfReader(BytesIO(invoice_layout.invoice_pdf(doc))).pages
        self.assertGreater(len(pages), 1)
        text = " ".join(page.extract_text() for page in pages)
        for item in doc.items:
            self.assertEqual(text.count(item.item_code), 1)
        self.assertEqual(text.count("Outstanding (LKR)"), 1)

    def test_invoice_exclusions(self):
        for change in (dict(docstatus=0), dict(is_return=1), dict(customer=sms.WEB_PARTY),
                       dict(is_opening="Yes"), dict(currency="USD")):
            doc = frappe._dict(company=self.company, docstatus=1, customer=self.customer,
                               currency="LKR", grand_total=100)
            doc.update(change)
            sms.invoice_submitted(doc)
        self.assertFalse(frappe.db.count(sms.TABLE))

    def test_balance(self):
        # Seed an outstanding balance before SMS activation.
        with patch.dict(frappe.conf.newsis_sms, enabled=False):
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
        # Seed an outstanding balance before SMS activation.
        with patch.dict(frappe.conf.newsis_sms, enabled=False):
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
        # Seed an outstanding balance before SMS activation.
        with patch.dict(frappe.conf.newsis_sms, enabled=False):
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
        self.assertEqual(frappe.db.count(sms.TABLE), 4)
        receipt = frappe.get_doc(sms.TABLE, {"reference": payment})
        self.assertEqual(sms.invoices(receipt), sorted(name for _, name in sales))
        self.assertEqual(sms.prepare(receipt).count("https://"), 1)
        prepayment = frappe.get_doc(sms.TABLE, {"reference": advance})
        self.assertNotIn("https://", sms.prepare(prepayment))
        self.assertFalse(prepayment.invoice_pdf)

    def setup_confirmation(self):
        from newsis_field_sales import order_sms, pilot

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
        address = frappe.get_doc(
            doctype="Address",
            address_title="Test shipping",
            address_type="Shipping",
            address_line1="Sample",
            city="Kandy",
            country="Sri Lanka",
            phone="0770000002",
            links=[dict(link_doctype="Customer", link_name=self.customer)],
        ).insert()
        frappe.db.set_value(
            "Sales Order",
            ref,
            dict(po_no="order_test", shipping_address_name=address.name),
        )
        order = frappe.get_doc("Sales Order", ref)
        frappe.conf.newsis_sms.update(
            commerce_user=pilot.MANAGER_USER, resend_users=["user_staff"]
        )
        args = dict(
            order_id="order_test",
            actor="user_staff",
            display_id="33",
            status="pending",
            total=f"{order.grand_total:.2f}" + "0" * 15,
            phone="+94770000002",
        )
        self.assertRaises(frappe.PermissionError, order_sms.confirmation, **args)
        frappe.set_user(pilot.MANAGER_USER)
        link = patch.object(
            order_sms,
            "_order_link",
            return_value=frappe._dict(target=ref, state="pending"),
        )
        link.start()
        self.addCleanup(link.stop)
        return order, args

    def test_confirmation_request(self):
        from newsis_field_sales import order_sms as api

        order, args = self.setup_confirmation()
        status = api.confirmation(**args)
        self.assertEqual(status["state"], "Not sent")
        self.assertEqual(status["suffix"], "0002")
        self.assertNotIn("94770", str(status))
        rev = status["revision"]
        self.assertTrue(rev)
        self.assertRaises(
            frappe.ValidationError, api.confirmation, **(args | dict(total="575.001"))
        )
        with patch.object(api, "_order_link", side_effect=frappe.QueryDeadlockError):
            self.assertRaises(api.FieldConflict, api.confirmation, revision=rev, **args)
        for key, value in [
            ("status", "canceled"),
            ("phone", "0770000003"),
            ("total", "9999999"),
        ]:
            changed = args | {key: value}
            self.assertFalse(api.confirmation(**changed)["revision"])
            self.assertRaises(
                api.FieldConflict, api.confirmation, revision=rev, **changed
            )
        denied = args | dict(actor="user_readonly")
        self.assertFalse(api.confirmation(**denied)["revision"])
        self.assertRaises(
            frappe.PermissionError, api.confirmation, revision=rev, **denied
        )
        self.assertEqual(api.confirmation(**args, revision=rev)["state"], "Pending")
        self.assertRaises(api.FieldConflict, api.confirmation, revision=rev, **args)
        sms.website_order(order, args["phone"], 33)
        self.assertEqual(frappe.db.count(sms.TABLE), 1)
        with (
            patch.object(frappe.db, "commit"),
            patch.object(sms.requests, "post") as post,
            patch.object(sms.requests, "get") as lookup,
        ):
            frappe.set_user("Administrator")
            post.return_value.status_code = 200
            post.return_value.json.return_value = {
                "status": True,
                "data": {"sms_id": "first"},
            }
            lookup.return_value.status_code = 200
            lookup.return_value.json.return_value = {
                "status": "success",
                "data": {"uid": "first", "status": "Undelivered"},
            }
            sms.dispatch()
            sms.dispatch()
            post.assert_called_once()
            lookup.assert_called_once()
            self.assertIn("#33 confirmed", post.call_args.kwargs["json"]["message"])
            frappe.set_user(frappe.conf.newsis_sms["commerce_user"])
            failed = api.confirmation(**args)
            self.assertEqual(failed["state"], "Failed")
            self.assertNotEqual(rev, failed["revision"])
            self.assertRaises(api.FieldConflict, api.confirmation, revision=rev, **args)
            api.confirmation(**args, revision=failed["revision"])
            self.assertRaises(
                api.FieldConflict, api.confirmation, revision=failed["revision"], **args
            )
            frappe.set_user("Administrator")
            post.return_value.json.return_value = {
                "status": "success",
                "data": {"uid": "second", "status": "Sent"},
            }
            lookup.return_value.json.return_value = {
                "status": True,
                "data": {"sms_id": "second", "status": "Delivered"},
            }
            sms.dispatch()
            sms.dispatch()
            self.assertEqual(post.call_count, 2)
            self.assertEqual(lookup.call_count, 2)
        row = frappe.get_doc(sms.TABLE, dict(kind="Order"))
        self.assertIn("user_staff", row.admin_history)
        self.assertIn("first", row.admin_history)
        frappe.set_user(frappe.conf.newsis_sms["commerce_user"])
        delivered = api.confirmation(**args)
        self.assertEqual(delivered["attempts"], 2)
        self.assertEqual(delivered["state"], "Delivered")
        self.assertFalse(delivered["revision"])
        self.assertRaises(
            api.FieldConflict, api.confirmation, revision=failed["revision"], **args
        )

    def test_confirmation_uncertain_send(self):
        from newsis_field_sales import order_sms as api

        order, args = self.setup_confirmation()
        sms.website_order(order, args["phone"], 33)
        with (
            patch.object(frappe.db, "commit"),
            patch.object(sms.requests, "post") as post,
        ):
            frappe.set_user("Administrator")
            post.return_value.status_code = 422
            post.return_value.json.return_value = {"status": "error"}
            sms.dispatch()
            frappe.set_user(frappe.conf.newsis_sms["commerce_user"])
            failed = api.confirmation(**args)
            self.assertEqual(failed["state"], "Failed")
            api.confirmation(**args, revision=failed["revision"])
            frappe.set_user("Administrator")
            post.side_effect = sms.requests.Timeout()
            sms.dispatch()
            sms.dispatch()
            self.assertEqual(post.call_count, 2)
            frappe.set_user(frappe.conf.newsis_sms["commerce_user"])
            review = api.confirmation(**args)
            self.assertEqual(review["state"], "Review")
            self.assertFalse(review["revision"])
            self.assertRaises(
                api.FieldConflict, api.confirmation, revision=failed["revision"], **args
            )
        for data in [
            {"uid": "other", "status": "Failed"},
            {"uid": "test", "status": "Delivered", "to": "0770000001"},
            {"uid": "test", "status": "Delivered", "from": "Another"},
            {"uid": "test", "status": "Failed", "sender_id": "Another"},
            {"uid": "test", "status": "Failed", "recipient": "0770000001"},
            {"uid": "test", "status": "Queued"},
        ]:
            self.assertEqual(sms.delivery_result(data, "test", "94770000002"), {})
        self.assertEqual(
            sms.delivery_result(
                {
                    "uid": "test",
                    "from": "NEWSIS",
                    "to": "+94770000002",
                    "status": "Delivered",
                },
                "test",
                "94770000002",
            ),
            {"state": "Delivered"},
        )
