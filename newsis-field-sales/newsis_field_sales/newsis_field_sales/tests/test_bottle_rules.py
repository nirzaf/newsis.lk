"""Bottle return arithmetic. Pure unit tests: no site, no Frappe import.

Run anywhere with: python3 -m unittest newsis_field_sales.tests.test_bottle_rules
"""

import unittest

from newsis_field_sales import bottle_rules as rules

TYPES = {
    "PKG-BTL-005": dict(baseValue=200),
    "PKG-BTL-100": dict(baseValue=1200),
    "PKG-BTL-200": dict(baseValue=1800),
}


def row(sku, qty, value=None, base=None, **extra):
    master = TYPES[sku]["baseValue"]
    return dict(sku=sku, qty=qty, baseValue=master if base is None else base,
                value=master if value is None else value, **extra)


class ReturnCredit(unittest.TestCase):
    def test_multiple_sizes_are_recorded_separately(self):
        """Acceptance 1: each size and quantity is kept on its own row."""
        lines, credit = rules.parse_returns(
            [row("PKG-BTL-005", 10), row("PKG-BTL-100", 4), row("PKG-BTL-200", 1)], TYPES, 100_000
        )
        self.assertEqual([(l["sku"], l["qty"]) for l in lines],
                         [("PKG-BTL-005", 10), ("PKG-BTL-100", 4), ("PKG-BTL-200", 1)])
        self.assertEqual([l["credit"] for l in lines], [2000, 4800, 1800])
        self.assertEqual(credit, 8600)

    def test_edited_value_applies_to_this_transaction_only(self):
        """Acceptance 2: the edited value drives the credit and the master stays unchanged."""
        before = dict(TYPES["PKG-BTL-100"])
        lines, credit = rules.parse_returns(
            [row("PKG-BTL-100", 5, value=1000, reason="Scratched labels")], TYPES, 50_000
        )
        self.assertEqual(credit, 5000)
        self.assertEqual(lines[0]["baseValue"], 1200)
        self.assertEqual(lines[0]["masterValue"], 1200)
        self.assertEqual(lines[0]["value"], 1000)
        self.assertEqual(lines[0]["difference"], -200)
        self.assertEqual(lines[0]["reason"], "Scratched labels")
        self.assertEqual(TYPES["PKG-BTL-100"], before)

    def test_offline_base_value_is_kept_beside_the_master(self):
        lines, _ = rules.parse_returns([row("PKG-BTL-100", 1, value=1100, base=1000)], TYPES, 5000)
        self.assertEqual((lines[0]["baseValue"], lines[0]["masterValue"], lines[0]["difference"]), (1000, 1200, 100))

    def test_zero_value_is_allowed_and_negative_is_not(self):
        lines, credit = rules.parse_returns([row("PKG-BTL-005", 3, value=0)], TYPES, 1)
        self.assertEqual(credit, 0)
        with self.assertRaises(rules.BottleRuleError):
            rules.parse_returns([row("PKG-BTL-005", 3, value=-1)], TYPES, 1000)

    def test_invoice_summary(self):
        self.assertEqual(rules.summary(45_000, 8600), dict(gross=45_000, bottleCredit=8600, net=36_400))
        with self.assertRaises(rules.BottleRuleError):
            rules.summary(1000, 1001)

    def test_rejects_bad_rows(self):
        bad = [
            [],
            [row("PKG-BTL-005", 1), row("PKG-BTL-005", 2)],
            [dict(sku="PKG-BTL-999", qty=1, baseValue=1, value=1)],
            [row("PKG-BTL-005", 0)],
            [row("PKG-BTL-005", 1.5)],
            [row("PKG-BTL-005", True)],
            [row("PKG-BTL-005", 1, value="200")],
            [dict(row("PKG-BTL-005", 1), price=1)],
            [row("PKG-BTL-005", 1, reason="x" * 141)],
            [row("PKG-BTL-005", 1, value=rules.MAX_VALUE + 1)],
        ]
        for rows in bad:
            with self.subTest(rows=rows), self.assertRaises(rules.BottleRuleError):
                rules.parse_returns(rows, TYPES, 1_000_000)

    def test_credit_never_exceeds_invoice(self):
        with self.assertRaises(rules.BottleRuleError):
            rules.parse_returns([row("PKG-BTL-200", 10)], TYPES, 17_999)
        _, credit = rules.parse_returns([row("PKG-BTL-200", 10)], TYPES, 18_000)
        self.assertEqual(credit, 18_000)


class TransferAndReceipt(unittest.TestCase):
    def test_dispatch_needs_vehicle_stock(self):
        counts = rules.dispatch_lines([dict(sku="PKG-BTL-100", qty=4)], TYPES, {"PKG-BTL-100": 4})
        self.assertEqual(counts, {"PKG-BTL-100": 4})
        with self.assertRaises(rules.BottleRuleError):
            rules.dispatch_lines([dict(sku="PKG-BTL-100", qty=5)], TYPES, {"PKG-BTL-100": 4})
        with self.assertRaises(rules.BottleRuleError):
            rules.dispatch_lines([dict(sku="PKG-BTL-100", qty=1, value=3)], TYPES, {"PKG-BTL-100": 4})

    def test_short_receipt_records_accepted_and_shortage(self):
        """Acceptance 6: only the counted quantity is accepted and the shortage is kept."""
        rows = rules.receipt({"PKG-BTL-100": 10, "PKG-BTL-005": 5},
                             {"PKG-BTL-100": 8, "PKG-BTL-005": 5}, set(TYPES))
        self.assertEqual(rows["PKG-BTL-100"], dict(sent=10, received=8, accepted=8, shortage=2, excess=0))
        self.assertEqual(rows["PKG-BTL-005"], dict(sent=5, received=5, accepted=5, shortage=0, excess=0))

    def test_excess_and_unsent_size(self):
        rows = rules.receipt({"PKG-BTL-100": 2}, {"PKG-BTL-100": 3, "PKG-BTL-200": 1}, set(TYPES))
        self.assertEqual(rows["PKG-BTL-100"]["excess"], 1)
        self.assertEqual(rows["PKG-BTL-200"], dict(sent=0, received=1, accepted=0, shortage=0, excess=1))

    def test_every_sent_size_must_be_counted(self):
        with self.assertRaises(rules.BottleRuleError):
            rules.receipt({"PKG-BTL-100": 2, "PKG-BTL-005": 1}, {"PKG-BTL-100": 2}, set(TYPES))

    def test_zero_count_is_a_full_shortage(self):
        rows = rules.receipt({"PKG-BTL-100": 2}, {"PKG-BTL-100": 0}, set(TYPES))
        self.assertEqual(rows["PKG-BTL-100"]["shortage"], 2)


class Inspection(unittest.TestCase):
    def test_split_within_awaiting_balance(self):
        rows = rules.inspection({"PKG-BTL-100": 10}, {"PKG-BTL-100": dict(approved=7, rejected=2)}, set(TYPES))
        self.assertEqual(rows, {"PKG-BTL-100": dict(approved=7, rejected=2)})
        with self.assertRaises(rules.BottleRuleError):
            rules.inspection({"PKG-BTL-100": 10}, {"PKG-BTL-100": dict(approved=9, rejected=2)}, set(TYPES))
        with self.assertRaises(rules.BottleRuleError):
            rules.inspection({"PKG-BTL-100": 10}, {"PKG-BTL-100": dict(approved=0, rejected=0)}, set(TYPES))

    def test_uninspected_bottles_cannot_be_issued(self):
        """Acceptance 7: issuing from a vehicle, transit or awaiting-inspection store is blocked."""
        controlled = {"EMPTIES", "TRANSIT", "AWAITING"}
        codes = set(TYPES)
        for purpose in ("Material Transfer for Manufacture", "Manufacture", "Material Issue", "Material Transfer"):
            self.assertEqual(
                rules.blocked_issues(purpose, [("PKG-BTL-100", "AWAITING")], codes, controlled),
                [("PKG-BTL-100", "AWAITING")],
            )
        self.assertEqual(rules.blocked_issues("Manufacture", [("PKG-BTL-100", "BOTTLE STORE")], codes, controlled), [])
        self.assertEqual(rules.blocked_issues("Manufacture", [("OTHER", "AWAITING")], codes, controlled), [])
        self.assertEqual(rules.blocked_issues("Material Receipt", [("PKG-BTL-100", None)], codes, controlled), [])


class Reversal(unittest.TestCase):
    def test_reverses_once(self):
        """Acceptance 8 (rule part): a reversed return is never reversed again."""
        self.assertTrue(rules.reversal_allowed("Posted"))
        self.assertFalse(rules.reversal_allowed("Reversed"))
        with self.assertRaises(rules.BottleRuleError):
            rules.reversal_allowed("Draft")


if __name__ == "__main__":
    unittest.main()
