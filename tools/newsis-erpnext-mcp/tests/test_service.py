import json
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from newsis_mcp.catalog import cents
from newsis_mcp.erp import ERP, Denied
from newsis_mcp.policy import APPLY, PRICE, STATUS, STOCK, TOOLS
from newsis_mcp.service import Service
from newsis_mcp.store import Journal

CHANGE = {"sku": "S1", "expected_cents": 850, "new_cents": 990, "reason": "Repriced for winter"}
COUNT = {
    "sku": "S1",
    "warehouse": "STORES - NCH",
    "expected_qty": 2,
    "counted_qty": 3,
    "reason": "Recount verified",
}
READER = {"QTS Catalog Reader"}


class FakeERP:
    actor = "operator@example.com"
    approver = "manager@example.com"

    def __init__(self):
        self.grants = {"System Manager", "Item Manager", "Stock Manager", "Sales Manager"}
        self.reviewer = {"System Manager"}
        self.price = {
            "name": "price1",
            "item_code": "S1",
            "price_list": "RETAIL",
            "modified": "v1",
            "price_list_rate": 8.5,
            "uom": "Pcs",
            "packing_unit": 1,
            "currency": "LKR",
            "selling": 1,
            "valid_from": None,
            "valid_upto": None,
        }
        self.product = {
            "image": None,
            "item_code": "S1",
            "stock_uom": "Pcs",
            "disabled": 0,
            "modified": "v1",
            "is_sales_item": 1,
            "is_stock_item": 1,
            "has_batch_no": 0,
            "has_serial_no": 0,
        }
        self.comments = []
        self.todos = []
        self.saves = 0
        self.drafts = []
        self.fail = False

    def roles(self, *, reviewer=False):
        return self.reviewer if reviewer else self.grants

    def rows(self, doctype, fields, filters, *args):
        if doctype == "Comment":
            return [r for r in self.comments if r["owner"] == filters["owner"]]
        if doctype == "Item Price":
            return [self.price.copy()]
        if doctype == "Item":
            return [self.product.copy()]
        if doctype == "Company":
            return [{"name": "Training"}]
        if doctype == "Warehouse":
            return [{"name": "STORES - NCH"}]
        if doctype == "Bin":
            return [
                {
                    "name": "bin1",
                    "stock_uom": "Pcs",
                    "actual_qty": 2,
                    "modified": "v1",
                    "valuation_rate": 3.15,
                }
            ]
        raise AssertionError(doctype)

    def get(self, doctype, name):
        if doctype == "ToDo":
            return self.todos[int(name)]
        if doctype == "User":
            return {
                "enabled": 1,
                "user_type": "System User",
                "roles": [{"role": "Sales Manager"}],
                "api_key": "sensitive",
                "api_secret": "sensitive",
                "phone": "sensitive",
            }
        if doctype == "Item Price":
            return self.price.copy()
        raise AssertionError(doctype)

    def insert(self, doc):
        if doc["doctype"] == "ToDo":
            task = doc | {
                "owner": self.actor,
                "name": str(len(self.todos)),
                "modified": "1",
                "creation": "1",
            }
            self.todos.append(task)
            return task
        assert doc["doctype"] == "Stock Reconciliation"
        self.drafts.append(doc)
        return doc | {"name": "draft1"}

    def save_price(self, doc):
        self.saves += 1
        if self.fail:
            raise TimeoutError("sensitive")
        self.price = doc
        return doc

    def approve(self, ref, **overrides):
        self.comments.append(
            {
                "content": "APPROVE " + ref["request_id"],
                "owner": self.approver,
                "modified_by": self.approver,
                "comment_email": self.approver,
                "creation": "2",
                "modified": "2",
            }
            | overrides
        )


class ApprovalTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name) / "state.db"
        self.log = Journal(self.file)
        self.erp = FakeERP()
        self.service = Service(self.erp, self.log)
        self.call = self.service.handle

    def propose(self, name=PRICE, change=CHANGE):
        response = self.call(name, change)
        self.assertTrue(response["ok"], response)
        return {"request_id": response["data"]["request_id"]}

    def test_reject_unsupported_fields_and_types(self):
        inputs = [
            ("admin_sql", {}),
            ("approve", {}),
            ("list_products", {"role": "System Manager"}),
            ("list_products", {"sku": ["like", "%"]}),
            ("list_products", {"limit": 51}),
            ("list_products", {"limit": True}),
            ("stock_balances", {"warehouse": "UNKNOWN - XYZ"}),
            (STOCK, COUNT | {"docstatus": 1}),
            (PRICE, CHANGE | {"new_cents": 1.5}),
            (PRICE, CHANGE | {"reason": "<span>test</span>"}),
            (STATUS, {"request_id": "unknown"}),
        ]
        for tool, args in inputs:
            with self.subTest(tool=tool, args=args):
                self.assertFalse(self.call(tool, args)["ok"])
        self.assertFalse(self.erp.todos)
        self.assertEqual(len(self.log.recent(100)), 2 * len(inputs))

    def test_role_revocation_is_immediate(self):
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.grants = READER
        self.assertTrue(self.call("list_products", {})["ok"])
        for tool, args in [
            (PRICE, CHANGE),
            (STOCK, COUNT),
            ("audit_history", {}),
            ("find_customers", {"prefix": "Test"}),
            (APPLY, ref),
            (STATUS, ref),
        ]:
            self.assertEqual(self.call(tool, args)["error"], "role_denied")
        self.erp.grants = {"Stock Manager"}
        self.assertEqual(self.call(APPLY, ref)["error"], "role_denied")
        self.assertEqual(self.erp.saves, 0)

    def test_only_eligible_reviewer(self):
        self.erp.approver = self.erp.actor
        self.assertEqual(self.call(PRICE, CHANGE)["error"], "independent_admin_required")
        self.erp.approver = "reviewer@example.com"
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.reviewer = {"Item Manager"}
        self.assertEqual(self.call(APPLY, ref)["error"], "independent_admin_required")
        self.erp.approver = "replacement@example.com"
        self.assertEqual(self.call(APPLY, ref)["error"], "unknown_request")
        self.assertEqual(self.erp.saves, 0)

    def test_requester_cannot_approve(self):
        ref = self.propose()
        self.erp.approve(ref, owner=self.erp.actor)
        self.assertEqual(self.call(APPLY, ref)["error"], "awaiting_independent_approval")
        self.assertEqual(self.erp.saves, 0)

    def test_modified_approval_rejected(self):
        ref = self.propose()
        self.erp.approve(ref, modified="3")
        self.assertEqual(self.call(APPLY, ref)["data"]["state"], "invalidated")
        self.assertEqual(self.erp.saves, 0)

    def test_tampered_task_rejected(self):
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.todos[0]["description"] += " changed"
        self.assertEqual(self.call(APPLY, ref)["data"]["state"], "invalidated")
        self.assertEqual(self.erp.saves, 0)

    def test_expiry_and_stale_target(self):
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.price["modified"] = "v2"
        self.assertEqual(self.call(APPLY, ref)["error"], "target_changed_request_again")
        with patch("newsis_mcp.service.time.time", return_value=4_000_000_000):
            self.assertEqual(self.call(APPLY, ref)["data"]["state"], "expired")
        self.assertEqual(self.erp.saves, 0)

    def test_rejection_wins_and_cannot_be_replayed(self):
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.approve(ref, content="REJECT " + ref["request_id"] + " Incorrect price")
        self.assertEqual(self.call(APPLY, ref)["data"]["state"], "rejected")
        self.erp.comments.pop()
        self.assertEqual(self.call(APPLY, ref)["data"]["state"], "rejected")
        self.assertEqual(self.erp.saves, 0)

    def test_duplicate_approval_fails_closed(self):
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.approve(ref)
        self.assertEqual(self.call(APPLY, ref)["data"]["state"], "invalidated")
        self.assertEqual(self.erp.saves, 0)

    def test_concurrent_creation_and_apply_across_sessions(self):
        def session(_):
            return Service(self.erp, Journal(self.file))

        with ThreadPoolExecutor(max_workers=6) as pool:
            requests = list(pool.map(lambda i: session(i).handle(PRICE, CHANGE), range(8)))
            refs = {r["data"]["request_id"] for r in requests}
            self.assertEqual(len(refs), 1)
            self.assertEqual(len(self.erp.todos), 1)
            ref = {"request_id": refs.pop()}
            self.erp.approve(ref)
            list(pool.map(lambda i: session(i).handle(APPLY, ref), range(8)))
        self.assertEqual(self.erp.saves, 1)
        self.assertEqual(self.erp.price["price_list_rate"], 9.9)
        self.assertEqual(session(0).handle(APPLY, ref)["data"]["document"], "price1")
        self.assertEqual(self.erp.saves, 1)

    def test_timeout_quarantined_and_redacted(self):
        ref = self.propose()
        self.erp.approve(ref)
        self.erp.fail = True
        for _ in range(2):
            self.assertEqual(self.call(APPLY, ref)["data"]["state"], "uncertain")
        self.assertEqual(
            self.call(PRICE, CHANGE | {"new_cents": 999})["error"], "open_request_for_target"
        )
        self.assertEqual(self.erp.saves, 1)
        self.assertNotIn("sensitive", json.dumps(self.log.recent(200)))

    def test_applied_count_proposal_replay_after_restart(self):
        ref = self.propose(STOCK, COUNT)
        self.erp.approve(ref)
        original = self.call(APPLY, ref)
        self.assertEqual(original["data"]["state"], "applied")
        replay = Service(self.erp, Journal(self.file)).handle(STOCK, COUNT)
        self.assertEqual(replay, original)
        self.assertEqual(len(self.erp.todos), 1)
        self.assertEqual(len(self.erp.drafts), 1)

    def test_inventory_is_draft_only(self):
        self.erp.product["has_batch_no"] = 1
        self.assertEqual(self.call(STOCK, COUNT)["error"], "use_erp_for_serial_or_batch")
        self.erp.product["has_batch_no"] = 0
        self.assertEqual(
            self.call(STOCK, COUNT | {"expected_qty": 1})["error"], "check_current_count"
        )
        ref = self.propose(STOCK, COUNT)
        self.erp.approve(ref)
        self.assertEqual(self.call(APPLY, ref)["data"]["document"], "draft1")
        self.assertEqual(self.call(APPLY, ref)["data"]["state"], "applied")
        self.assertEqual(len(self.erp.drafts), 1)
        self.assertEqual(self.erp.drafts[0]["docstatus"], 0)
        self.assertEqual(self.erp.drafts[0]["items"][0]["valuation_rate"], 3.15)
        self.assertFalse(any("otp" in k or "submit" in k for k in TOOLS))

    def test_review_and_audit_are_redacted_and_append_only(self):
        data = self.call("user_access", {"email": "test@newsis.lk"})
        self.assertTrue(data["ok"])
        self.assertNotIn("sensitive", json.dumps(data))
        self.call("sensitive", {"sensitive": "sensitive"})
        ref = self.propose()
        self.erp.approve(ref)
        self.call(APPLY, ref)
        history = json.dumps(self.log.recent(100))
        for private in ["sensitive", "test@newsis.lk", CHANGE["reason"]]:
            self.assertNotIn(private, history)
        self.assertIn(ref["request_id"], history)
        for stmt in ["DELETE FROM events", "UPDATE events SET outcome='ok'"]:
            with self.assertRaises(sqlite3.IntegrityError), self.log.db() as db:
                db.execute(stmt)

    def test_audit_unavailable_prevents_work(self):
        with patch.object(self.log, "audit", side_effect=OSError("sensitive")):
            self.assertEqual(self.call(PRICE, CHANGE), {"ok": False, "error": "audit_unavailable"})
        self.assertFalse(self.erp.todos)

    def test_money(self):
        self.assertEqual(cents(8.50), 850)
        with self.assertRaises(Denied):
            cents(0.001)

    def test_transport_refuses_identity_drift(self):
        client = ERP(
            {
                "actor": self.erp.actor,
                "approver": self.erp.approver,
                "api_key": "test",
                "api_secret": "test",
            }
        )
        with patch.object(client, "_call", return_value="Guest"), self.assertRaises(Denied):
            client.roles()
        with (
            patch.object(client, "_call", return_value=self.erp.actor),
            patch.object(
                client,
                "get",
                return_value={
                    "enabled": 1,
                    "user_type": "System User",
                    "restrict_ip": "",
                    "roles": [],
                },
            ),
        ):
            with self.assertRaises(Denied):
                client.roles()
        with self.assertRaises(Denied):
            client.insert({"doctype": "Stock Reconciliation", "docstatus": 1})
        with self.assertRaises(Denied):
            client.insert({"doctype": "User"})
