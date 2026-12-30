"""No network, Frappe site or Redis required. Exercise the real order worker control flow."""

import importlib.util
import json
import sys
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, patch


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
        self.worker.item_code_aliases.return_value = {}
        self.worker.remap_counts.side_effect = lambda counts, aliases: counts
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

    def test_failed_order_blocks_current_sku_once(self):
        order = dict(id="bad", status="pending", items=[
            dict(variant_sku="N012"), dict(variant_sku="N0012"), dict(variant_sku="T123")
        ])
        self.worker.sync_order.side_effect = ValueError("unmapped")
        self.worker.item_code_aliases.return_value = {"N012": "N0012", "T123": "T0123"}
        self.session.get.side_effect = [
            Mock(json=Mock(return_value={key: rows, "count": len(rows)}))
            for key, rows in (("reservations", []), ("payments", []), ("returns", []),
                              ("orders", [dict(id="bad")]))
        ] + [Mock(json=Mock(return_value=dict(order=order)))]
        with redirect_stdout(StringIO()):
            result = self.worker.reconcile(self.session)
        self.assertEqual(result["blocked"], ["N0012", "T0123"])
        self.assertEqual(order["items"][0]["variant_sku"], "N012")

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


class RenamedItems(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[1]

        def load(name, path):
            spec = importlib.util.spec_from_file_location(name, root / path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module

        self.names = {"N0012", "T0123"}
        self.frappe = Mock()
        self.frappe.get_all.side_effect = lambda *a, **kw: self.names.intersection(
            kw["filters"]["name"][1]
        )
        with patch.dict(sys.modules, {
            "frappe": self.frappe, "frappe.utils": Mock(), "redis": Mock(),
            "erpnext.selling.doctype.sales_order.sales_order": Mock(),
            "erpnext.controllers.sales_and_purchase_return": Mock(),
        }):
            self.bridge = load("newsis_sidebar.commerce", "newsis_sidebar/newsis_sidebar/commerce.py")
            sys.modules["newsis_sidebar.commerce"] = self.bridge
            self.checkout = load("offline_checkout", "qts-sync/checkout.py")

    def test_only_unambiguous_renames(self):
        codes = ["N012", "T123", "N0012", "N999", "X123", "N12", "T１２３", "n012"]
        self.names.update({"N012", "X0123", "N0120", "T0１２３", "n0012"})
        self.assertEqual(self.bridge.item_code_aliases(codes), {"T123": "T0123"})
        self.frappe.get_all.assert_called_once()

    def test_sale_and_replay_preserve_source_and_line_identity(self):
        b = self.bridge
        b.lookup = Mock(return_value=None)
        b.website_party = Mock()
        b.check_buyer = Mock()
        b.record = Mock()
        b.movements = Mock()
        self.frappe.get_installed_apps.return_value = []
        self.frappe.db.exists.side_effect = lambda dt, filters: (
            dt == "Item" and filters["name"] in self.names
        )
        so = Mock(docstatus=1, po_no="order", grand_total=30, items=[])
        so.append.side_effect = lambda field, row: so.items.append(
            SimpleNamespace(name=str(len(so.items)), **row)
        )
        self.frappe.get_doc.return_value = so
        order = dict(id="order", currency_code="lkr", status="pending", total=30,
                     shipping_total=0, items=[
                         dict(id="a", variant_sku="N012", quantity=1, total=10),
                         dict(id="b", variant_sku="N0012", quantity=2, total=20),
                     ])
        before = json.dumps(order)
        b.sync_order(order, [])
        self.assertEqual([row.item_code for row in so.items], ["N0012", "N0012"])
        b.lookup.return_value = SimpleNamespace(
            kind="Order", target="so", target_type="Sales Order", order_id="order",
            source_id="order", details='{"lines":{"a":"0","b":"1"}}',
        )
        b.sync_order(order, [])
        so.submit.assert_called_once()
        self.assertEqual(json.dumps(order), before)
        with patch.object(b.lookup.return_value, "details", '{"lines":{"a":"0","b":"0"}}'):
            with self.assertRaisesRegex(ValueError, "mapping"):
                b.sync_order(order, [])
        self.names.add("N012")
        with self.assertRaisesRegex(ValueError, "amendment"):
            b.sync_order(order, [])
        order["items"][1]["id"] = "a"
        with self.assertRaisesRegex(ValueError, "line count"):
            b.sync_order(order, [])

    def test_cached_holds_blocks_returns_and_mixed_cart(self):
        queue = MagicMock()
        service = self.checkout
        projection = dict(blocked=["T123"], returned={"T123": 1, "T0123": 1})
        values = {
            b"qts:hold:other": json.dumps(dict(lines={"T123": 2, "T0123": 1})),
            b"qts:hold:cart_self": json.dumps(dict(lines={"T123": 9})),
        }
        queue.scan_iter.return_value = [*values, b"qts:hold:other"]
        queue.get.side_effect = lambda key: (
            json.dumps(projection) if key == service.CACHE else values[key]
        )
        pipe = queue.pipeline.return_value.__enter__.return_value
        pipe.get.side_effect = queue.get.side_effect
        row = MagicMock(actual_qty=10, reserved_qty=4, reserved_stock=0)
        row.__getitem__.return_value = 0
        self.frappe.db.get_value.side_effect = lambda dt, filters, *a, **kw: (
            SimpleNamespace(allow_negative_stock=False) if dt == "Item" else row
        )
        request = dict(cart="cart_self", lease="a" * 36, lines=[
            dict(sku="T0123", quantity=3), dict(sku="T123", quantity=3)
        ])
        current = dict(request, lines=[dict(sku="T0123", quantity=1)])
        self.assertEqual(service.reserve(queue, current), 409)
        projection["blocked"] = ["T0123"]
        legacy = dict(request, lines=[dict(sku="T123", quantity=1)])
        self.assertEqual(service.reserve(queue, legacy), 409)
        self.frappe.db.get_value.assert_not_called()
        projection["blocked"] = []
        self.assertEqual(service.reserve(queue, request), 409)
        request["lines"][1]["quantity"] = 2
        self.assertEqual(service.reserve(queue, request), 200)
        self.assertEqual(json.loads(pipe.set.call_args.args[1])["lines"], {"T0123": 5})
        self.assertEqual(self.frappe.db.get_value.call_args.args[1]["item_code"], "T0123")
