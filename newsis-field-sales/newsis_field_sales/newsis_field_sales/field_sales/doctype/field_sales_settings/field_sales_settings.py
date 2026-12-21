from newsis_field_sales.access import integer
from frappe.model.document import Document


class FieldSalesSettings(Document):
    def validate(self):
        integer(self.max_discount_bps or 0, 0, 10000)
