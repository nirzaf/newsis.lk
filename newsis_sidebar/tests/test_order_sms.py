"""Test the private Medusa consumer with synthetic orders and no provider calls."""

import importlib
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch


class WebsiteOrderConfirmation(unittest.TestCase):
    def test_first_validated_order_only(self):
        sales = Mock()
        frappe = Mock()
        frappe.get_installed_apps.return_value = ["newsis_field_sales"]
        imports = {
            "frappe": frappe,
            "frappe.utils": Mock(),
            "erpnext.selling.doctype.sales_order.sales_order": Mock(),
            "erpnext.controllers.sales_and_purchase_return": Mock(),
            "newsis_field_sales.customer_sms": sales,
            "newsis_field_sales": SimpleNamespace(customer_sms=sales),
        }
        with patch.dict(sys.modules, imports):
            commerce = importlib.import_module("newsis_sidebar.newsis_sidebar.commerce")
            order = dict(
                id="order_test",
                display_id=81,
                customer_id="buyer",
                email="shop@example.invalid",
                currency_code="lkr",
                status="pending",
                total=220,
                shipping_address={"phone": "0770000000"},
                items=[dict(id="line", quantity=2, variant_sku="item")],
            )
            so = SimpleNamespace(
                docstatus=1,
                po_no=order["id"],
                grand_total=220,
                items=[SimpleNamespace(name="detail", item_code="item", qty=2)],
            )
            with (
                patch.object(commerce, "lookup", return_value=None) as lookup,
                patch.object(commerce, "website_party"),
                patch.object(commerce, "new_sale", return_value=so),
                patch.object(commerce, "record"),
                patch.object(commerce, "movements") as movements,
            ):
                commerce.sync_order(order | dict(is_draft_order=True), [])
                commerce.sync_order(order | dict(status="canceled"), [])
                with self.assertRaises(ValueError):
                    commerce.sync_order(order | dict(total=450), [])
                movements.side_effect = ValueError("Stock conflict")
                with self.assertRaises(ValueError):
                    commerce.sync_order(order, [])
                sales.website_order.assert_not_called()
                movements.side_effect = None
                commerce.sync_order(order, [])
                lookup.return_value = SimpleNamespace(
                    target="SO",
                    kind="Order",
                    order_id=order["id"],
                    source_id=order["id"],
                    target_type="Sales Order",
                    details='{"lines":{"line":"detail"}}',
                )
                frappe.get_doc.return_value = so
                commerce.sync_order(order, [])
                sales.website_order.assert_called_once_with(so, "0770000000", 81)
