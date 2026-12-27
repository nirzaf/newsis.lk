"""Offline dashboard contract checks. Run with python3 -B qts-sync/test_retail_dashboard.py."""

import hashlib
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

SOURCE = (
    Path(__file__).resolve().parents[1]
    / "newsis_sidebar/newsis_sidebar/retail_dashboard.py"
)
CHANNEL = "custom_newsis_channel"


def fail(message, error=ValueError):
    raise error(message)


class Dashboard(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.batches = []
        self.role = "admin"
        self.db = {}
        frappe = SimpleNamespace(
            get_all=self.read,
            whitelist=lambda **kw: lambda f: f,
            PermissionError=PermissionError,
            throw=fail,
            _=lambda s: s,
        )
        spec = importlib.util.spec_from_file_location("dashboard", SOURCE)
        self.module = importlib.util.module_from_spec(spec)
        mocks = patch.dict(
            sys.modules,
            {
                "frappe": frappe,
                "newsis_sidebar.commerce": SimpleNamespace(
                    WEB_PARTY="NEWSIS Website Retail"
                ),
                "newsis_sidebar.retail": SimpleNamespace(
                    access_level=lambda: self.role
                ),
                "newsis_sidebar.retail_finance": SimpleNamespace(summary=self.summary),
            },
        )
        mocks.start()
        self.addCleanup(mocks.stop)
        spec.loader.exec_module(self.module)
        self.rpc = self.module.get_dashboard
        self.buyer = self.add(
            "Customer",
            "C1",
            customer_name="Asha <b>Test</b>",
            customer_group="RETAIL",
            mobile_no="01234",
            email_id="a@example.invalid",
            disabled=0,
        )
        self.add(
            "Customer",
            "C2",
            customer_group="Wholesale",
            customer_name="Private",
            email_id="secret@example.invalid",
        )
        self.identity = self.event(
            "Customer", "cus_1", "Customer", "C1", state="Linked"
        )
        email_key = "email-" + hashlib.sha256(b'"a@example.invalid"').hexdigest()
        self.email_link = self.add(
            "QTS Sync Record",
            email_key,
            sync_key=email_key,
            kind="Identity",
            state="Linked",
            source_id="cus_1",
            target_type="Customer",
            target="C1",
        )
        self.sale = self.add(
            "Sales Order",
            "SO1",
            customer="C1",
            docstatus=1,
            po_no="order_1",
            grand_total=150,
            currency="LKR",
            status="To Deliver",
            selling_price_list="RETAIL",
            shipping_address_name="A1",
        )
        self.add("Address", "A1", city="Kandy")
        self.add(
            "Sales Order Item",
            "line",
            parent="SO1",
            parenttype="Sales Order",
            item_code="SKU-1",
            qty=3,
            uom="Nos",
            warehouse="Main",
        )
        self.order = self.event(
            "Order",
            "order_1",
            "Sales Order",
            "SO1",
            state="pending",
            details=json.dumps(
                dict(
                    display_id=42,
                    fulfillment_status="shipped",
                    payment_status="authorized",
                    district="Kandy",
                    secret="hidden",
                )
            ),
        )
        self.event("Payment", "p1", state="Authorized")
        for name in ["DN1", "DN2"]:
            self.event("Delivery", name, "Delivery Note", name)
            self.add(
                "Delivery Note",
                name,
                customer="C1",
                posting_date="2026-05-01",
                status="Completed",
            )
        self.event("Invoice", "order_1", "Sales Invoice", "INV1")
        self.add(
            "Sales Invoice",
            "INV1",
            customer="C1",
            posting_date="2026-05-01",
            status="Unpaid",
            currency="LKR",
            grand_total=150,
            outstanding_amount=150,
        )
        self.event(
            "Return",
            "ret1",
            "Sales Order",
            "SO1",
            details='{"requested":{"a":2},"received":{"x":1}}',
        )
        self.event("Return receipt", "ret1", "Delivery Note", "RET1")
        self.add(
            "Delivery Note",
            "RET1",
            customer="C1",
            posting_date="2026-05-02",
            status="Completed",
        )
        self.event("Refund", "ref1", state="Pending review", currency="LKR", amount=75)

    def add(self, dt, name, **values):
        row = dict(name=name, creation="2026-05-01 09:00:00", **values)
        self.db.setdefault(dt, []).append(row)
        return row

    def event(self, kind, source, dt=None, target=None, **values):
        name = (
            "receipt-ret1-DN1"
            if kind == "Return receipt"
            else kind.lower() + "-" + source
        )
        return self.add(
            "QTS Sync Record",
            name,
            sync_key=name,
            kind=kind,
            source_id=source,
            order_id="order_1" if kind != "Customer" else None,
            target_type=dt,
            target=target,
            **values,
        )

    def summary(self, ids):
        self.assertIn(self.role, ("admin", "accounts"))
        self.batches.append(ids)
        return {
            oid: dict(
                method="COD",
                status="Pending",
                collected=0,
                fee=0,
                settled=0,
                refund_pending=75,
                courier_due=0,
                secret="hidden",
            )
            for oid in ids
        }

    def read(self, dt, filters, or_filters, fields, **kwargs):
        self.calls.append((dt, fields))
        if isinstance(filters, dict):
            filters = [
                [k, *v] if isinstance(v, list) else [k, "=", v]
                for k, v in filters.items()
            ]

        def match(r, k, op, v):
            x = r.get(k)
            if op == "in":
                return x in v
            if op == ">=":
                return x >= v
            if op == "<=":
                return x <= v
            self.assertEqual(op, "=")
            return x == v

        return [
            {k: r.get(k) for k in fields}
            for r in self.db.get(dt, [])
            if all(match(r, *f) for f in filters)
            and (not or_filters or any(match(r, *f) for f in or_filters))
        ]

    def test_scope(self):
        for role in (None, "guest", "other"):
            self.role = role
            with self.assertRaises(PermissionError):
                self.rpc()
        self.assertFalse(self.calls)
        for self.role in ("manager", "support", "inventory"):
            for kw in [
                dict(view="finance"),
                dict(method="COD"),
                dict(settlement="Pending"),
            ]:
                with self.assertRaises(PermissionError):
                    self.rpc(**kw)
            for view in self.rpc()["views"]:
                data = self.rpc(view=view)
                text = json.dumps(data, default=str)
                for key in (
                    "hidden",
                    "Private",
                    "secret",
                    "collected",
                    "settled",
                    "refund_pending",
                    "courier_due",
                    "outstanding",
                    "refund_amount",
                ):
                    self.assertNotIn(key, text)
                if self.role != "manager":
                    for key in ("total", "@", "01234", "identities"):
                        self.assertNotIn(key, text)
                if self.role == "inventory":
                    for key in (
                        "customer",
                        "Asha",
                        "C1",
                        "payment",
                        "authorized",
                        "refund",
                    ):
                        self.assertNotIn(key, text)
        self.assertFalse(self.batches)
        with self.assertRaises(PermissionError):
            self.rpc(payment_status="authorized")

    def test_legacy_identity_and_receipt_isolation(self):
        with patch.dict(self.buyer, email_id="unrelated@example.invalid"):
            self.assertEqual(self.rpc(view="customers")["count"], 0)
            self.assertEqual(self.rpc()["count"], 0)
        with patch.dict(self.email_link, state="Retired"):
            self.assertEqual(self.rpc()["count"], 0)
        with patch.dict(self.db["Delivery Note"][-1], customer="C2"):
            self.assertEqual(self.rpc(view="returns")["rows"][0]["receipts"], "")
        with patch.dict(
            self.db["Sales Invoice"][0], custom_newsis_channel="Direct Wholesale"
        ):
            self.assertEqual(self.rpc(view="invoices")["count"], 0)

    def test_corrupt_links(self):
        for record, key, bad in [
            (self.identity, "sync_key", "broken"),
            (self.identity, "target", "C2"),
            (self.identity, "state", "Retired"),
            (self.buyer, "customer_group", "Wholesale"),
            (self.buyer, CHANNEL, "Direct Wholesale"),
            (self.order, "source_id", "order_other"),
            (self.order, "sync_key", "broken"),
            (self.order, "target_type", "Customer"),
            (self.sale, "po_no", "order_other"),
            (self.sale, "customer", "C2"),
            (self.sale, CHANNEL, "Distribution"),
        ]:
            with self.subTest(key=key), patch.dict(record, {key: bad}):
                self.assertEqual(self.rpc()["count"], 0)
                if record is self.identity or record is self.buyer:
                    self.assertEqual(self.rpc(view="customers")["count"], 0)
        self.assertFalse(self.batches)
        self.db["Delivery Note"][0]["customer"] = "C2"
        self.assertEqual(self.rpc(view="delivery")["count"], 1)

    def test_filters_and_history(self):
        self.role = "manager"
        data = self.rpc(
            search="asha",
            product="SKU-1",
            city="Kandy",
            district="Kandy",
            start="2026-05-01",
            end="2026-05-01",
        )
        row = data["rows"][0]
        self.assertEqual(
            (
                row["display_id"],
                row["order_id"],
                row["payment_status"],
                row["fulfillment_status"],
            ),
            ("42", "order_1", "authorized", "shipped"),
        )
        self.assertEqual(
            self.rpc(view="customers", search="01234")["rows"][0]["email"],
            "a@example.invalid",
        )
        for kw in [
            dict(city="Bad"),
            dict(district="Bad"),
            dict(product="SKU"),
            dict(start="2026-05-02"),
        ]:
            self.assertEqual(self.rpc(**kw)["count"], 0)
        for kw in [
            dict(offset=-1),
            dict(search=["!="]),
            dict(start="broken"),
            dict(start="2026-05-02", end="2026-05-01"),
        ]:
            with self.assertRaises(ValueError):
                self.rpc(**kw)
        self.order["details"] = "{}"
        self.assertEqual(self.rpc()["rows"][0]["payment_status"], "Authorized")
        self.buyer.update(
            customer_group="Website Retail", custom_newsis_channel="Website"
        )
        self.sale[CHANNEL] = "Website"
        self.assertEqual(self.rpc()["count"], 1)

    def test_activity_and_reports(self):
        self.role = "accounts"
        data = self.rpc(view="delivery", method="COD", settlement="Pending")
        self.assertEqual(self.batches, [["order_1"]])
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["metrics"]["refund_pending"], 75)
        self.assertEqual(data["metrics"]["total"], 150)
        self.assertEqual(self.rpc(view="finance")["metrics"]["collected"], 0)
        self.assertEqual(self.rpc(view="reports")["rows"][0]["settlement"], "Pending")
        self.assertEqual(self.rpc(view="invoices")["rows"][0]["outstanding"], 150)
        self.assertEqual(self.rpc(view="refunds")["rows"][0]["refund_amount"], 75)
        row = self.rpc(view="returns")["rows"][0]
        self.assertEqual(
            (row["requested"], row["received"], row["receipts"]), (2, 1, "RET1")
        )
        self.module.PAGE_SIZE = 1
        self.assertEqual(
            self.rpc(view="delivery", offset=1)["rows"][0]["document"], "DN2"
        )


if __name__ == "__main__":
    unittest.main()
