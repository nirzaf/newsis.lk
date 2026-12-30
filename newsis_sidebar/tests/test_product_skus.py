"""Offline checks for the catalogue and the ERPNext Item validation hook."""

import sys
import unittest
from types import SimpleNamespace as Obj
from unittest.mock import patch


def reject(message):
    raise ValueError(message)


frappe = Obj(whitelist=lambda **kw: lambda fn: fn, throw=reject, _=str)
with patch.dict(sys.modules, {
    "frappe": frappe,
    "frappe.utils": Obj(today=None),
    "frappe.model.naming": Obj(getseries=lambda prefix, digits: "0001"),
}):
    from newsis_sidebar.newsis_sidebar import catalogue, raw_material


def item(code, **fields):
    return Obj(**dict(dict(name=code, item_code=code, item_group="Trading", has_variants=0,
                           is_new=lambda: True), **fields))


def row(sku, size="Small"):
    return dict(sku=sku, size=size, price="12.50")


class ProductSkuTests(unittest.TestCase):
    def setUp(self):
        self.items = []

        def exists(doctype, filters):
            self.assertEqual(doctype, "Item")
            (field, (operator, codes)), = filters.items()
            self.assertEqual(operator, "in")
            return any(getattr(record, field) in codes for record in self.items)

        frappe.db = Obj(exists=exists)

    def validate(self, rows, existing=None):
        return catalogue.validate_rows(rows, {"sizes": ["Small", "Large"]}, existing or {})

    def test_new_codes(self):
        for sku in ("N0001", "N0028", "T0011", "T1000", "N9999"):
            with self.subTest(sku=sku):
                raw_material.validate_code(item(sku))
                self.assertIn(sku, self.validate([row(sku)]))
        for sku in ("N0000", "T0000", "N028", "T011", "t011", "N1", "T00011", "n0028"):
            with self.subTest(sku=sku):
                with self.assertRaises(ValueError):
                    raw_material.validate_code(item(sku))
                with self.assertRaises(ValueError):
                    self.validate([row(sku)])

    def test_collisions_by_id_or_item_code(self):
        for code in ("N028", "N0028"):
            for other in (item(code, item_code="OTHER"), item(code, name="OTHER")):
                self.items = [other]
                with self.assertRaises(ValueError):
                    self.validate([row("N0028")])
                with self.assertRaises(ValueError):
                    raw_material.validate_code(item("N0028"))
                self.validate([row("T0028"), row("N1028", "Large")])
        with self.assertRaises(ValueError):
            raw_material.validate_code(item("N0028", name="N028"))

    def test_unchanged_ids_on_edit(self):
        for code in ("N028", "T0011", "OTHER"):
            saved = item(code, is_new=lambda: False, attributes=[Obj(attribute_value="Small")])
            raw_material.validate_code(saved)
            self.items = [saved]
            existing = {code: (saved, None)}
            self.assertIn(code, self.validate([row(code), row("N1000", "Large")], existing))
            with self.assertRaises(ValueError):
                self.validate([row(code, "Large")], existing)
            with self.assertRaises(ValueError):
                self.validate([row(code), row("T012", "Large")], existing)

    def test_other_items_and_raw_materials(self):
        for code in ("NEWSIS-ROSE", "TRADE-FIXTURE", "X123"):
            raw_material.validate_code(item(code))
        raw_material.validate_code(item("N028", has_variants=1))
        doc = item("RM-AUTO", item_group="Raw Material", item_name="RM-AUTO", description="RM-AUTO")
        raw_material.assign_code(doc)
        self.assertEqual(doc.item_code, "RM-0001")
        doc.name = doc.item_code
        raw_material.validate_code(doc)
        with self.assertRaises(ValueError):
            raw_material.validate_code(item("RM-0001"))
