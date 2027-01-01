import json
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from newsis_sidebar.newsis_sidebar.fiscal import (
    END, FISCAL, LAST, PREV, START, FiscalQuery, fiscal_config, fiscal_operations,
)


class FiscalTests(unittest.TestCase):
    def test_comparisons_and_calendar_rollover(self):
        ops = [{"expression": f"posting_date.between({START}, today())"},
               {"expression": f"posting_date.between({PREV}, date_sub(today(), 1, 'year'))"}]
        current, previous = fiscal_operations("accounts-revenue-gross-margin-by-month", ops)
        self.assertEqual(current["expression"], f"posting_date.between({FISCAL})")
        self.assertEqual(previous["expression"], f"posting_date.between({PREV}, date_sub({START}, 1, 'day'))")
        self.assertNotIn(LAST, str(ops))
        self.assertIn(END, str(ops))

    def test_month_spine_and_opening_balances(self):
        ops = [{"new_name": "period", "expression": {"expression": "period"}}, {"type": "join"}]
        fiscal_operations("stock-last-12-months", ops)
        self.assertIn("months_back - 1", str(ops[0]))
        self.assertIn("period >= " + START, str(ops[1]))
        self.assertEqual(ops[-1], {"type": "join"})
        self.assertEqual(fiscal_operations("stock-stock-ledger", []), [])

    def test_event_date_before_projection_and_chart_span(self):
        ops = fiscal_operations("recruitment-filled-requisitions", [{"type":"source"}, {"type":"select"}])
        self.assertIn("completed_on.between", str(ops[1]))
        config = fiscal_config("accounts-revenue", {"window": {"span": "fiscal year to date"}})
        self.assertEqual(config["window"]["span"], "current fiscal year")

    def test_standard_reader_only_and_no_mutation(self):
        class Builder:
            name = "recruitment-offers"
            workbook = "recruitment"
            operations = "[]"

            def get_builder(self):
                return json.loads(self.operations)

        class Query(FiscalQuery, Builder):
            pass

        query = Query()
        local = SimpleNamespace(form_dict={"cmd": "insights.api.view.get_chart_data"})
        frappe = SimpleNamespace(local=local, get_cached_value=lambda *_: 1)
        with patch.dict(sys.modules, frappe=frappe):
            self.assertIn("offer_date", str(query.get_builder()))
            self.assertEqual(query.operations, "[]")
            frappe.get_cached_value = lambda *_: 0
            self.assertEqual(query.get_builder(), [])
            frappe.get_cached_value = lambda *_: 1
            local.form_dict = {"cmd": "insights.api.workbook.save"}
            self.assertEqual(query.get_builder(), [])
