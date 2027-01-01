"""Only invoked on a fresh isolated synthetic site; never on production."""

from datetime import datetime, timedelta, timezone

import frappe
from frappe.utils.password import update_password
from newsis_field_sales import confidential as c, pilot
from newsis_field_sales.install import confidential_profile


def install():
    pilot.guard()
    assert frappe.local.site == "sales-test.local"
    confidential_profile()
    if not frappe.db.exists("Role", "Prepared Report User"):
        frappe.get_doc(
            doctype="Role", role_name="Prepared Report User", desk_access=1
        ).insert()
    for title, role in (
        ("Synthetic Prepared Reports", "Prepared Report User"),
        ("Synthetic Drift", "Stock User"),
    ):
        frappe.get_doc(
            doctype="Role Profile", role_profile=title, roles=[dict(role=role)]
        ).insert()
    poster = "private-posting@example.com"
    for actor in (
        "private-sales@example.com",
        "private-sales-other@example.com",
        "private-sales-drift@example.com",
        poster,
    ):
        roles = (
            [c.POSTING_ROLE, "Accounts User", "Sales User", "Stock User"]
            if actor == poster
            else [c.ROLE, "Prepared Report User"]
            + (["Stock User"] if "drift" in actor else [])
        )
        user = frappe.get_doc(
            doctype="User",
            email=actor,
            first_name="Synthetic",
            enabled=int(actor != poster),
            send_welcome_email=0,
        )
        if actor == poster:
            user.set("roles", [{"role": r} for r in roles])
        else:
            profiles = [c.PROFILE, "Synthetic Prepared Reports"] + (
                ["Synthetic Drift"] if "drift" in actor else []
            )
            user.set("role_profiles", [dict(role_profile=p) for p in profiles])
        user.insert()
        if actor != poster:
            update_password(actor, "Local-only-example-2027!")
    update_password(pilot.MANAGER_USER, "Local-only-example-2027!")
    # A real synthetic private attachment, even one owned by the restricted user,
    # must not be returned by the restricted workspace's raw file route.
    f = frappe.get_doc(
        doctype="File",
        file_name="synthetic-costs.csv",
        content="synthetic_cost_marker,987654321",
        is_private=1,
        owner="private-sales@example.com",
    ).insert()
    assert f.file_url == "/private/files/synthetic-costs.csv"
    for actor in ("private-sales@example.com", "private-sales-other@example.com"):
        assert c.ROLE in frappe.get_roles(actor)
        assert set(frappe.get_roles(actor)) <= c.BASE_ROLES
    assert "Stock User" in frappe.get_roles("private-sales-drift@example.com")
    cfg = dict(
        expires_at=(datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
        company=pilot.COMPANY,
        warehouse=pilot.WAREHOUSE,
        price_list="RETAIL",
        customers=["Training Shop 1"],
        payment_modes={"Cash": "Cash - NCH"},
        posting_user=poster,
    )
    from frappe.installer import update_site_config

    update_site_config(
        c.CONFIG,
        {
            "private-sales@example.com": cfg,
            "private-sales-other@example.com": dict(cfg, customers=["Training Shop 2"]),
            "private-sales-drift@example.com": cfg,
        },
    )
