import unittest
from datetime import date
from newsis_field_sales import expense_rules as r


class ExpensePolicyTest(unittest.TestCase):
    def policy(self, **overrides):
        return dict(enabled=True, limit=None, approvalRequired=True, autoApprove=None,
                    receiptRequired=False, editPending=False, resubmitRejected=True, **{}) | overrides

    def test_approval_disabled_does_not_override_limit(self):
        p = self.policy(limit=100, approvalRequired=False, autoApprove=1000)
        self.assertEqual(r.outcome(p, 100, False)[0], "Approved")
        self.assertEqual(r.outcome(p, 101, False)[0], "Pending")

    def test_auto_rule_and_no_limit(self):
        p = self.policy(autoApprove=100)
        self.assertEqual(r.outcome(p, 100, False)[0], "Approved")
        self.assertEqual(r.outcome(p, 101, False)[0], "Pending")
        self.assertEqual(r.outcome(self.policy(approvalRequired=False), r.MAX_CENTS, False)[0], "Approved")

    def test_current_policy_checks_receipt_and_disabled_categories(self):
        for p in (self.policy(receiptRequired=True), self.policy(enabled=False)):
            with self.assertRaises(r.ExpenseRuleError):
                r.outcome(p, 100, False)

    def test_edit_permissions(self):
        self.assertFalse(r.editable("Pending", self.policy()))
        self.assertTrue(r.editable("Pending", self.policy(editPending=True)))
        self.assertTrue(r.editable("Rejected", self.policy()))
        self.assertFalse(r.editable("Approved", self.policy(editPending=True)))

    def test_amount_rejects_float_boolean_negative_and_technical_overflow(self):
        for value in (True, 1.01, "1.5", "1e3", 0, -1, r.MAX_CENTS + 1):
            with self.subTest(value=value), self.assertRaises(r.ExpenseRuleError):
                r.amount(value)
        self.assertEqual(r.amount(str(r.MAX_CENTS)), r.MAX_CENTS)
        self.assertIsNone(r.amount("", optional=True))

    def test_date_boundary(self):
        self.assertEqual(r.expense_date("2026-12-31", date(2026,12,31)), "2026-12-31")
        for value in ("2027-01-01", "2026-02-30", "2026-1-01"):
            with self.assertRaises(r.ExpenseRuleError):
                r.expense_date(value, date(2026,12,31))


if __name__ == "__main__":
    unittest.main()
