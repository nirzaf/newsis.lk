from frappe.model.document import Document


class FieldPendingUpload(Document):
    """Transient encrypted queue, accessible only through authenticated recovery commands."""
