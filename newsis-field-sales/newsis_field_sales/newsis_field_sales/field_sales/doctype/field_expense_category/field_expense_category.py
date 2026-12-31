from frappe.model.document import Document
from newsis_field_sales.expense_rules import parse_policy, ExpenseRuleError
import frappe


class FieldExpenseCategory(Document):
    def validate(self):
        try:
            parse_policy(self.as_dict())
        except ExpenseRuleError as exc:
            raise frappe.ValidationError(str(exc)) from None
