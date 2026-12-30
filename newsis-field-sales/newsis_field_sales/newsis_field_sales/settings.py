"""Site overrides and immutable Field Sales policy revisions. No generic config API."""

import json
import re
import unicodedata
import frappe
from . import item_codes

from .access import authorized, configuration, insert, integer, require, text
from .install import MANAGER

VERSION = "Field Policy Version"
# Suggestions only. Publication requires both policy authority and ERP Bank create permission.
SUGGESTED_BANKS = (
    "Bank of Ceylon",
    "People’s Bank",
    "Commercial Bank of Ceylon PLC",
    "Hatton National Bank PLC (HNB)",
    "Sampath Bank PLC",
    "National Development Bank PLC (NDB)",
    "Seylan Bank PLC",
    "DFCC Bank PLC",
    "Nations Trust Bank PLC",
    "Pan Asia Banking Corporation PLC",
    "Union Bank of Colombo PLC",
    "Cargills Bank PLC",
    "Regional Development Bank (RDB)",
    "State Mortgage & Investment Bank (SMIB)",
    "Sanasa Development Bank PLC",
    "Amana Bank PLC",
    "National Savings Bank (NSB)",
    "Housing Development Finance Corporation Bank (HDFC)",
)


def bank_key(name):
    name = unicodedata.normalize("NFKC", name).casefold()
    name = re.sub(r"\s*\([a-z]{2,5}\)$", "", name.strip())
    return "".join(c for c in name.replace("&", "and") if c.isalnum())


def missing_suggestions(master):
    keys = {bank_key(name) for name in master}
    return [name for name in SUGGESTED_BANKS if bank_key(name) not in keys]


def ensure_cheque_banks(selected, confirmed):
    master = frappe.get_all("Bank", pluck="name")
    missing = set(selected) - set(master)
    require(
        len({bank_key(name) for name in selected}) == len(selected)
        and missing <= set(missing_suggestions(master)),
        "Select distinct ERPNext banks or exact suggested names",
    )
    require(
        isinstance(confirmed, list) and all(isinstance(n, str) for n in confirmed)
        and set(confirmed) == missing and len(confirmed) == len(missing),
        "Bank master changed. Reload and review the banks to create.",
    )
    if missing and not frappe.has_permission("Bank", "create"):
        raise frappe.PermissionError(frappe._("Bank create permission required"))
    for name in sorted(missing):
        bank = frappe.get_doc(doctype="Bank", bank_name=name).insert()
        require(bank.name == name, "Unexpected ERPNext bank name")


DEFAULTS = dict(
    categories=[
        "Retailer",
        "Wholesaler",
        "Pharmacy",
        "Supermarket",
        "Distributor",
        "Other",
    ],
    channels=[],
    towns=[],
    identification=True,
    duplicateApproval=True,
    outletApproval=False,
    outcomes=["stock_available", "non_usable"],
    surveys=["Product availability", "Customer satisfaction", "Feedback"],
    displays=[
        "Product availability",
        "Shelf positioning",
        "Display condition",
        "Promotions",
        "Expiry dates",
    ],
    competitor=True,
    retentionDays=90,
    legalHold=False,
    immediateVehicleLoad=False,
    negativeStock=False,
    discountLimits={},
    freeLimits={},
    orders=True,
    specialOrders=False,
    defaultTransaction="invoice",
    creditSales=True,
    submitOrders=True,
    creditDays=30,
    checkoutMethods=["Bank", "Cheque"],
    splitPayments=True,
    advances=True,
    chequeBanks=["Bank of Ceylon"],
    chequeDays=120,
    chequeReminderDays=3,
    allowUnlinkedReturns=True,
    allowReturnRefunds=True,
    allowReplacements=True,
    expiredWarehouse="",
    monthlyTargets=[],
    reportRecipients=[],
    reportTime="07:00",
    share=True,
    printer="CX80B",
    paperWidth=80,
    copies=1,
    bankDetails="",
    offlineHours=12,
    offlineTransactionLimit=0,
    offlineCreditLimit=0,
    recovery=True,
    approvalRoles={},
    hrAttendance=True,
)
RANGES = {
    "offlineHours": (1, 12),
    "creditDays": (1, 365),
    "retentionDays": (1, 3650),
    "chequeDays": (0, 120),
    "chequeReminderDays": (0, 30),
    "paperWidth": (58, 240),
    "copies": (1, 3),
    "offlineTransactionLimit": (0, 99999999999),
    "offlineCreditLimit": (0, 99999999999),
}


def latest(lock=False):
    # The existing, permanent Role serialises the first revision as well.
    if lock:
        require(frappe.db.get_value("Role", MANAGER, "name", for_update=True))
    return frappe.db.get_value(
        VERSION,
        {},
        ["revision", "policy_values"],
        order_by="revision desc",
        as_dict=True,
        for_update=lock,
    )


def effective(row):
    original = frappe.conf.get("field_sales_mobile")
    result = {**DEFAULTS, **(original if isinstance(original, dict) else {})}
    if row:
        result.update(json.loads(row.policy_values))
    for field in ("discountLimits", "freeLimits"):
        result[field] = item_codes.keyed(result[field])
    targets = result.get("monthlyTargets", [])
    mapping = item_codes.aliases(t.get("product") for t in targets)
    if mapping:
        result["monthlyTargets"] = [
            {**t, "product": mapping[t["product"]]} if t.get("product") in mapping else t
            for t in targets
        ]
    result["version"] = row.revision if row else 0
    result["checkoutMethods"] = [
        m for m in ("Bank", "Cheque") if m in (result.get("checkoutMethods") or [])
    ]
    # Never reactivate the retired workflow from site config or an older revision.
    result["specialOrders"] = False
    result["negativeStock"] = False
    if result["orders"] is not True or result["defaultTransaction"] != "order":
        result["defaultTransaction"] = "invoice"
    result["cardEnabled"] = False
    result["qr"] = False
    for key, (lo, hi) in RANGES.items():
        v = result[key]
        result[key] = max(lo, min(v, hi)) if type(v) is int else DEFAULTS[key]
    return result


def public_settings(values):
    result = {k: values[k] for k in DEFAULTS}
    # An absent default must be explicitly selected before creating a Bank.
    if result["chequeBanks"] == ["Bank of Ceylon"] and not frappe.db.exists("Bank", "Bank of Ceylon"):
        result["chequeBanks"] = []
    return result


def validate(values):
    from .approvals import ROLES
    from .reporting import validate_report_settings

    require(
        isinstance(values, dict) and set(values) == set(DEFAULTS),
        "Unexpected business settings",
    )
    for key, default in DEFAULTS.items():
        value = values[key]
        require(type(value) is type(default), f"Invalid value for {key}")
        if key in RANGES:
            integer(value, *RANGES[key])
        if isinstance(value, str):
            require(text(value, 500, True) == value)
        if isinstance(value, list) and key != "monthlyTargets":
            require(
                len(value) <= 500
                and all(text(item) == item for item in value)
                and len(set(x.casefold() for x in value)) == len(value),
                f"Check {key} for duplicates",
            )
    require(set(values["checkoutMethods"]) <= {"Bank", "Cheque"}, "Cards are disabled")
    require(set(values["outcomes"]) <= {"stock_available", "non_usable"})
    require(values["printer"] in ("CX80B", "Epson LQ-310"))
    require(values["categories"], "At least one category is required")
    require(not values["negativeStock"], "Invoices require available vehicle stock")
    require(
        not values["specialOrders"], "Legacy orders cannot be enabled"
    )
    require(
        values["defaultTransaction"] in ("invoice", "order")
        and (values["orders"] or values["defaultTransaction"] == "invoice"),
        "Choose Sales Invoice as the default when Pre Orders are disabled",
    )
    require(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", values["reportTime"]))
    for key, maximum in (("discountLimits", 10000), ("freeLimits", 100000)):
        amounts = values[key]
        require(len(amounts) <= 2000)
        for sku, cap in amounts.items():
            require(text(sku) == sku)
            integer(cap, 0, maximum)
        if amounts:
            require(
                set(
                    frappe.get_all(
                        "Item",
                        filters={"name": ["in", list(amounts)], "disabled": 0},
                        pluck="name",
                    )
                )
                == set(amounts),
                "Unknown or disabled product",
            )
    for kind, roles in values["approvalRoles"].items():
        require(
            kind in ROLES
            and isinstance(roles, list)
            and roles
            and all(r in ROLES[kind] for r in roles),
            "Approval authority cannot exceed the permitted roles",
        )
    if values["expiredWarehouse"]:
        cfg = configuration()
        wh = values["expiredWarehouse"]
        require(
            wh not in (cfg.vehicle_one, cfg.vehicle_two, cfg.finished)
            and frappe.db.exists(
                "Warehouse", dict(name=wh, company=cfg.company, disabled=0, is_group=0)
            )
        )
    validate_report_settings(values)


@frappe.whitelist(methods=["GET"])
def business_settings():
    authorized(MANAGER)
    from .approvals import ROLES

    values = effective(latest())
    rows = frappe.get_all(
        VERSION,
        fields=[
            "revision",
            "previous_values",
            "policy_values",
            "effective_at",
            "changed_by",
            "reason",
        ],
        order_by="revision desc",
        limit=25,
    )
    master = frappe.get_all("Bank", pluck="name", order_by="name")
    history = []
    for row in rows:
        old = json.loads(row.previous_values)
        current = json.loads(row.policy_values)
        history.append(
            dict(
                version=row.revision,
                by=row.changed_by,
                at=str(row.effective_at),
                reason=row.reason,
                changes={
                    k: [old.get(k), v] for k, v in current.items() if old.get(k) != v
                },
            )
        )
    return dict(
        version=values["version"],
        values=public_settings(values),
        history=history,
        roles=ROLES,
        bankMaster=master,
        suggestedBanks=missing_suggestions(master),
        canCreateBank=bool(frappe.has_permission("Bank", "create")),
    )


@frappe.whitelist(methods=["POST"])
def save_business_settings(
    version: int, changes: dict, reason: str, createBanks: list | None = None
):
    user = authorized(MANAGER)
    require(
        isinstance(changes, dict)
        and changes
        and set(changes) <= set(DEFAULTS)
        and len(frappe.as_json(changes)) < 300000
    )
    previous = latest(True)
    merged = effective(previous)
    require(
        integer(version) == merged["version"], "Settings changed. Reload before saving."
    )
    old = public_settings(merged)
    if changes.get("orders") is False and "defaultTransaction" not in changes:
        changes = {**changes, "defaultTransaction": "invoice"}
    values = {**old, **changes}
    validate(values)
    reason = text(reason, 400)
    require(values != old, "No settings changed")
    if "chequeBanks" in changes:
        ensure_cheque_banks(values["chequeBanks"], createBanks if createBanks is not None else [])
    else:
        require(not createBanks)
    overrides = json.loads(previous.policy_values) if previous else {}
    if "specialOrders" in overrides:
        overrides["specialOrders"] = False
    insert(
        VERSION,
        revision_id=f"POL-{version + 1:08d}",
        revision=version + 1,
        changed_by=user,
        reason=reason,
        effective_at=frappe.utils.now_datetime(),
        previous_values=frappe.as_json(
            {k: old[k] for k in overrides.keys() | changes.keys()}
        ),
        policy_values=frappe.as_json({**overrides, **changes}),
    )
    return dict(version=version + 1)
