from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from .erp import require

PRICE_FIELDS = (
    "name item_code uom currency price_list_rate valid_from valid_upto packing_unit modified"
)
STOCK_FIELDS = "item_code warehouse stock_uom actual_qty reserved_qty projected_qty"


def cents(value):
    amount = Decimal(str(value)) * 100
    require(amount.is_finite() and amount == int(amount), "unsupported_price_precision")
    return int(amount)


def company(erp):
    rows = erp.rows("Company", "name", {"abbr": "NCH"}, 2)
    require(len(rows) == 1, "company_unavailable")
    return rows[0]["name"]


def prices(erp, sku, limit=20, offset=0):
    filters = {
        "item_code": sku,
        "price_list": "RETAIL",
        "currency": "LKR",
        "selling": 1,
        "customer": ["is", "not set"],
        "supplier": ["is", "not set"],
        "batch_no": ["is", "not set"],
    }
    return erp.rows("Item Price", PRICE_FIELDS, filters, limit, offset)


def read(erp, name, args):
    page = (args.get("limit", 20), args.get("offset", 0))
    if name == "list_products":
        filters = {"disabled": 0}
        if "sku" in args:
            filters["item_code"] = args["sku"]
        if "prefix" in args:
            filters["item_name"] = ["like", args["prefix"] + "%"]
        rows = erp.rows(
            "Item",
            "item_code item_name item_group stock_uom is_sales_item is_stock_item has_batch_no has_serial_no image",
            filters,
            *page,
        )
        for row in rows:
            row["has_image"] = bool(row.pop("image"))
        return rows
    if name == "retail_prices":
        rows = prices(erp, args["sku"], *page)
        for row in rows:
            row["price_cents"] = cents(row.pop("price_list_rate"))
        return rows
    if name == "stock_balances":
        filters = {}
        if "warehouse" in args:
            filters["warehouse"] = args["warehouse"]
        if "sku" in args:
            filters["item_code"] = args["sku"]
        return erp.rows("Bin", STOCK_FIELDS, filters, *page)
    if name == "list_warehouses":
        return erp.rows(
            "Warehouse",
            "name warehouse_type",
            {"disabled": 0, "is_group": 0, "company": company(erp)},
            *page,
        )
    if name == "find_customers":
        return erp.rows(
            "Customer",
            "name customer_name customer_group territory",
            {"disabled": 0, "customer_name": ["like", args["prefix"] + "%"]},
            *page,
        )
    require(name == "user_access")
    doc = erp.get("User", args["email"])
    return {
        "enabled": bool(doc["enabled"]),
        "user_type": doc["user_type"],
        "roles": sorted(entry["role"] for entry in doc["roles"]),
    }


def snapshot(erp, args):
    """No user-supplied document IDs or rates are trusted without rereading ERP."""
    sku = args["sku"]
    rows = erp.rows(
        "Item",
        "item_code disabled stock_uom is_stock_item is_sales_item has_batch_no has_serial_no modified",
        {"item_code": sku},
        2,
    )
    require(
        len(rows) == 1
        and rows[0]["item_code"] == sku
        and rows[0]["disabled"] == 0
        and rows[0]["stock_uom"] == "Pcs",
        "active_pcs_item_required",
    )
    item = rows[0]
    base = {"args": args, "item_version": item["modified"]}
    if "new_cents" in args:
        today = datetime.now(ZoneInfo("Asia/Colombo")).date().isoformat()
        records = prices(erp, sku, 50)
        require(len(records) < 50 and item["is_sales_item"] == 1, "check_price_in_desk")
        active = [
            p
            for p in records
            if p["uom"] == "Pcs"
            and p["packing_unit"] in (0, 1, None)
            and (not p["valid_from"] or p["valid_from"] <= today)
            and (not p["valid_upto"] or p["valid_upto"] >= today)
        ]
        require(len(active) == 1, "one_active_retail_price_required")
        p = active[0]
        require(
            cents(p["price_list_rate"]) == args["expected_cents"] != args["new_cents"],
            "price_changed_or_unchanged_target",
        )
        return base | {"record": p["name"], "version": p["modified"]}
    require(
        item["is_stock_item"] == 1 and item["has_batch_no"] == item["has_serial_no"] == 0,
        "use_erp_for_serial_or_batch",
    )
    owner = company(erp)
    warehouse = args["warehouse"]
    require(
        erp.rows(
            "Warehouse",
            "name",
            {"name": warehouse, "company": owner, "is_group": 0, "disabled": 0},
            1,
        )
        == [{"name": warehouse}],
        "warehouse_unavailable",
    )
    bins = erp.rows(
        "Bin",
        "name modified actual_qty stock_uom valuation_rate",
        {"item_code": sku, "warehouse": warehouse},
        2,
    )
    require(len(bins) == 1 and bins[0]["stock_uom"] == "Pcs", "existing_bin_required")
    row = bins[0]
    require(row["actual_qty"] == args["expected_qty"] != args["counted_qty"], "check_current_count")
    require(
        row["valuation_rate"] is not None and row["valuation_rate"] >= 0, "check_valuation_in_desk"
    )
    return base | {
        "record": row["name"],
        "version": row["modified"],
        "company": owner,
        "valuation": row["valuation_rate"],
    }


def apply(erp, snap):
    args = snap["args"]
    if "new_cents" in args:
        price = erp.get("Item Price", snap["record"])
        require(
            price["modified"] == snap["version"]
            and price["item_code"] == args["sku"]
            and price["price_list"] == "RETAIL"
            and price["currency"] == "LKR"
            and price["uom"] == "Pcs"
            and price["selling"] == 1
            and not price.get("customer")
            and not price.get("supplier")
            and not price.get("batch_no")
            and cents(price["price_list_rate"]) == args["expected_cents"],
            "stale_price",
        )
        # Save the original modified timestamp for Frappe's optimistic locking.
        price["price_list_rate"] = args["new_cents"] / 100
        saved = erp.save_price(price)
        require(
            saved["name"] == snap["record"]
            and cents(saved["price_list_rate"]) == args["new_cents"],
            "check_price_in_desk",
        )
    else:
        # No submit endpoint, no zero-valuation override, and no approval fields.
        line = {
            "item_code": args["sku"],
            "warehouse": args["warehouse"],
            "qty": args["counted_qty"],
            "valuation_rate": snap["valuation"],
        }
        saved = erp.insert(
            {
                "doctype": "Stock Reconciliation",
                "docstatus": 0,
                "purpose": "Stock Reconciliation",
                "company": snap["company"],
                "items": [line],
            }
        )
        require(
            saved["docstatus"] == 0
            and len(saved["items"]) == 1
            and all(saved["items"][0].get(k) == v for k, v in line.items()),
            "check_draft_in_desk",
        )
    return saved["name"]
