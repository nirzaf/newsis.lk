"""Build a reviewed, source-bound plan. Never treat a changed sheet as approved."""

import argparse
import hashlib
import json
import re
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

# These existing variants have no confirmed workbook match. Never reuse held numbers.
EXTRA_VARIANTS = {
    "N061": ("NEWSIS-AFTER-SHAVE-350ML", "Newsis After Shave Lotion - 350ml"),
    "N062": (
        "NEWSIS-ALOE-SHAMPOO-40ML",
        "Newsis Aloe Vera Shampoo + Conditioner - 40ml",
    ),
    "N063": (
        "NEWSIS-ALOE-SHAMPOO-80ML",
        "Newsis Aloe Vera Shampoo + Conditioner - 80ml",
    ),
    "N064": ("NEWSIS-BAYRUM-350ML", "Newsis Bayrum Hair Massage Tonic - 350ml"),
    "N065": ("NEWSIS-GOLD-SCRUB-500ML", "Newsis Gold Facial Scrub - 500ml"),
    "N066": ("NEWSIS-HAIR-POWDER-5G", "Newsis Hair Styling Powder - 5g"),
    "N067": ("NEWSIS-HAIR-WAX-140G", "Newsis Hair Wax Power & Spikes - 140g"),
    "N068": ("NEWSIS-ICE-COOL-350ML", "Newsis Ice Cool Hair Massage Tonic - 350ml"),
    "N069": ("NEWSIS-OLIEN-COOL-100ML", "Newsis Olien Cool Hair Oil - 100ml"),
    "N070": ("NEWSIS-ROSE-TONIC-350ML", "Newsis Rose Hair Massage Tonic - 350ml"),
    "N071": ("NEWSIS-SHAVING-GEL-EARTH-1L", "Newsis Shaving Gel Earth - 1L"),
    "N072": ("NEWSIS-SHAVING-GEL-EARTH-300ML", "Newsis Shaving Gel Earth - 300ml"),
    "N073": ("NEWSIS-SHAVING-GEL-EARTH-500ML", "Newsis Shaving Gel Earth - 500ml"),
    "N074": ("NEWSIS-SHAVING-GEL-JUPITER-1L", "Newsis Shaving Gel Jupiter - 1L"),
    "N075": ("NEWSIS-SHAVING-GEL-JUPITER-300ML", "Newsis Shaving Gel Jupiter - 300ml"),
    "N076": ("NEWSIS-SHAVING-GEL-JUPITER-500ML", "Newsis Shaving Gel Jupiter - 500ml"),
    "N077": ("NEWSIS-TALC-200G", "Newsis Jasmine Perfumed Talc - 200g"),
    "N078": ("NEWSIS-TONICO-350ML", "Newsis Tonico Hair Massage Tonic - 350ml"),
    "N079": ("NEWSIS-ULUHAL-350ML", "Newsis Uluhal Massage Tonic - 350ml"),
}


def plan(folder, *, existing=False):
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
            code = f"{prefix[0]}{n:03}"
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
            commerce = action == "rename"
            source = "NEWSIS-" + old if old else None
            if existing and action in ("create", "rename"):
                source = f"{prefix}-{n:03}"
                action = "rename"
            seen.setdefault(key, code)
            rows.append(
                dict(
                    row=row,
                    code=code,
                    title=title,
                    action=action,
                    old=source,
                    commerce=commerce,
                    reason=reason,
                )
            )
    for code, (old, title) in EXTRA_VARIANTS.items():
        rows.append(
            dict(code=code, old=old, title=title, action="rename", commerce=True)
        )
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument(
        "--existing",
        action="store_true",
        help="Rename the previously imported catalogue without creating items",
    )
    args = parser.parse_args()
    print(
        json.dumps(
            plan(args.folder, existing=args.existing), ensure_ascii=False, indent=2
        )
    )
