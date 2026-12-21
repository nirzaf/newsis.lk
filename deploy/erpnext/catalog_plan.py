"""Build a reviewed, source-bound plan. Never treat a changed sheet as approved."""

import hashlib
import json
import re
import sys
from pathlib import Path

import openpyxl

SHEETS = {
    "NEWSIS": (
        "NEWSIS Product 2026.xlsx",
        "985cd84f834bcdc5d86a1178de452e71da922c6830b45e44528cad7f3a8eac99",
    ),
    "TRADE": (
        "Buying and selling product.xlsx",
        "08b139ea18683c544cf6400407cb89e2f9da7d62a733a335e8e3a816e3388043",
    ),
}
MATCH = {
    37: "SOLID-NIVARAN-5ML",
    38: "SOLID-NIVARAN-10ML",
    39: "SOLID-NIVARAN-60ML",
    42: "MIXED-BERRY-500ML",
    45: "SAFE-HAIR-OIL-100ML",
    47: "CASTOR-OIL-100ML",
    58: "SHAVING-CREAM-LEMON-125ML",
    59: "SHAVING-CREAM-MINT-125ML",
}
HOLD = {
    "NEWSIS": {
        **dict.fromkeys(
            [1, 2, 3, 4, 5, 6, 12, 20, 24, 26, 46],
            "Confirm abbreviated product or parent",
        ),
        **dict.fromkeys([7, 8, 9, 10, 11], "Confirm cologne or tonic identity"),
        **dict.fromkeys(range(13, 19), "Confirm Original/Mint versus Earth/Jupiter"),
        **dict.fromkeys(
            [21, 40, 43, 44], "Confirm pack or formulation against existing item"
        ),
        49: "Confirm Lid wording",
        54: "Confirm sanitizer type",
    },
    "TRADE": {69: "Confirm developer strength", 51: "Confirm Roll Bush wording"},
}


def plan(folder):
    seen = {}
    rows = []
    for prefix, (name, digest) in SHEETS.items():
        path = folder / name
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Review changed file {name}")
        for row, (number, label) in enumerate(
            openpyxl.load_workbook(path, read_only=True).active.values, 1
        ):
            if not number and not label:
                continue
            n = int(number)
            if n != row - 1:
                raise ValueError(row)
            code = f"{prefix}-{n:03}"
            title = " ".join(label.split())
            key = re.sub(r"[-\s]+", "", title.casefold())
            old = MATCH.get(n) if prefix == "NEWSIS" else None
            reason = HOLD[prefix].get(n)
            if key in seen:
                action, reason = "duplicate", seen[key]
            elif reason:
                action = "hold"
            elif old:
                action = "rename"
            else:
                action = "create"
            seen.setdefault(key, code)
            rows.append(
                dict(
                    row=row,
                    code=code,
                    title=title,
                    action=action,
                    old="NEWSIS-" + old if old else None,
                    reason=reason,
                )
            )
    return rows


if __name__ == "__main__":
    print(json.dumps(plan(Path(sys.argv[1])), ensure_ascii=False, indent=2))
