"""Run from the repo root with python3 -B -m unittest discover -s newsis_sidebar/tests -p test_pack_units.py."""

import unittest

from newsis_sidebar.newsis_sidebar.pack_units import contents


class PackTests(unittest.TestCase):
    def test_sizes(self):
        for label, expected in {
            "Hair oil - 100ml": (100, "Ml"),
            "Clorex 4L": (4000, "Ml"),
            "Hair powder - 5g": (0.005, "Kg"),
            "Cotton 500 g": (0.5, "Kg"),
            "Talc 1.5 Kg": (1.5, "Kg"),
            "Bellose Developer 12%": (0, ""),
            "Clip No 1": (0, ""),
            "Single Pcs Sponge": (0, ""),
        }.items():
            with self.subTest(label=label):
                self.assertEqual(contents(label), expected)

    def test_ambiguous(self):
        for label in ["Twin 100ml + 50ml", "Set 2 x 50ml", "Bottle 0ml", "Powder 0.1g"]:
            with self.subTest(label=label), self.assertRaises(ValueError):
                contents(label)
