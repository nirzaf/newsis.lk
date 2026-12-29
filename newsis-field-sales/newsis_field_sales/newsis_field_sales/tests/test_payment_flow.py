"""Real vouchers only on the rollback-protected, disposable sales-test.local fixture."""

import json
from unittest.mock import patch
from uuid import UUID, uuid5

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot, payments
from newsis_field_sales.access import insert
from newsis_field_sales.install import ACCOUNTS, MANAGER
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

    def test_create_suggested_cheque_bank_only_on_confirmed_publication(self):
        from newsis_field_sales import settings

        frappe.set_user("Administrator")
        insert("Bank", bank_name="People's Bank")
        accounts = frappe.db.count("Bank Account")
        frappe.set_user(pilot.MANAGER_USER)
        data = settings.business_settings()
        self.assertNotIn("People’s Bank", data["suggestedBanks"])
        self.assertFalse(data["canCreateBank"])
        version = data["version"]
        name = "Sampath Bank PLC"
        self.assertIn(name, data["suggestedBanks"])
        save = settings.save_business_settings
        changes = {"chequeBanks": [name]}
        self.assertRaises(frappe.PermissionError, save, version, changes, "Denied", [name])
        frappe.set_user("Administrator")
        self.assertRaises(frappe.ValidationError, save, version, changes, "No confirmation")
        for invalid in ("People’s Bank", "SAMPATH BANK PLC", "LankaPay"):
            self.assertRaises(
                frappe.ValidationError, save, version,
                {"chequeBanks": [invalid]}, "Invalid suggestion", [invalid],
            )
        self.assertFalse(frappe.db.exists("Bank", name))
        save(version, changes, "Confirmed by accounts", [name])
        self.assertEqual(frappe.db.count("Bank", {"bank_name": name}), 1)
        self.assertEqual(frappe.db.count("Bank Account"), accounts)
        self.assertRaises(frappe.ValidationError, save, version, changes, "Stale", [name])
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.bootstrap(self.device, pricingVersion="2")["policy"]["chequeBanks"], [name])

    def test_cheque_bank_master_publication_and_refresh(self):
        from newsis_field_sales import settings

        self.assertRaises(frappe.PermissionError, settings.business_settings)
        self.assertRaises(
            frappe.PermissionError, settings.save_business_settings, 0, {"chequeBanks": []}, "Denied"
        )
        test_route.approve_training_bank()
        frappe.set_user("Administrator")
        second = insert("Bank", bank_name="Second test bank").name
        frappe.set_user(pilot.MANAGER_USER)
        data = settings.business_settings()
        self.assertIn(second, data["bankMaster"])
        version = data["version"]
        for invalid in (["Unknown test institution"], [second, second]):
            self.assertRaises(
                frappe.ValidationError, settings.save_business_settings,
                version, {"chequeBanks": invalid}, "Invalid list",
            )
        for approved in (["Training Bank"], ["Training Bank", second], []):
            if approved != ["Training Bank"]:
                frappe.set_user(pilot.MANAGER_USER)
                version = settings.save_business_settings(
                    version, {"chequeBanks": approved}, "Update approved banks"
                )["version"]
            frappe.set_user(pilot.REP_USER)
            policy = v1.bootstrap(self.device, pricingVersion="2")["policy"]
            self.assertCountEqual(policy["chequeBanks"], approved)
            self.assertIn(second, policy["banks"])
            self.assertEqual("Cheque" in policy["checkoutMethods"], bool(approved))

    def test_split_sale_replay_and_clearance(self):
        frappe.set_user("Administrator")
        settings = frappe.get_single("Field Sales Settings")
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
        cheque = dict(
            method="Cheque",
            amount=self.rate,
            bankId=bank.name,
            branch="Test",
            chequeNo="TEST-1",
            chequeDate=str(payments.collection_day()),
            photo=test_route.evidence()["photo"],
            backPhoto=test_route.evidence()["photo"],
        )
        sale = self.sale(3) | dict(payments=[cheque, transfer])
        options = dict(
            checkoutMethods=["Bank", "Cheque", "Card"],
            chequeBanks=[bank.name],
            cardMode="Test terminal",
            creditSales=False,
            splitPayments=False,
        )
        with patch.dict(frappe.conf, field_sales_mobile=options):
            self.rejected(self.event("sale", sale))
            options["splitPayments"] = True
            self.rejected(self.event("sale", sale | dict(payments=[card, transfer])))
            self.rejected(
                self.event(
                    "sale",
                    sale | dict(payments=[cheque, transfer | dict(photo="invalid")]),
                )
            )
            self.assertEqual(frappe.db.count("Payment Entry"), 0)
            self.assertEqual(frappe.db.count("Cheque Register"), 0)
            partial = sale | dict(payments=[cheque, transfer | dict(amount=self.rate - 1)])
            self.rejected(self.event("sale", partial))
            with patch.object(payments, "credit_blocked", return_value=True):
                self.rejected(self.event("sale", sale))
            self.assertEqual(frappe.db.count("Sales Invoice"), 0)
            parent, invoice = self.send("sale", sale)  # sends the same event twice
            held = [str(uuid5(UUID(parent), method)) for method in ("Cheque", "Bank")]
            for event_id in (parent, *held):
                self.assertEqual(
                    frappe.db.get_value("Mobile Sync Transaction", event_id, "source_route"),
                    self.data["route"],
                )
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
            self.assertEqual(len(v1.collection_proof(held[0])), 2)
            self.assertEqual(len(v1.collection_proof(held[1])), 1)
            v1.verify_collection(held[0], "Pending deposit")
            v1.verify_collection(held[0], "Deposited")
            for key, expected in zip(held, ["Cheque", "Wire Transfer"]):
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
                report["receipts"][parent], dict(Cheque="Cleared", Bank="Cleared")
            )
            self.assertEqual(
                sum(day["collections"] for day in report["days"]), 3 * self.rate
            )
            self.assertEqual(
                frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"), 0
            )

    def test_cash_advance_reconciles_once_to_future_invoice(self):
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        amount = self.rate * 2
        receipt, voucher = self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cash",
                amount=amount,
                allocations=[],
                advance=amount,
            ),
        )
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertEqual(
            frappe.db.get_value("Payment Entry", voucher, "unallocated_amount"),
            amount / 100,
        )
        _, invoice = self.send("sale", self.sale(3))
        shop = next(
            c
            for c in v1.bootstrap(self.device, "2")["customers"]
            if c["id"] == self.customer
        )
        self.assertEqual(shop["advanceBalance"], amount)
        key = test_route.key()
        args = (receipt, invoice, self.rate, amount, key)
        self.assertRaises(frappe.PermissionError, v1.allocate_advance, *args)
        self.assertRaises(frappe.PermissionError, v1.collection_desk)
        self.assertRaises(frappe.PermissionError, v1.collection_proof, receipt)
        frappe.set_user(pilot.MANAGER_USER)
        self.assertEqual(v1.collection_desk(receipt)["credit"], amount)
        result = v1.allocate_advance(*args)
        self.assertEqual(result, dict(reference=voucher, balance=self.rate))
        self.assertEqual(v1.allocate_advance(*args), result)
        self.assertRaises(
            frappe.ValidationError, v1.allocate_advance, *args[:-1], test_route.key()
        )
        self.assertEqual(frappe.db.count("Payment Entry"), 2)
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"),
            self.rate / 100,
        )
        detail = v1.collection_desk(receipt)
        self.assertEqual(detail["credit"], self.rate)
        self.assertEqual(detail["history"][0].invoice, invoice)
        self.assertEqual(len(detail["history"]), 1)

    def test_cheque_after_settlement_bounce_and_independent_release(self):
        test_route.approve_training_bank()
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        sale, invoice = self.send("sale", self.sale(2))
        cheque, _ = self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cheque",
                bank="Training Bank",
                branch="Test",
                chequeDate=str(payments.collection_day()),
                chequeNo="TEST-2",
                amount=self.rate,
                allocations=[dict(invoiceId=sale, amount=self.rate)],
                photo=test_route.evidence()["photo"],
                backPhoto=test_route.evidence()["photo"],
            ),
        )

        def customer():
            return next(
                c
                for c in v1.bootstrap(self.device, "2")["customers"]
                if c["id"] == self.customer
            )

        shop = customer()
        self.assertEqual(shop["outstanding"], self.rate)
        self.assertEqual(shop["pendingCheque"], self.rate)
        frappe.set_user(pilot.MANAGER_USER)
        payments.deposit_reminders()
        payments.deposit_reminders()
        self.assertEqual([r["id"] for r in v1.collection_desk()["reminders"]], [cheque])
        for status in ["Pending deposit", "Deposited", "Cleared"]:
            result = v1.verify_collection(cheque, status)
            self.assertEqual(v1.verify_collection(cheque, status), result)
        self.assertEqual(v1.collection_desk()["reminders"], [])
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"), 0
        )
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(customer().get("pendingCheque", 0), 0)
        frappe.set_user(pilot.MANAGER_USER)
        bounced = v1.verify_collection(cheque, "Bounced")
        self.assertEqual(v1.verify_collection(cheque, "Bounced"), bounced)
        self.assertEqual(
            frappe.db.get_value("Payment Entry", result["reference"], "docstatus"), 2
        )
        self.assertEqual(
            frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount"),
            self.rate / 100,
        )
        self.assertTrue(payments.credit_blocked(self.customer))
        request = v1.verify_collection(
            cheque, "Request review", reason="Supporting evidence submitted"
        )["reference"]
        self.assertEqual(
            request,
            frappe.db.get_value(
                "Field Approval", dict(subject=cheque, kind="bounced_cheque"), "name"
            ),
        )
        self.assertRaises(
            frappe.PermissionError, v1.decide_request, request, "Approved"
        )
        frappe.set_user(pilot.REP_USER)
        self.assertTrue(customer()["bouncedCheque"])
        self.assertEqual(customer().get("pendingCheque", 0), 0)
        self.rejected(self.event("sale", self.sale(2)))
        self.send("sale", self.sale(1))
        frappe.set_user("Administrator")
        v1.decide_request(request, "Approved")
        self.assertFalse(payments.credit_blocked(self.customer))

    def test_legacy_advance_requires_real_unique_transfer_reference(self):
        frappe.set_user("Administrator")
        bank = insert("Bank", bank_name="Training transfer bank")
        frappe.set_user(pilot.REP_USER)
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        payload = dict(
            customerId=self.customer,
            method="Bank",
            bank=bank.name,
            amount=self.rate,
            allocations=[],
            photo=test_route.evidence()["photo"],
        )
        first, _ = self.send("payment", payload)
        duplicate, _ = self.send("payment", payload)
        self.assertNotEqual(first, duplicate)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)
        self.assertRaises(
            frappe.PermissionError,
            v1.verify_collection,
            first,
            "Cleared",
            reference="BANK-123",
        )
        frappe.set_user(pilot.MANAGER_USER)
        for missing in ("", "  ", first):
            self.assertRaises(
                frappe.ValidationError,
                v1.verify_collection,
                first,
                "Cleared",
                reference=missing,
            )
        self.assertEqual(v1.collection_desk(first)["status"], "Received")
        self.assertTrue(v1.collection_proof(first))
        result = v1.verify_collection(first, "Cleared", reference=" BANK-123 ")
        self.assertEqual(
            v1.verify_collection(first, "Cleared", reference="BANK-123"), result
        )
        self.assertEqual(v1.verify_collection(first, "Cleared"), result)
        self.assertRaises(
            frappe.ValidationError,
            v1.verify_collection,
            first,
            "Cleared",
            reference="BANK-124",
        )
        self.assertRaises(
            frappe.ValidationError,
            v1.verify_collection,
            duplicate,
            "Cleared",
            reference="BANK-123",
        )
        self.assertEqual(v1.collection_desk(duplicate)["status"], "Received")
        self.assertFalse(v1.collection_desk(duplicate)["voucher"])
        self.assertTrue(v1.collection_proof(duplicate))
        self.assertEqual(v1.collection_desk(first)["reference"], "BANK-123")
        voucher = frappe.get_doc("Payment Entry", result["reference"])
        self.assertEqual(voucher.reference_no, "BANK-123")
        self.assertEqual(voucher.unallocated_amount, self.rate / 100)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        frappe.set_user(pilot.REP_USER)
        modern = dict(payload, bankId=bank.name, referenceNo="BANK-123")
        modern.pop("bank")
        self.rejected(self.event("payment", modern))

    def test_rejected_hold_reconsidered_once_by_separate_finance_officer(self):
        test_route.approve_training_bank()
        frappe.set_user("Administrator")
        manager, accounts = [
            insert(
                "User",
                email=f"hold-{label}@example.com",
                first_name=label,
                enabled=1,
                send_welcome_email=0,
                roles=[dict(role=role)],
            ).name
            for label, role in (("Supervisor", MANAGER), ("Accounts", ACCOUNTS))
        ]
        frappe.set_user(pilot.REP_USER)
        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))

        def bounce(number):
            frappe.set_user(pilot.REP_USER)
            photo = test_route.evidence()["photo"]
            key, _ = self.send(
                "payment",
                dict(
                    customerId=self.customer,
                    method="Cheque",
                    bank="Training Bank",
                    branch="Test",
                    chequeNo=number,
                    chequeDate=str(payments.collection_day()),
                    photo=photo,
                    backPhoto=photo,
                    amount=self.rate,
                    allocations=[],
                ),
            )
            frappe.set_user(accounts)
            for status in ("Pending deposit", "Deposited", "Bounced"):
                v1.verify_collection(key, status)
            self.assertTrue(payments.credit_blocked(self.customer))
            return key

        receipt = bounce("TEST-31")
        frappe.set_user(pilot.REP_USER)
        self.assertRaises(frappe.PermissionError, v1.collection_desk, holds=1)
        self.assertRaises(
            frappe.PermissionError,
            v1.verify_collection,
            receipt,
            "Request review",
            reason="No authority",
        )
        frappe.set_user(manager)
        self.assertRaises(frappe.PermissionError, v1.collection_desk, receipt)
        self.assertRaises(frappe.PermissionError, v1.collection_proof, receipt)
        self.assertRaises(
            frappe.PermissionError, v1.verify_collection, receipt, "Cleared"
        )
        self.assertRaises(
            frappe.ValidationError,
            v1.verify_collection,
            receipt,
            "Request review",
            reason=" ",
        )
        self.assertEqual(v1.collection_desk(holds=1)["holds"][0]["id"], receipt)
        request = v1.verify_collection(
            receipt, "Request review", reason="Review settlement"
        )["reference"]
        self.assertRaises(
            frappe.PermissionError, v1.decide_request, request, "Approved"
        )
        self.assertRaises(
            frappe.ValidationError,
            v1.verify_collection,
            receipt,
            "Request review",
            prior=request,
            reason="Too early",
        )
        frappe.set_user(accounts)
        rejected = v1.decide_request(request, "Rejected", "Missing evidence")
        self.assertEqual(
            v1.decide_request(request, "Rejected", "Missing evidence"), rejected
        )
        self.assertTrue(payments.credit_blocked(self.customer))
        frappe.set_user(manager)
        hold = v1.collection_desk(holds=1)["holds"][0]
        self.assertEqual(
            (hold["status"], hold["prior"], hold["reason"]),
            ("Rejected", request, "Missing evidence"),
        )

        def retry():
            return v1.verify_collection(
                receipt,
                "Request review",
                prior=request,
                reason="Settlement evidence provided",
            )["reference"]

        replacement = retry()
        self.assertNotEqual(replacement, request)
        self.assertEqual(retry(), replacement)
        self.assertEqual(
            frappe.db.count(
                "Field Approval", dict(kind="bounced_cheque", subject=receipt)
            ),
            2,
        )
        self.assertEqual(
            json.loads(frappe.db.get_value("Field Approval", replacement, "data"))[
                "prior"
            ],
            request,
        )
        self.assertEqual(
            frappe.db.get_value("Field Approval", request, "state"), "Rejected"
        )
        self.assertTrue(payments.credit_blocked(self.customer))
        frappe.set_user(accounts)
        result = v1.decide_request(replacement, "Approved")
        self.assertEqual(v1.decide_request(replacement, "Approved"), result)
        self.assertFalse(payments.credit_blocked(self.customer))
        self.assertEqual(v1.collection_desk(holds=1)["holds"], [])
        frappe.set_user(manager)
        self.assertRaises(frappe.ValidationError, retry)
        second = bounce("TEST-32")
        self.assertEqual(v1.decide_request(replacement, "Approved"), result)
        self.assertTrue(payments.credit_blocked(self.customer))
        self.assertRaises(
            frappe.ValidationError,
            v1.verify_collection,
            second,
            "Request review",
            prior=request,
            reason="Unrelated rejection",
        )

    def test_bank_hold_cannot_consume_other_debt_after_external_settlement(self):
        from newsis_field_sales import finance

        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        _, bill = self.send("sale", dict(self.sale(1), cash=0))
        self.send("sale", dict(self.sale(1), cash=0))
        self.send("payment", dict(
            customerId=self.customer, method="Bank", amount=self.rate, bank="Training",
            allocations=[dict(invoiceId=bill, amount=self.rate)], photo=test_route.evidence()["photo"],
        ))
        frappe.set_user("Administrator")
        settings = frappe.get_single("Field Sales Settings")
        for paid in (self.rate - 1, 1):
            finance.receive(settings, self.customer, paid, {bill: paid}, "Cash")
            frappe.set_user(pilot.REP_USER)
            data = v1.bootstrap(self.device, "2")
            shop = next(c for c in data["customers"] if c["id"] == self.customer)
            invoice = next(i for i in data["invoices"] if i["id"] == bill)
            self.assertEqual(shop.get("pendingBank", 0), invoice["outstanding"])
            self.assertEqual(invoice.get("pendingBank", 0), invoice["outstanding"])
            self.assertEqual(shop["outstanding"] - shop.get("pendingBank", 0), self.rate)
            frappe.set_user("Administrator")
        self.assertEqual(frappe.db.count("Cheque Register", {"state": "Received"}), 1)

    def test_clearance_retry_rechecks_external_cancellation(self):
        from newsis_field_sales.access import insert

        self.send("checkin", dict(stock=self.stock, **test_route.evidence()))
        frappe.set_user("Administrator")
        bank = insert("Bank", bank_name="Synthetic bank")
        frappe.set_user(pilot.REP_USER)
        key, _ = self.send("payment", dict(customerId=self.customer, amount=self.rate,
            method="Bank", bankId=bank.name, referenceNo="SYNTH-1",
            allocations=[], photo=test_route.evidence()["photo"]))
        frappe.set_user(pilot.MANAGER_USER)
        cleared = v1.verify_collection(key, "Cleared")
        self.assertEqual(v1.verify_collection(key, "Cleared"), cleared)
        frappe.set_user("Administrator")
        frappe.get_doc("Payment Entry", cleared["reference"]).cancel()
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(frappe.ValidationError, v1.verify_collection, key, "Cleared")
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertFalse(frappe.db.count("Payment Entry", {"docstatus": 1}))
