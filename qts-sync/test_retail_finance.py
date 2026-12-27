"""Offline RPC tests. No bench, site, payment provider or accounting writes."""

import importlib.util
import json
import sys
import unittest
from datetime import date
from pathlib import Path
from types import SimpleNamespace as Row
from unittest.mock import Mock, patch


def fail(message, error=ValueError):
    raise error(message)


def load_module():
    helpers = Mock(access_level=Mock(return_value="accounts"), settings=Mock())
    frappe = Mock(PermissionError=PermissionError, throw=fail)
    frappe._ = lambda s: s
    frappe.whitelist = lambda **kwargs: lambda fn: fn
    path = (
        Path(__file__).resolve().parents[1]
        / "newsis_sidebar/newsis_sidebar/retail_finance.py"
    )
    spec = importlib.util.spec_from_file_location("offline_finance", path)
    module = importlib.util.module_from_spec(spec)
    with patch.dict(
        sys.modules,
        {
            "frappe": frappe,
            "frappe.utils": Row(getdate=lambda: date(2026, 1, 9)),
            "newsis_sidebar.retail": helpers,
        },
    ):
        spec.loader.exec_module(module)
    return module


OID = "order_TEST"


class Finance(unittest.TestCase):
    def setUp(self):
        f = self.f = load_module()
        f.settings.return_value = dict(
            return_days=7, refund_days=7, allow_card=1, allow_cod=1, allow_cash=1
        )
        self.so = Row(
            name="SO-1",
            customer="CUST",
            docstatus=1,
            po_no=OID,
            currency="LKR",
            grand_total=100,
            net_total=90,
            transaction_date="2025-12-01",
            custom_newsis_channel="",
        )
        self.sync = [
            Row(
                kind="Order",
                source_id=OID,
                order_id=OID,
                name="order-" + OID,
                sync_key="order-" + OID,
                state="pending",
                amount=100,
                currency="LKR",
                target_type="Sales Order",
                target="SO-1",
                details='{"payment_status":"authorized"}',
            )
        ]
        self.log = []
        self.receipts = []
        data = {
            "Payment Entry": self.receipts,
            f.SYNC: self.sync,
            "Sales Order": [self.so],
            "Customer": [
                Row(
                    name="CUST",
                    customer_group="Website Retail",
                    custom_newsis_channel="Website",
                )
            ],
            f.LOG: self.log,
        }
        f._rows = Mock(side_effect=lambda dt, ids, cols, lock: data[dt])
        f.frappe.db.exists.return_value = False

        def insert(doc):
            self.assertEqual(doc["doctype"], f.LOG)
            self.assertNotIn(doc["reference"], [e.reference for e in self.log])
            return Row(
                insert=lambda ignore_permissions: self.log.append(
                    Row(**doc, owner="reviewer", creation="now")
                )
            )

        f.frappe.get_doc.side_effect = insert
        self.record = lambda *args, **kwargs: f.record(OID, *args, **kwargs)

    def evidence(self, kind, amount, provider="pp_system_default"):
        key = kind.lower() + "-test"
        self.sync.append(
            Row(
                kind=kind,
                order_id=OID,
                source_id="test",
                sync_key=key,
                name=key,
                amount=amount,
                currency="LKR",
                state="Pending review",
                target=None,
                details=json.dumps(dict(payment="pay_id", provider=provider)),
            )
        )
        return key

    def balance(self):
        return self.f.details(OID)["balance"]

    def reject(self, *args, **kwargs):
        count = len(self.log)
        with self.assertRaises(ValueError):
            self.record(*args, **kwargs)
        self.assertEqual(count, len(self.log))

    def test_restricted_before_read(self):
        for level in ("manager", "inventory", "support", None):
            self.f.access_level.return_value = level
            with self.assertRaises(PermissionError):
                self.f.details(OID)
            with self.assertRaises(PermissionError):
                self.f.summary([OID])
            with self.assertRaises(PermissionError):
                self.record("Collect", "REF", "5", "Cash")
        self.f._rows.assert_not_called()

    def test_wholesale_order_is_never_reconciled(self):
        self.so.customer = "another"
        self.assertEqual(self.f.summary([OID]), {})
        with self.assertRaises(ValueError):
            self.record("Pending", "web-123", method="Cash")

    def test_order_boundary(self):
        self.assertEqual(self.balance()["collected"], 0)
        for field, wrong in [
            ("po_no", "other"),
            ("docstatus", 0),
            ("currency", "USD"),
            ("custom_newsis_channel", "Field Sales"),
            ("grand_total", 99),
        ]:
            with patch.object(self.so, field, wrong):
                self.reject("Collect", "REF", "1", "Cash")
        self.so.docstatus = 2
        self.reject("Collect", "REF", "1", "Cash")
        with self.assertRaises(ValueError):
            self.f.details(["!=", ""])

    def test_cod_partial_replay_and_limits(self):
        self.record("Pending", "WAY", "0", "COD")
        self.record("Collect", "cod-1", "60", "COD")
        self.record("Collect", " COD-1 ", "60.00", "COD")
        self.assertEqual(len(self.log), 2)
        self.f.frappe.db.get_value.assert_called_with(
            self.f.SYNC, "order-" + OID, "name", for_update=True
        )
        self.assertTrue(all(c.args[-1] for c in self.f._rows.call_args_list))
        self.reject("Collect", "COD-1", "40", "COD")
        self.reject("Collect", "COD-2", "41", "COD")
        self.reject("Collect", "COD-2", "40", "Cash")
        self.record("Collect", "COD-2", "40", "COD")
        self.record("Fee", "FEE", "2.25")
        self.reject("Gateway settlement", "SET", "1")
        self.reject("Courier settlement", "SET", "98")
        self.record("Courier settlement", "SET", "97.75")
        self.assertEqual(
            self.f.summary([OID])[OID],
            dict(
                method="COD",
                status="Settled",
                fee=2.25,
                settled=97.75,
                collected=100,
                refund_pending=0,
                courier_due=0,
                pending=0,
                refunded=0,
                gateway_due=0,
            ),
        )

    def test_card_and_payhere(self):
        source = self.evidence("Capture", 70, "pp_payhere")
        self.assertEqual(self.balance()["collected"], 0)
        self.reject("Collect", "PAY", "70", "Card", source)
        self.reject("Collect", "PAY", "70", "PayHere")
        self.reject("Collect", "PAY", "68", "PayHere", source)
        self.record("Collect", "PAY", "70", "PayHere", source)
        self.reject("Collect", "PAY2", "10", "PayHere", source)
        self.record("Fee", "FEE", "2")
        self.record("Gateway settlement", "BANK", "68")
        self.assertEqual(self.balance()["gateway_due"], 0)

    def test_posted_capture_requires_verified_cash_receipt(self):
        self.so.customer, self.so.company = "CUST", "NCH"
        self.evidence("Capture", 100)
        row = self.sync[-1]
        row.state, row.target_type, row.target = "Posted", "Payment Entry", "PE-1"
        pe = Row(
            name="PE-1",
            docstatus=1,
            payment_type="Receive",
            party_type="Customer",
            party="CUST",
            company="NCH",
            reference_no="test",
            mode_of_payment="Cash",
            custom_newsis_channel=None,
            paid_from_account_currency="LKR",
            paid_amount=100,
        )
        self.receipts.append(pe)
        self.assertEqual(self.balance()["collected"], 100)
        self.reject("Collect", "EXTRA", "100", "Cash", row.name)
        pe.party = "OTHER"
        with self.assertRaises(ValueError):
            self.balance()

    def test_install_restricted_and_unique(self):
        f = self.f
        with self.assertRaises(PermissionError):
            f.install()
        f.access_level.return_value = "admin"
        f.frappe.get_doc.side_effect = None
        f.install()
        doc = f.frappe.get_doc.call_args.args[0]
        self.assertEqual(doc["autoname"], "field:reference")
        self.assertTrue(doc["fields"][0]["unique"])
        self.assertFalse(
            any(p["write"] or p["create"] or p["delete"] for p in doc["permissions"])
        )

    def test_late_evidence(self):
        self.record("Collect", "REC", "90", "Cash")
        source = self.evidence("Capture", 90)
        self.record("Match", "MAT", source=source, related="REC")
        self.reject("Match", "MAT2", source=source, related="REC")
        self.assertEqual(self.balance()["collected"], 90)
        self.assertEqual(self.balance()["unmatched"], {})

    def test_reject_invalid(self):
        for amount in ["NaN", "-1", "0", "0.001", "Infinity", "9e300"]:
            self.reject("Collect", "REC", amount, "Cash")
        for reference in ["", "<input>", "1234567890123456", "A" * 100]:
            self.reject("Collect", reference, "50", "Cash")
        self.f.settings.return_value["allow_card"] = 0
        self.reject("Collect", "PAY", "70", "Card")
        self.reject("Collect", "PAY", "70", "PayHere")
        self.f.frappe.db.exists.return_value = True
        self.reject("Collect", "USED", "70", "COD")

    def test_return_and_refund(self):
        self.record("Collect", "REC", "100", "Card")
        attrs = dict(
            delivered="2026-01-01",
            requested="2026-01-08",
            reason="Change of mind",
            note="1 item checked",
        )
        self.reject("Approve return", "RET", "90", **attrs)
        self.reject("Approve return", "RET", "91", unopened=1, **attrs)
        self.reject(
            "Approve return",
            "RET",
            "90",
            unopened=1,
            **dict(attrs, requested="2026-01-09"),
        )
        self.record("Approve return", "RET", "90", unopened=1, **attrs)
        self.assertEqual(self.balance()["cases"]["RET"]["due"], "2026-01-20")
        self.reject("Refund", "RFD", "90", related="RET")
        self.reject("Initiate refund", "INIT", "89", related="RET")
        self.record("Initiate refund", "INIT", "90", related="RET")
        source = self.evidence("Refund", 90)
        self.assertEqual(self.balance()["refund_pending"], 90)
        self.record("Refund", "RFD", "90", source=source, related="RET")
        self.reject("Refund", "RFD2", "90", related="RET")
        self.assertEqual(self.balance()["refund_pending"], 0)
        self.assertEqual(self.balance()["refunded"], 90)

    def test_company_error(self):
        self.record("Collect", "REC", "100", "Cash")
        attrs = dict(
            delivered="2025-12-10",
            requested="2026-01-08",
            reason="Damaged",
            note="Confirmed",
        )
        self.record("Approve return", "RET", "100", **attrs)
        self.reject("Approve return", "RET2", "1", **attrs)
        self.assertEqual(self.balance()["refund_pending"], 100)


if __name__ == "__main__":
    unittest.main()
