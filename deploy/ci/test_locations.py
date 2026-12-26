"""The shop and the separate Field Sales build must ship the same location data."""
import json
import unittest
from pathlib import Path


class LocationTest(unittest.TestCase):
    def test_deployment_snapshots(self):
        root = Path(__file__).resolve().parents[2]
        shop = root / "apps/storefront/src/lib/constants"
        field = root / "newsis-field-sales/newsis_field_sales/newsis_field_sales"
        postal = json.loads((shop / "lk-cities.json").read_text())
        extra = json.loads((shop / "lk-extra.json").read_text())
        directory = json.loads((field / "locations.json").read_text())
        self.assertEqual(set(postal), set(extra))
        self.assertEqual(set(postal), set(directory))
        self.assertEqual(len(directory), 25)
        for district, data in directory.items():
            self.assertEqual(data["province"], extra[district]["province"])
            rows = postal[district] + [[name, ""] for name in extra[district]["towns"]]
            self.assertCountEqual(data["cities"], rows, district)
            self.assertEqual(len({row[0].lower() for row in rows}), len(rows), district)
