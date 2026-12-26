"""Build separate snapshots for the storefront and Field Sales deployment roots."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
shop = root / "apps/storefront/src/lib/constants"
field = root / "newsis-field-sales/newsis_field_sales/newsis_field_sales"
source = Path(sys.argv[1])


def read(name):
    return json.loads((source / (name + ".json")).read_text(encoding="utf-8-sig"))


def normalized(name):
    return re.sub(r"[\s.'-]+", "", name.lower())


postal = json.loads((shop / "lk-cities.json").read_text())
provinces = {p["id"]: p["name_en"] for p in read("provinces")}
districts = {d["id"]: d for d in read("districts")}
assert len(provinces) == 9 and len(districts) == 25
assert set(postal) == {d["name_en"] for d in districts.values()}
extra = {
    d["name_en"]: {"province": provinces[d["province_id"]], "towns": []}
    for d in districts.values()
}
codes = {row[1] for rows in postal.values() for row in rows}
known = {normalized(key) for rows in postal.values() for row in rows for key in row}
# Prefer the verified postal mapping over stale codes or conflicting districts.
# A supplementary place is searchable, but does not imply a verified postcode.
for city in read("cities"):
    district = districts[city["district_id"]]["name_en"]
    name = " ".join(city["name_en"].split())
    if not name or name == "NULL" or city["postcode"] in codes or normalized(name) in known:
        continue
    extra[district]["towns"].append(name)

directory = {}
for district, data in extra.items():
    data["towns"] = sorted(set(data["towns"]), key=str.lower)
    rows = postal[district] + [[name, ""] for name in data["towns"]]
    directory[district] = dict(province=data["province"], cities=sorted(rows, key=lambda row: row[0].lower()))

for path, data in [(shop / "lk-extra.json", extra), (field / "locations.json", directory)]:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
