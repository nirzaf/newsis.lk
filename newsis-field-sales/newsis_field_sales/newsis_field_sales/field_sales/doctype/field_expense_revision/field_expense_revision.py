import frappe
from frappe.model.document import Document


class FieldExpenseRevision(Document):
    def validate(self):
        if not self.flags.get("newsis_expense_command"):
            raise frappe.PermissionError("Use the authorised expense workflow.")

    def on_trash(self):
        raise frappe.PermissionError("Expense audit records must be retained.")
