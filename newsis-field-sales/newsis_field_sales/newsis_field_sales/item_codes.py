"""Translate Field Sales snapshots without changing signed or replayable events."""

import json
import re

LEGACY = re.compile(r"[NT][0-9]{3}")
PADDED = re.compile(r"[NT]0[0-9]{3}")


def aliases(codes, *, reverse=False):
    """Resolve both names together. A still-existing Item always owns its code."""
    import frappe

    pairs = {}
    for code in codes:
        if not isinstance(code, str):
            continue
        if LEGACY.fullmatch(code):
            pairs[code] = code[0] + "0" + code[1:]
        elif reverse and PADDED.fullmatch(code):
            pairs[code[0] + code[2:]] = code
    if not pairs:
        return {}
    names = set(
        frappe.get_all(
            "Item", filters={"name": ["in", [*pairs, *pairs.values()]]}, pluck="name"
        )
    )
    return {old: new for old, new in pairs.items() if new in names and old not in names}


def keyed(values, mapping=None):
    if not isinstance(values, dict):
        return values
    if mapping is None:
        mapping = aliases(values)
    result = {mapping.get(key, key): value for key, value in values.items()}
    if len(result) != len(values):
        from .access import require

        require(False, "Duplicate item code")
    return result


def normalize(data, mapping=None):
    """Copy only SKU-bearing fields. Keep repeated lines for existing validation."""
    rows = [data]
    for field in ("lines", "additionalItems"):
        if isinstance(data.get(field), list):
            rows.extend(row for row in data[field] if isinstance(row, dict))
    if mapping is None:
        mapping = aliases(row.get("sku") for row in rows)

    def translate(row):
        if (
            isinstance(row, dict)
            and isinstance(row.get("sku"), str)
            and row["sku"] in mapping
        ):
            return {**row, "sku": mapping[row["sku"]]}
        return row

    result = dict(translate(data))
    for field in ("lines", "additionalItems"):
        if isinstance(data.get(field), list):
            result[field] = [translate(row) for row in data[field]]
    for field in ("stock", "variance"):
        if field in data:
            result[field] = keyed(data[field])
    return result


def bootstrap(ctx, result):
    """Project the complete download into the open device's SKU space before hashing."""
    import frappe

    opening = frappe.db.get_value(
        "Field Sales Session",
        dict(
            active_agent=ctx.user,
            agent=ctx.user,
            device=ctx.device,
            state="Open",
            active_vehicle=ctx.warehouse,
            warehouse=ctx.warehouse,
        ),
        "opening",
    )
    keys = json.loads(opening) if opening else {}
    policy = result.get("policy", {})
    movement = policy.get("returnStock", {})
    depot = policy.get("depot", {})
    report = result.get("report", {})
    rows = list(result["products"])
    for invoice in result["invoices"]:
        rows.extend(invoice["lines"])
    for customer in result["customers"]:
        for review in customer.get("saleReviews", []):
            rows.extend(review.get("lines", []))
    rows.extend(policy.get("pendingReturns", []))
    for entry in policy.get("returnHistory", []):
        rows.extend(entry["items"])
    rows.extend(movement.get("changes", []))
    rows.extend(movement.get("transfers", []))
    for metric in report.get("metrics", []):
        rows.extend(metric["units"])
    targets = report.get("targets", [])
    codes = [row["sku"] for row in rows]
    for invoice in result["invoices"]:
        codes.extend(key.removeprefix("free:") for key in invoice.get("returned", {}))
    mapping = aliases(
        [
            *keys,
            *codes,
            *depot.get("available", {}),
            *(t.get("product") for t in targets),
        ],
        reverse=any(LEGACY.fullmatch(key) for key in keys),
    )
    if any(code in mapping for code in keys):
        mapping = {new: old for old, new in mapping.items()}
    for row in rows:
        row["sku"] = mapping.get(row["sku"], row["sku"])
    returned_codes = {
        **mapping,
        **{"free:" + k: "free:" + v for k, v in mapping.items()},
    }
    for invoice in result["invoices"]:
        if "returned" in invoice:
            invoice["returned"] = keyed(invoice["returned"], returned_codes)
    if "available" in depot:
        depot["available"] = keyed(depot["available"], mapping)
    for target in targets:
        if target.get("product") in mapping:
            target["product"] = mapping[target["product"]]
