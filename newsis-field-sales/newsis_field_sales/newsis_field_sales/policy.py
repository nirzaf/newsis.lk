"""Explicit, site-owned options. Never return raw site configuration to a device."""

import frappe


def config():
    from .settings import latest, effective

    return effective(latest())


def choices(name):
    values = config().get(name, [])
    if not isinstance(values, list):
        return []
    return list(
        dict.fromkeys(
            v.strip()
            for v in values
            if isinstance(v, str) and 0 < len(v.strip()) <= 140
        )
    )


def route_info(ctx):
    routes = config().get("routes", {})
    route = routes.get(ctx.route) if isinstance(routes, dict) else None
    return route if isinstance(route, dict) else {}


def card_mapping(company):
    """Return an approved ERP terminal mode and its one company-specific deposit account."""
    mode = config().get("cardMode")
    if not isinstance(mode, str) or not 0 < len(mode.strip()) <= 140:
        return None
    mode = mode.strip()
    if mode.casefold() in ("cash", "cheque", "wire transfer"):
        return None
    if not frappe.db.exists(
        "Mode of Payment", dict(name=mode, enabled=1, type=["in", ["Bank", "General"]])
    ):
        return None
    accounts = frappe.get_all(
        "Mode of Payment Account",
        filters=dict(
            parent=mode,
            parenttype="Mode of Payment",
            parentfield="accounts",
            company=company,
        ),
        pluck="default_account",
        limit=2,
    )
    if (
        len(accounts) == 1
        and accounts[0]
        and frappe.db.exists(
            "Account",
            dict(
                name=accounts[0],
                company=company,
                account_type="Bank",
                account_currency="LKR",
                is_group=0,
                disabled=0,
            ),
        )
    ):
        return mode, accounts[0]
    return None


def approved_cheque_banks(settings, banks):
    approved = settings.get("chequeBanks")
    if not isinstance(approved, list):
        return []
    return [bank for bank in banks if bank in approved]


def bank_options(settings):
    banks = frappe.get_all("Bank", pluck="name", order_by="name")
    cheque_banks = approved_cheque_banks(settings, banks)
    return dict(
        banks=banks,
        chequeBanks=cheque_banks,
        checkoutMethods=[
            m for m in settings["checkoutMethods"]
            if (m == "Bank" and banks) or (m == "Cheque" and cheque_banks)
        ],
    )


def options(ctx):
    settings = config()
    route = route_info(ctx)
    targets = settings.get("targets", {})
    target = targets.get(ctx.salesperson) if isinstance(targets, dict) else None
    from .tour import route_permissions
    from .approvals import notices

    return dict(
        orders=settings.get("orders") is True,
        outletApproval=settings.get("outletApproval") is True,
        specialOrders=False,
        defaultTransaction=settings["defaultTransaction"],
        creditSales=settings["creditSales"] is True,
        towns=choices("towns"),
        categories=choices("categories"),
        channels=choices("channels"),
        **bank_options(settings),
        splitPayments=settings.get("splitPayments") is True,
        cardEnabled=False,
        outcomes=[
            v for v in choices("outcomes") if v in ("stock_available", "non_usable")
        ],
        surveys=choices("surveys"),
        displays=choices("displays"),
        competitor=settings.get("competitor") is True,
        driver=str(route.get("driver") or "")[:140],
        helper=str(route.get("helper") or "")[:140],
        qr=False,
        target=target if type(target) is int and 0 < target <= 99999999999 else 0,
        share=settings.get("share") is True,
        recovery=settings.get("recovery") is True
        and (
            not choices("recoveryDevices") or ctx.device in choices("recoveryDevices")
        ),
        **{
            key: settings[key]
            for key in (
                "version",
                "negativeStock",
                "identification",
                "duplicateApproval",
                "chequeDays",
                "advances",
                "offlineHours",
                "offlineTransactionLimit",
                "offlineCreditLimit",
                "retentionDays",
                "creditDays",
                "printer",
                "copies",
                "paperWidth",
                "bankDetails",
                "allowUnlinkedReturns",
                "allowReturnRefunds",
                "allowReplacements",
                "legalHold",
            )
        },
        notices=notices(ctx.user),
        vehicles=[
            v
            for v in (ctx.settings.get("vehicle_one"), ctx.settings.get("vehicle_two"))
            if v
        ],
        **route_permissions(ctx),
    )
