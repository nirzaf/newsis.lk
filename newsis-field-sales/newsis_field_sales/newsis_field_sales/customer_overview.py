"""Read the original outlet evidence without copying it onto Customer."""

import base64

import frappe

from .access import text
from .customer_scope import require_field_customer

STOP = "Field Route Stop"


@frappe.whitelist(methods=["POST"])
def outlet(customer: str):
    """Only return evidence the Desk user can read for this customer."""
    frappe.has_permission(STOP, "read", throw=True)
    shop = frappe.get_doc("Customer", text(customer), check_permission="read")
    require_field_customer(shop.name)
    stops = frappe.get_list(
        STOP,
        filters={"customer": shop.name},
        fields=["name", "lat", "lng"],
        order_by="creation asc, name asc",
        limit=0,
    )
    if not stops:
        return {}

    # A shared route can copy the coordinates without the registration photo.
    # Keep the original photo paired with its stop, never a visit or a selfie.
    names = [s.name for s in stops]
    files = frappe.get_all(
        "File",
        filters={
            "attached_to_doctype": STOP,
            "attached_to_name": ["in", names],
            "file_name": ["in", [f"shop-{name}.jpg" for name in names]],
            "is_private": 1,
        },
        fields=["name", "attached_to_name", "file_name"],
    )
    photos = {
        f.attached_to_name: f.name
        for f in files
        if f.file_name == f"shop-{f.attached_to_name}.jpg"
    }
    for stop in sorted(stops, key=lambda s: s.name not in photos):
        result = {}
        # The retention job clears a captured point to (0, 0).
        lat, lng = stop.lat, stop.lng
        if (
            lat is not None
            and lng is not None
            and (lat or lng)
            and abs(lat) <= 90
            and abs(lng) <= 180
        ):
            result["location"] = [lat, lng]
        if stop.name in photos:
            try:
                file = frappe.get_doc("File", photos[stop.name])
                if file.has_permission("read"):
                    content = file.get_content()
                    if isinstance(content, bytes) and content.startswith(b"\xff\xd8"):
                        result["photo"] = (
                            "data:image/jpeg;base64,"
                            + base64.b64encode(content).decode()
                        )
            except (FileNotFoundError, frappe.DoesNotExistError):
                # A missing or expired image must not hide a remaining GPS fix.
                pass
        if result:
            return result
    return {}
