"""Rollback-only ERPNext v16 acceptance; invoke on the isolated sales-test.local site."""
from datetime import datetime
from zoneinfo import ZoneInfo
import base64
from io import BytesIO
from zipfile import ZipFile
import frappe
from frappe.tests import IntegrationTestCase
from newsis_field_sales import pilot
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestExpenseIntegration(IntegrationTestCase):
    tearDown = route.TestRoute.tearDown

    def setUp(self):
        route.TestRoute.setUp(self)
        frappe.set_user("Administrator")
        config = frappe.get_single("Field Expense Settings")
        config.update(dict(enabled=1, pause_new_entries=0, manager_approval=1, accounts_approval=0))
        config.save()
        cat = frappe.get_doc(doctype="Field Expense Category", category_name="Synthetic " + route.key(),
                             enabled=1, limit_cents="30000", approval_required=0,
                             receipt_required=1, edit_pending=0, resubmit_rejected=1).insert()
        self.category = cat.name
        self.entry = dict(id=route.key(), mutationId=route.key(), revision=0, category=self.category,
                          date=datetime.now(ZoneInfo("Asia/Colombo")).date().isoformat(), amount=490125,
                          description="=1+1", receipt=route.evidence()["photo"])
        frappe.set_user(pilot.REP_USER)

    def test_replay_and_approval_are_separate_from_finance(self):
        before = {name: frappe.db.count(name) for name in ("Sales Invoice", "Payment Entry", "GL Entry", "Stock Ledger Entry")}
        first = v1.expense_submit(self.device, self.entry)
        self.assertEqual(first["expense"]["status"], "Pending")
        self.assertEqual(v1.expense_submit(self.device, self.entry), first)
        self.assertEqual(frappe.db.count("Field Expense", {"expense_id":self.entry["id"]}), 1)
        self.assertEqual(frappe.db.count("Field Expense Revision", {"expense":self.entry["id"]}), 1)
        self.assertRaises(frappe.ValidationError, v1.expense_submit, self.device, self.entry | {"amount":1})
        self.assertEqual(v1.expense_receipt(self.entry["id"], self.device)["id"],self.entry["id"])
        self.assertRaises(frappe.PermissionError, v1.expense_decide, self.entry["id"], route.key(), 1, "Approved", "")
        self.assertRaises(frappe.PermissionError, v1.expense_report, self.entry["date"], self.entry["date"])
        frappe.set_user(pilot.MANAGER_USER)
        mutation = route.key()
        result = v1.expense_decide(self.entry["id"], mutation, 1, "Approved", "Checked")
        self.assertEqual(result["expense"]["status"], "Approved")
        self.assertEqual(v1.expense_decide(self.entry["id"], mutation, 1, "Approved", "Checked"), result)
        report = v1.expense_report(self.entry["date"], self.entry["date"], category=self.category)
        self.assertEqual(report["totalCents"],str(self.entry["amount"]))
        exported = v1.expense_export(self.entry["date"], self.entry["date"], category=self.category)
        with ZipFile(BytesIO(base64.b64decode(exported["data"]))) as workbook:
            self.assertNotIn(b"<f>",workbook.read("xl/worksheets/sheet1.xml"))
            self.assertIn(b"=1+1",workbook.read("xl/sharedStrings.xml"))
        self.assertEqual({name: frappe.db.count(name) for name in before}, before)

    def test_required_receipt_and_rejected_resubmission(self):
        bad = self.entry.copy()
        bad.pop("receipt")
        self.assertRaises(frappe.ValidationError, v1.expense_submit, self.device, bad)
        first = v1.expense_submit(self.device, self.entry)
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(frappe.ValidationError, v1.expense_decide, self.entry["id"], route.key(), 1, "Rejected", "")
        v1.expense_decide(self.entry["id"], route.key(), 1, "Rejected", "Correct amount")
        frappe.set_user(pilot.REP_USER)
        corrected = self.entry | dict(mutationId=route.key(), revision=2, amount=20000)
        corrected.pop("receipt")
        result = v1.expense_submit(self.device, corrected)
        self.assertEqual(result["expense"]["status"],"Approved")
        self.assertEqual(result["expense"]["revision"],3)
        self.assertEqual(frappe.db.count("Field Expense Revision",{"expense":first["expense"]["id"]}),3)


    def test_new_entry_pause_preserves_history_replay_corrections_reviews_and_original_retry(self):
        from newsis_field_sales.expenses import ExpenseNewEntriesPaused
        before = {name: frappe.db.count(name) for name in ("Sales Invoice", "Payment Entry", "GL Entry", "Stock Ledger Entry")}
        first = v1.expense_submit(self.device, self.entry)
        new = self.entry | dict(id=route.key(), mutationId=route.key())
        frappe.set_user("Administrator")
        config = frappe.get_single("Field Expense Settings")
        config.pause_new_entries = 1
        config.save()
        frappe.set_user(pilot.REP_USER)
        snapshot = v1.expense_snapshot(self.device)
        self.assertTrue(snapshot["enabled"])
        self.assertFalse(snapshot["newEntriesAllowed"])
        self.assertIn(first["expense"], snapshot["expenses"])
        self.assertEqual(v1.expense_submit(self.device, self.entry), first)
        self.assertEqual(v1.expense_receipt(self.entry["id"], self.device)["id"], self.entry["id"])
        with self.assertRaises(ExpenseNewEntriesPaused) as paused:
            v1.expense_submit(self.device, new)
        self.assertEqual(paused.exception.http_status_code, 423)
        self.assertFalse(frappe.db.exists("Field Expense", new["id"]))
        self.assertFalse(frappe.db.exists("Field Expense Revision", new["mutationId"]))
        frappe.set_user(pilot.MANAGER_USER)
        admin = v1.expense_admin()
        self.assertFalse(admin["newEntriesAllowed"])
        self.assertTrue(admin["canApprove"])
        v1.expense_decide(self.entry["id"], route.key(), 1, "Rejected", "Correct amount")
        self.assertTrue(v1.expense_report(self.entry["date"], self.entry["date"], category=self.category)["entries"])
        frappe.set_user(pilot.REP_USER)
        corrected = self.entry | dict(mutationId=route.key(), revision=2, amount=20000)
        corrected.pop("receipt")
        result = v1.expense_submit(self.device, corrected)
        self.assertEqual(result["expense"]["revision"], 3)
        self.assertEqual(result["expense"]["status"], "Approved")
        frappe.set_user("Administrator")
        config = frappe.get_single("Field Expense Settings")
        config.pause_new_entries = 0
        config.save()
        frappe.set_user(pilot.REP_USER)
        self.assertTrue(v1.expense_snapshot(self.device)["newEntriesAllowed"])
        accepted = v1.expense_submit(self.device, new)
        self.assertEqual(v1.expense_submit(self.device, new), accepted)
        self.assertEqual(frappe.db.count("Field Expense", {"expense_id":new["id"]}), 1)
        self.assertEqual(frappe.db.count("Field Expense Revision", {"expense":new["id"]}), 1)
        self.assertEqual({name: frappe.db.count(name) for name in before}, before)
