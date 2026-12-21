"""Check the reviewed numbering rules without writing to ERPNext or either workbook."""

from collections import Counter
from pathlib import Path
import sys

from catalog_plan import plan


def check(folder):
    fresh = plan(folder)
    migration = plan(folder, existing=True)
    assert [r["code"] for r in fresh] == [r["code"] for r in migration]
    assert Counter(r["action"] for r in migration) == {
        "rename": 119,
        "hold": 30,
        "duplicate": 2,
    }
    codes = {r["code"]: r for r in migration}
    assert len(codes) == len(migration) == 151
    assert set(codes) == {f"N{n:03}" for n in range(1, 80)} | {
        f"T{n:03}" for n in range(1, 73)
    }
    assert codes["N001"]["action"] == "hold"
    assert codes["N037"]["old"] == "NEWSIS-037"
    assert codes["T001"]["old"] == "TRADE-001"
    assert codes["N061"]["old"] == "NEWSIS-AFTER-SHAVE-350ML"
    assert codes["N079"]["old"] == "NEWSIS-ULUHAL-350ML"
    assert len({r["old"] for r in migration if r["action"] == "rename"}) == 119
    assert sum(r["commerce"] for r in migration) == 27
    for r in migration:
        if r["action"] == "rename":
            assert r["old"][0] == r["code"][0]
        if r["action"] == "duplicate":
            assert r["reason"] in codes
    print("119 unique renames, 27 linked variants and 32 reserved rows verified")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
