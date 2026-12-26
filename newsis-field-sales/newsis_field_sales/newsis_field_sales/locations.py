"""Shared Sri Lankan address directory for Desk and the offline field client."""

import json
import re
from functools import cache
from pathlib import Path

import frappe

from .access import consistent, require


@cache
def directory():
    return json.loads(
        Path(__file__).with_name("locations.json").read_text(encoding="utf8")
    )


@frappe.whitelist(methods=["GET"])
def address_options():
    if frappe.session.user == "Guest" or not (
        frappe.has_permission("Address", "write")
        or frappe.has_permission("Address", "create")
    ):
        raise frappe.PermissionError
    return directory()


def _key(name):
    return re.sub(r"[\s.'-]+", "", name.lower())


def validate(district, town, approved):
    """Accept custom approved towns only if the directory has no district for them."""
    require(isinstance(district, str) and district in directory(), "Choose a district")
    require(isinstance(town, str) and bool(town.strip()), "Choose a city")
    consistent(not approved or town in approved, "Refresh approved towns")
    current = directory()[district]
    if not approved:
        require(
            any(row[0] == town for row in current["cities"]),
            "Choose a city in the selected district",
        )
    else:
        key = _key(town)
        districts = {
            name
            for name, data in directory().items()
            for city, _, *aliases in data["cities"]
            if any(_key(value) == key for value in (city, *aliases))
        }
        require(
            not districts or district in districts,
            "Choose a city in the selected district",
        )
    return dict(county=district, state=current["province"])
