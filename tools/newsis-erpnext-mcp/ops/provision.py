"""One-time operator task inside ERPNext. Never output a token, even on error."""

import json
import os
import secrets
from pathlib import Path

import frappe
from frappe.core.doctype.user.user import generate_keys

ACTOR = "codex-mcp@newsis.lk"
APPROVER = "admin@newsis.lk"
ROLES = {
    "System Manager",
    "Stock Manager",
    "Item Manager",
    "Sales Manager",
    "Sales Master Manager",
    "Accounts Manager",
    "Field Sales Manager",
}


def ensure(condition):
    if not condition:
        raise RuntimeError("provisioning precondition failed")


def create_user(email, roles):
    ensure(not frappe.db.exists("User", email))
    ensure(all(frappe.db.exists("Role", {"name": role, "disabled": 0}) for role in roles))
    user = frappe.get_doc(
        {
            "doctype": "User",
            "email": email,
            "first_name": "NEWSIS",
            "last_name": "Codex MCP",
            "user_type": "System User",
            "enabled": 1,
            "restrict_ip": "127.0.0.1",
            "send_welcome_email": 0,
            "new_password": secrets.token_urlsafe(45),
            "roles": [{"role": role} for role in sorted(roles)],
        }
    )
    user.insert()
    ensure(
        user.name == email and user.user_type == "System User" and user.restrict_ip == "127.0.0.1"
    )
    ensure(roles.issubset(frappe.get_roles(email)))
    return generate_keys(email)


def provision():
    import erpnext

    os.umask(0o077)
    site = "srv2293778.hstgr.cloud"
    frappe.init(site=site, sites_path=os.path.abspath("sites"))
    frappe.connect()
    pending = Path("/tmp/newsis-mcp-identity.pending")
    try:
        ensure(
            frappe.local.site == site
            and not frappe.conf.field_sales_pilot
            and not frappe.conf.maintenance_mode
            and frappe.conf.newsis_erp_admin_user == APPROVER
        )
        ensure(frappe.__version__ == "16.67.1" and erpnext.__version__ == "16.64.0")
        ensure(
            "newsis_field_sales" in frappe.get_installed_apps()
            and frappe.get_list("Company", pluck="abbr") == ["NCH"]
        )
        ensure(
            frappe.db.get_value("User", APPROVER, "enabled")
            and "System Manager" in frappe.get_roles(APPROVER)
        )
        ensure(not pending.exists())
        identity = {"actor": ACTOR, "approver": APPROVER, **create_user(ACTOR, ROLES)}
        for dt, right in [
            ("Item", "read"),
            ("Item Price", "write"),
            ("User", "read"),
            ("ToDo", "create"),
            ("Comment", "read"),
            ("Bin", "read"),
            ("Stock Reconciliation", "create"),
        ]:
            frappe.has_permission(dt, right, user=ACTOR, throw=True)
        with pending.open("x") as f:
            json.dump(identity, f)
            f.flush()
            os.fsync(f.fileno())
        # Standalone operator process, outside the HTTP/job transaction lifecycle.
        # Persist the new User only after its private credential file is durable.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit
    except Exception:
        frappe.db.rollback()
        raise
    finally:
        frappe.destroy()


if __name__ == "__main__":
    try:
        provision()
    except Exception as error:
        raise SystemExit("Provisioning stopped: " + type(error).__name__) from None
