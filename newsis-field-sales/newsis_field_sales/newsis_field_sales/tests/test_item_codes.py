"""Synthetic Item rename coverage, runnable without a site."""

import json
import sys
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

from newsis_field_sales import item_codes


class TestItemCodes(unittest.TestCase):
    def setUp(self):
        self.names = {"N0028", "T0011", "T012", "T0012", "N0999"}
        self.opening = None
        self.ctx = SimpleNamespace(user="rep", device="phone", warehouse="van")

        def get_all(doctype, filters, pluck):
            self.assertEqual((doctype, pluck), ("Item", "name"))
            return self.names.intersection(filters["name"][1])

        def get_value(doctype, filters, field):
            self.assertEqual((doctype, field), ("Field Sales Session", "opening"))
            self.assertEqual(
                filters,
                dict(
                    active_agent="rep",
                    agent="rep",
                    state="Open",
                    device="phone",
                    warehouse="van",
                    active_vehicle="van",
                ),
            )
            return self.opening

        def require(condition, message):
            if not condition:
                raise ValueError(message)

        self.enterContext(
            patch.dict(
                sys.modules,
                {
                    "frappe": SimpleNamespace(
                        get_all=get_all, db=SimpleNamespace(get_value=get_value)
                    ),
                    "newsis_field_sales.access": SimpleNamespace(require=require),
                },
            )
        )

    def test_gate_and_shape(self):
        codes = [
            "N028",
            "T011",
            "T012",
            "T099",
            "N999",
            "X028",
            "n028",
            "N٢٢٢",
            "N0028",
            "N28",
        ]
        self.assertEqual(
            item_codes.aliases(codes),
            {"N028": "N0028", "T011": "T0011", "N999": "N0999"},
        )
        self.names.add("N028")
        self.assertEqual(item_codes.aliases(["N028", "N0028"]), {})

    def test_preserve_event_and_line_validation(self):
        payload = dict(
            lines=[dict(sku="N028", qty=2), dict(sku="N0028", qty=1)],
            sku="T011",
            additionalItems=[dict(sku="N028")],
            customerId="N028",
        )
        original = deepcopy(payload)
        result = item_codes.normalize(payload)
        self.assertEqual(payload, original)
        self.assertEqual(
            result["lines"], [dict(sku="N0028", qty=2), dict(sku="N0028", qty=1)]
        )
        self.assertEqual(result["sku"], "T0011")
        self.assertEqual(result["customerId"], "N028")
        self.assertEqual(result["additionalItems"], [dict(sku="N0028")])
        self.assertEqual(item_codes.normalize(result), result)

    def test_approved_basket_only_equates_the_renamed_sku(self):
        approved = dict(lines=[dict(sku="T011", qty=2, price=99)], total=198)
        current = dict(lines=[dict(sku="T0011", qty=2, price=99)], total=198)
        self.assertEqual(item_codes.normalize(approved), current)
        current["lines"][0]["qty"] = 3
        self.assertNotEqual(item_codes.normalize(approved), current)

    def test_cached_counts_and_collision(self):
        self.assertEqual(
            item_codes.normalize(dict(stock={"N028": 0, "T011": 5})),
            dict(stock={"N0028": 0, "T0011": 5}),
        )
        for key in ("stock", "variance"):
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                item_codes.normalize({key: {"T011": 1, "T0011": 2}})

    def test_opening_selects_wire_keys_until_close(self):
        sample = dict(
            products=[dict(sku="N0028")],
            customers=[dict(saleReviews=[dict(lines=[dict(sku="N028")])])],
            invoices=[
                dict(lines=[dict(sku="T0011")], returned={"free:T0011": 2, "N0028": 1})
            ],
            policy=dict(
                depot=dict(available={"N0028": 3}),
                returnStock=dict(changes=[dict(sku="T0011")]),
                pendingReturns=[dict(sku="T011")],
            ),
        )
        for opening, legacy in [
            ({"N028": 0}, True),
            (None, False),
            ({"T012": 3}, False),
            ({"N0028": 3}, False),
        ]:
            self.opening = json.dumps(opening) if opening else None
            result = deepcopy(sample)
            item_codes.bootstrap(self.ctx, result)
            n, t = ("N028", "T011") if legacy else ("N0028", "T0011")
            self.assertEqual(result["products"][0]["sku"], n)
            self.assertEqual(
                result["customers"][0]["saleReviews"][0]["lines"][0]["sku"], n
            )
            self.assertEqual(result["invoices"][0]["lines"][0]["sku"], t)
            self.assertEqual(result["invoices"][0]["returned"], {"free:" + t: 2, n: 1})
            self.assertEqual(result["policy"]["depot"]["available"], {n: 3})
            self.assertEqual(result["policy"]["returnStock"]["changes"][0]["sku"], t)
            self.assertEqual(result["policy"]["pendingReturns"][0]["sku"], t)
