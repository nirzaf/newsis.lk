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
        self.options = dict(
            splitPayments=True,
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
            occurred="2026-12-24",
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

    def prepare(self, *lines, cash=0):
        return payments.prepare(
            self.ctx.settings,
            dict(cash=cash, total=1000, payments=list(lines)),
            checkout=True,
        )

    def test_closed_until_explicit_approval(self):
        self.assertEqual(self.prepare(self.card)[0][2], {"cheque_no": "T-1"})
        self.options["splitPayments"] = 1
        self.assertRaises(frappe.ValidationError, self.prepare, self.card, cash=1)
        self.options["checkoutMethods"] = []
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

    def test_rejects_tampering_and_duplicate_references(self):
        for line in (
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
        self.assertRaises(frappe.ValidationError, self.prepare, self.card, self.card)
        self.assertRaises(
            frappe.ValidationError, self.prepare, self.card, self.cheque, cash=101
        )
        self.db.get_value.side_effect = lambda *a, **kw: "existing"
        self.assertRaises(frappe.ValidationError, self.prepare, self.card)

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
            return Row(**fields, docstatus=1)

        with (
            patch.object(finance, "submit", side_effect=entry) as submit,
            patch.object(finance, "today", return_value="2026-12-24"),
        ):
            args = (
                self.ctx.settings,
                "Shop",
                500,
                {"INV": 500},
                "Card",
                "T-1",
                "2026-12-24",
            )
            pe = finance.receive(*args)
            self.assertEqual(
                (pe.paid_to, pe.mode_of_payment, pe.reference_no),
                ("Card clearing", "Terminal", "T-1"),
            )
            self.assertRaises(
                frappe.ValidationError,
                finance.receive,
                *args[:3],
                {"INV": 501},
                *args[4:],
            )
            self.options.clear()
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
            payments=[self.card, self.cheque],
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
                [c.args[2] for c in photo.call_args_list], ["proof", "reverse"]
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
        self.assertEqual(self.record.amount + tx["amount"], 9)
