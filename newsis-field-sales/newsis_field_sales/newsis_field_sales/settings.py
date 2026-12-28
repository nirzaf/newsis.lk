"""Site overrides and immutable Field Sales policy revisions. No generic config API."""

import json
import re
import frappe

from .access import authorized, configuration, insert, integer, require, text
from .install import MANAGER

VERSION = "Field Policy Version"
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
    negativeStock=True,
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
    result["version"] = row.revision if row else 0
    result["checkoutMethods"] = [
        m for m in ("Bank", "Cheque") if m in (result.get("checkoutMethods") or [])
    ]
    # Never reactivate the retired workflow from site config or an older revision.
    result["specialOrders"] = False
    if result["orders"] is not True or result["defaultTransaction"] != "order":
        result["defaultTransaction"] = "invoice"
    result["cardEnabled"] = False
    result["qr"] = False
    for key, (lo, hi) in RANGES.items():
        v = result[key]
        result[key] = max(lo, min(v, hi)) if type(v) is int else DEFAULTS[key]
    return result


def public_settings(values):
    return {k: values[k] for k in DEFAULTS}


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
    )


@frappe.whitelist(methods=["POST"])
def save_business_settings(version: int, changes: dict, reason: str):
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
    require(values != old, "No settings changed")
    overrides = json.loads(previous.policy_values) if previous else {}
    if "specialOrders" in overrides:
        overrides["specialOrders"] = False
    insert(
        VERSION,
        revision_id=f"POL-{version + 1:08d}",
        revision=version + 1,
        changed_by=user,
        reason=text(reason, 400),
        effective_at=frappe.utils.now_datetime(),
        previous_values=frappe.as_json(
            {k: old[k] for k in overrides.keys() | changes.keys()}
        ),
        policy_values=frappe.as_json({**overrides, **changes}),
    )
    return dict(version=version + 1)
