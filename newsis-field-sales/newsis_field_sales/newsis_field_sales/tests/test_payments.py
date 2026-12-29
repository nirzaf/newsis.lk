"""Synthetic payment boundaries. Never connect to a site or post a real voucher."""

import json
from types import SimpleNamespace as Row
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import UUID, uuid5

import frappe

from newsis_field_sales import finance, payments, policy


class TestPayments(TestCase):
    def setUp(self):
        # Standalone validation tests have no Redis translation cache or Frappe site.
        self.enterContext(
            patch("newsis_field_sales.access._", side_effect=lambda text: text)
        )
        self.options = dict(
            splitPayments=True,
            chequeBanks=["Example Bank"],
            checkoutMethods=["Bank", "Cheque", "Card"],
            cardMode="Terminal",
        )
        self.ctx = Row(
            user="rep",
            device="device",
            warehouse="van",
            settings=Row(
                company="Example", cash_account="Till", bank_account="Deposit"
            ),
        )
        self.record = Row(
            name="83ccf49a-4649-40a9-90aa-41632affd5e3",
            digest="fixture",
            session_id="shift",
            source_route="North",
            occurred="2026-12-24T04:00:00+00:00",
        )
        self.db = Mock()
        self.db.exists.return_value = True
        self.db.get_value.side_effect = lambda dt, *args, **kwargs: {
            "Bank": "Example Bank",
            "Mode of Payment": "Terminal",
        }.get(dt)
        self.erp = Mock(
            db=self.db, conf={"field_sales_mobile": self.options}, as_json=json.dumps
        )
        self.erp.get_all.return_value = ["Card clearing"]
        for module in (finance, policy, payments):
            self.enterContext(patch.object(module, "frappe", self.erp))
            self.enterContext(patch.object(module, "config", return_value=self.options))
        self.enterContext(patch.object(payments, "reservations", return_value={}))
        self.bank = dict(
            method="Bank",
            amount=500,
            referenceNo="T-1",
            bankId="Example Bank",
            photo="proof",
        )
        self.card = dict(method="Card", amount=500, referenceNo="T-1")
        self.cheque = dict(
            method="Cheque",
            amount=400,
            bankId="Example Bank",
            branch="City",
            chequeNo="A31",
            chequeDate="2026-12-23",
            photo="front",
            backPhoto="back",
        )

    def test_cancelled_invoice_does_not_hold_another_invoices_balance(self):
        self.ctx.route = "North"
        self.erp.session.user = self.ctx.user
        result = dict(user=self.ctx.user, route=self.ctx.route,
                      customers=[dict(id="shop")], invoices=[dict(id="live", customerId="shop")])
        self.erp.get_all.return_value = [
            Row(customer="shop", method="Cheque", amount=10,
                allocations=json.dumps({"cancelled": 600, "live": 400}))
        ]
        with patch.object(payments, "_blocked", return_value=[]), patch.object(
            payments, "_advances", return_value=[]
        ):
            payments.enrich(self.ctx, result)
        self.assertEqual(result["customers"][0], dict(id="shop", pendingCheque=400))
        self.assertEqual(result["invoices"][0]["pendingCheque"], 400)

    def prepare(self, *lines, cash=0):
        return payments.prepare(
            self.ctx.settings,
            dict(cash=cash, total=1000, payments=list(lines)),
            checkout=True,
            occurred=self.record.occurred,
        )

    def test_cheque_approval_is_separate_from_transfer_and_checks_legacy(self):
        self.options["chequeBanks"] = []
        self.assertRaises(frappe.ValidationError, self.prepare, self.cheque)
        legacy = self.cheque.copy()
        legacy["bank"] = legacy.pop("bankId")
        self.assertRaises(frappe.ValidationError, payments.prepare, self.ctx.settings, legacy)
        self.assertEqual(self.prepare(self.bank)[0][2]["bank"], "Example Bank")
        self.options["chequeBanks"] = ["Example Bank", "Removed Bank"]
        self.assertEqual(
            policy.approved_cheque_banks(self.options, ["Other", "Example Bank"]),
            ["Example Bank"],
        )
        self.assertEqual(self.prepare(self.cheque)[0][2]["cheque_no"], "A31")

    def test_closed_until_explicit_approval(self):
        self.assertRaises(frappe.ValidationError, self.prepare, self.card)
        self.assertRaises(
            frappe.ValidationError, payments.prepare, self.ctx.settings, self.card
        )
        self.assertEqual(
            self.prepare(self.bank)[0][2], {"bank": "Example Bank", "cheque_no": "T-1"}
        )
        self.options["splitPayments"] = 1
        self.assertRaises(frappe.ValidationError, self.prepare, self.bank, cash=1)
        self.options["checkoutMethods"] = []
        self.assertRaises(frappe.ValidationError, self.prepare, self.bank)
        self.assertRaises(frappe.ValidationError, self.prepare, self.card)
        for mode in (None, ["!=", ""], "Cash", " "):
            self.options["cardMode"] = mode
            self.assertRaises(
                frappe.ValidationError, payments.prepare, self.ctx.settings, self.card
            )
        self.options["cardMode"] = "Terminal"
        for accounts in ([], ["A", "B"], [None]):
            self.erp.get_all.return_value = accounts
            self.assertRaises(
                frappe.ValidationError, payments.prepare, self.ctx.settings, self.card
            )

    def test_colombo_date_boundary_and_policy(self):
        # Colombo is already 1 Jan. Replaying after midnight must use the original event.
        stamp = "2025-12-31T18:30:00Z"
        self.assertEqual(
            payments.check_cheque_day("2026-05-01", stamp).isoformat(), "2026-05-01"
        )
        self.assertRaises(
            frappe.ValidationError, payments.check_cheque_day, "2026-05-02", stamp
        )
        self.options["chequeDays"] = 0
        self.assertRaises(
            frappe.ValidationError, payments.check_cheque_day, "2026-01-02", stamp
        )
        self.assertRaises(
            frappe.ValidationError,
            payments.check_cheque_day,
            "2026-01-01",
            "2026-01-01",
        )
        self.options["chequeDays"] = 121
        self.assertRaises(frappe.ValidationError, self.prepare, self.cheque)

    def test_rejects_tampering_and_duplicate_references(self):
        for line in (
            self.bank | dict(amount=True),
            self.bank | dict(amount=1001),
            self.bank | dict(photo=""),
            self.bank | dict(referenceNo=""),
            self.bank | dict(paid_to="Till"),
            self.card | dict(amount=True),
            self.card | dict(amount=1001),
            self.card | dict(photo="no"),
            self.card | dict(referenceNo="9" * 16),
            self.card | dict(paid_to="Till"),
            self.cheque | dict(bankId="Other"),
            self.cheque | dict(chequeDate="2026-02-30"),
            self.cheque | dict(branch=[]),
        ):
            self.assertRaises(frappe.ValidationError, self.prepare, line)
        self.assertRaises(frappe.ValidationError, self.prepare, self.bank, self.bank)
        self.assertRaises(
            frappe.ValidationError, self.prepare, self.bank, self.cheque, cash=101
        )
        self.db.get_value.side_effect = (
            lambda dt, *a, **kw: "Example Bank"
            if dt == "Bank"
            else ("existing" if dt == "Cheque Register" else None)
        )
        self.assertRaises(frappe.ValidationError, self.prepare, self.bank)

    def test_company_account_and_clearance_recheck(self):
        self.erp.get_doc.side_effect = lambda dt, *a, **kw: (
            Row(name="Example", default_receivable_account="Debtors")
            if dt == "Company"
            else Row(
                company="Example",
                docstatus=1,
                customer="Shop",
                currency="LKR",
                is_return=0,
                outstanding_amount=5,
                debit_to="Debtors",
            )
        )

        def entry(dt, **fields):
            self.assertEqual(dt, "Payment Entry")
            fields["references"] = [Row(**r) for r in fields["references"]]
            return Row(**fields, docstatus=1, unallocated_amount=0)

        with (
            patch.object(finance, "submit", side_effect=entry) as submit,
            patch.object(finance, "today", return_value="2026-12-24"),
        ):
            args = (
                self.ctx.settings,
                "Shop",
                500,
                {"INV": 500},
                "Bank",
                "T-1",
                "2026-12-24",
            )
            pe = finance.receive(*args)
            self.assertEqual(
                (pe.paid_to, pe.mode_of_payment, pe.reference_no),
                ("Deposit", "Wire Transfer", "T-1"),
            )
            self.assertRaises(
                frappe.ValidationError,
                finance.receive,
                *args[:3],
                {"INV": 501},
                *args[4:],
            )
            self.assertRaises(
                frappe.ValidationError, finance.receive, *args[:4], "Card", *args[5:]
            )
            self.db.exists.return_value = False
            self.assertRaises(frappe.ValidationError, finance.receive, *args)
            submit.assert_called_once()

    def test_split_records_and_private_evidence_routing(self):
        inserted = []

        def insert(dt, **data):
            inserted.append((dt, data))
            return Row(name=data.get("collection_id"), payment_entry=None)

        customer = "Shop"
        payload = dict(
            customerId=customer,
            amount=900,
            method="Split",
            payments=[self.bank, self.cheque],
            allocations=[
                dict(invoiceId="A", amount=200),
                dict(invoiceId="B", amount=700),
            ],
        )
        with (
            patch.object(finance, "customer_id", return_value=customer),
            patch.object(
                finance,
                "invoice",
                side_effect=lambda ctx, name, customer: Row(
                    name=name, outstanding_amount=8
                ),
            ),
            patch.object(payments, "insert", side_effect=insert),
            patch.object(payments, "photo") as photo,
            patch.object(finance, "submit") as submit,
        ):
            self.assertEqual(
                finance.payment(self.ctx, payload, self.record), self.record.name
            )
            submit.assert_not_called()
            self.assertEqual(
                [c.args[2] for c in photo.call_args_list], ["proof", "proof", "reverse"]
            )
        (kind, first), (_, second), (child_kind, tx) = inserted
        self.assertEqual(
            (kind, child_kind), ("Cheque Register", "Mobile Sync Transaction")
        )
        self.assertEqual(first["state"], "Received")
        self.assertEqual(json.loads(first["allocations"]), {"A": 200, "B": 300})
        self.assertEqual(json.loads(second["allocations"]), {"B": 400})
        self.assertEqual(
            second["collection_id"], str(uuid5(UUID(self.record.name), "Cheque"))
        )
        self.assertEqual(tx["event_id"], second["collection_id"])
        self.assertEqual(tx["source_route"], self.record.source_route)
        self.assertEqual(self.record.amount + tx["amount"], 9)

    def test_legacy_reference_waits_for_bank_lock_and_rechecks_current_rows(self):
        settings = self.ctx.settings
        legacy = dict(method="Bank", amount=500, bank="Example Bank", photo="proof")
        self.assertEqual(
            payments.prepare(settings, legacy)[0][2], {"bank": "Example Bank"}
        )
        key = self.record.name
        for bad in ("", key, True, ["!=", ""], "X" * 41):
            self.assertRaises(
                frappe.ValidationError,
                payments._bank_reference,
                settings,
                legacy["bank"],
                bad,
                receipt=key,
            )
        self.db.get_value.reset_mock()
        number = payments._bank_reference(
            settings, legacy["bank"], " TRANSFER-9 ", receipt=key
        )
        self.assertEqual(number, "TRANSFER-9")
        bank, receipt = self.db.get_value.call_args_list
        self.assertEqual(bank.args[:2], ("Bank", {"name": "Example Bank"}))
        self.assertTrue(bank.kwargs["for_update"])
        self.assertEqual(
            receipt.args[:2],
            (
                "Cheque Register",
                {
                    "method": "Bank",
                    "bank": "Example Bank",
                    "cheque_no": number,
                    "state": ["!=", "Cancelled"],
                    "name": ["!=", key],
                },
            ),
        )
        self.assertTrue(receipt.kwargs["for_update"])
        self.db.get_value.side_effect = (
            lambda dt, *a, **kw: "Example Bank" if dt == "Bank" else "other"
        )
        self.assertRaises(
            frappe.ValidationError,
            payments._bank_reference,
            settings,
            legacy["bank"],
            number,
            receipt=key,
        )

    def test_pre_master_bank_lock_is_scoped_to_company_account(self):
        self.db.get_value.side_effect = (
            lambda dt, *a, **kw: "Deposit" if dt == "Account" else None
        )
        self.db.exists.return_value = False
        settings = self.ctx.settings
        key = self.record.name
        self.assertEqual(
            payments._bank_reference(settings, "Old name", "TR-7", receipt=key), "TR-7"
        )
        bank, account, receipt = self.db.get_value.call_args_list
        self.assertEqual(bank.args[0], "Bank")
        self.assertEqual(account.args[0], "Account")
        self.assertTrue(account.kwargs["for_update"])
        self.assertEqual(account.args[1]["company"], settings.company)
        self.assertNotIn("bank", receipt.args[1])
        self.assertTrue(receipt.kwargs["for_update"])
        self.assertRaises(
            frappe.ValidationError,
            payments._bank_reference,
            settings,
            "Old name",
            "TR-8",
        )
