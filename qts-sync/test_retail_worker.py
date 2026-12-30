"""No network, Frappe site or Redis required. Exercise the real order worker control flow."""

import importlib.util
import sys
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch


def load_worker():
    spec = importlib.util.spec_from_file_location(
        "synthetic_orders", Path(__file__).with_name("orders.py")
    )
    worker = importlib.util.module_from_spec(spec)
    modules = {
        key: Mock()
        for key in (
            "frappe",
            "redis",
            "requests",
            "newsis_sidebar.observability",
            "newsis_sidebar.commerce",
        )
    }
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(worker)
    return worker


class Worker(unittest.TestCase):
    def setUp(self):
        self.worker = load_worker()
        self.worker.lookup.return_value = None
        self.worker.money.side_effect = int
        self.worker.frappe.get_doc.return_value = SimpleNamespace(
            status="Open", items=[], customer="synthetic"
        )
        self.session = Mock()
        self.worker.sync_order.side_effect = self.sync
        self.posted = []
        self.worker.reconcile_finance.side_effect = self.finance
        self.settled = []

    def sync(self, order, returns):
        self.posted.append(order["id"])
        self.worker.lookup.side_effect = lambda key: (
            SimpleNamespace(target="so", details='{"lines":{}}')
            if key.startswith("order-")
            else None
        )

    def finance(self, order, placed, valid, enabled):
        if not placed or not valid:
            raise ValueError("inconsistent")
        self.settled.append(order["id"])

    def test_invalid_capture_does_not_starve_later_orders(self):
        spoiled = dict(id="pay_bad", captures=[dict(id="cap_bad", amount="invalid")])
        source = {
            "reservations": [],
            "payments": [spoiled],
            "returns": [],
            "orders": [dict(id="order_a"), dict(id="order_b")],
            "orders/order_a": dict(
                id="order_a",
                status="pending", items=[],
                payment_collections=[dict(payments=[spoiled])],
            ),
            "orders/order_b": dict(id="order_b", status="pending", items=[]),
        }

        def get(url, **kwargs):
            key = url.removeprefix(self.worker.API)
            rows = source[key]
            data = (
                dict(order=rows)
                if isinstance(rows, dict)
                else {key: rows, "count": len(rows)}
            )
            return Mock(json=lambda: data)

        self.session.get.side_effect = get
        with redirect_stdout(StringIO()) as log:
            result = self.worker.reconcile(self.session)
        self.assertEqual(self.posted, ["order_a", "order_b"])
        self.assertEqual(self.settled, ["order_b"])
        self.assertEqual(result["errors"], 1)
        self.worker.reconcile_finance.assert_called_once()
        self.assertEqual(self.worker.reconcile_finance.call_args.args[0]["id"], "order_b")
        self.assertNotIn("invalid", log.getvalue())
        self.assertIn(
            "failure-Settlement-order_a",
            [call.args[0] for call in self.worker.record.call_args_list],
        )
        spoiled["captures"][0]["amount"] = "100"
        with redirect_stdout(StringIO()):
            self.assertEqual(self.worker.reconcile(self.session)["errors"], 0)
        self.assertEqual(self.settled[-2:], ["order_a", "order_b"])

    def test_inconsistent_payment_evidence_opens_only_one_finance_review_and_recovers(self):
        capture = dict(id="capture", amount="100")
        payment = dict(id="pay", captures=[capture])
        order = dict(id="order_a", status="pending", items=[],
                     payment_collections=[dict(payments=[payment])])
        other = dict(id="order_b", status="pending", items=[])

        def sweep(payments):
            self.session.get.side_effect = [
                Mock(json=Mock(return_value={key: rows, "count": len(rows)}))
                for key, rows in (("reservations", []), ("payments", payments), ("returns", []),
                                  ("orders", [dict(id=order["id"]), dict(id=other["id"])]))
            ] + [Mock(json=Mock(return_value=dict(order=value))) for value in (order, other)]
            with redirect_stdout(StringIO()):
                return self.worker.reconcile(self.session)["errors"]

        for evidence in ([], [dict(id="pay", captures=[dict(id="capture", amount="99")])]):
            with self.subTest(evidence=evidence):
                self.worker.record.reset_mock()
                self.worker.payment_events.reset_mock()
                self.assertEqual(sweep(evidence), 1)
                reviews = [c.args[0] for c in self.worker.record.call_args_list
                           if c.args[3] == "Needs review"]
                self.assertEqual(reviews, ["failure-Finance-order_a"])
                self.worker.payment_events.assert_called_once_with(other)
                self.assertEqual(self.settled[-1:], ["order_b"])
                self.assertNotIn("order_a", self.settled)

        self.worker.record.reset_mock()
        self.worker.sync_order.side_effect = None
        previous_lookup = self.worker.lookup.side_effect
        self.worker.lookup.side_effect = lambda key: (
            True if key == "failure-Finance-order_a" else previous_lookup(key)
        )
        self.assertEqual(sweep([payment]), 0)
        self.worker.record.assert_any_call("failure-Finance-order_a", "Finance error", "order_a", "Resolved")
        self.assertEqual(self.settled[-2:], ["order_a", "order_b"])

    def test_inconsistent_pages_cannot_be_used_as_a_complete_snapshot(self):
        for pages in (
            [dict(orders=[dict(id="one")], count=0)],
            [dict(orders=[dict(id="one")], count=2), dict(orders=[], count=1)],
            [
                dict(orders=[dict(id="one")], count=2),
                dict(orders=[dict(id="one")], count=2),
            ],
        ):
            self.session.get.side_effect = [
                Mock(json=Mock(return_value=page)) for page in pages
            ]
            with self.subTest(pages=pages), self.assertRaises(ValueError):
                list(self.worker.pages(self.session, "orders", "id"))

    def test_unreadable_order_blocks_projection_but_not_independent_orders(self):
        broken = {"order": {"id": "wrong", "status": "pending"}}
        source = {
            "reservations": [], "payments": [dict(id="payment", captures=[dict(id="pending")])],
            "returns": [], "orders": [dict(id="corrupt"), dict(id="valid")],
            "orders/corrupt": broken, "orders/valid": {"order": dict(id="valid", status="pending", items=[])},
        }

        def get(url, **kwargs):
            key = url.removeprefix(self.worker.API)
            value = source[key]
            return Mock(json=lambda: value if isinstance(value, dict) else {key: value, "count": len(value)})

        self.session.get.side_effect = get
        queue = Mock()
        with redirect_stdout(StringIO()) as log, self.assertRaisesRegex(ValueError, "Incomplete order"):
            self.worker.reconcile(self.session, queue)
        self.assertEqual(self.posted, ["valid"])
        self.assertEqual(self.settled, ["valid"])
        self.assertNotIn("corrupt", log.getvalue())
        queue.delete.assert_called_with(self.worker.CACHE)
        keys = [call.args[0] for call in self.worker.record.call_args_list]
        self.assertIn("failure-Order-corrupt", keys)
        self.assertNotIn("unlinked-payment", keys)
