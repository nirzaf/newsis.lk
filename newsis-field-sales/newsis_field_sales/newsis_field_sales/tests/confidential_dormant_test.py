"""Exercise the exact release worker's read-only dormant check on synthetic ERP."""

import json
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

import frappe
from newsis_field_sales import confidential as c, pilot

spec = json.load(sys.stdin)
frappe.init(site="sales-test.local", sites_path=os.path.abspath("sites"))
frappe.connect()
pilot.guard()
assert frappe.local.site == "sales-test.local"


def check(expect):
    output = subprocess.check_output(
        [
            sys.executable,
            "-c",
            spec["check"],
            "sales-test.local",
            json.dumps(spec["schema"]),
        ],
        text=True,
    ).strip()
    assert output == expect, (expect, output)


def committed_change(doctype, name, create):
    # No worker/scheduler is running on this disposable site. Role Profile's
    # normal on_update queues a same-document action; run it synchronously as
    # Frappe does during installation so the temporary profile leaves no lock.
    prior = frappe.flags.get("in_install")
    frappe.flags.in_install = True
    try:
        create()
    finally:
        frappe.flags.in_install = prior
    frappe.db.commit()
    frappe.clear_cache()
    try:
        check("f")
    finally:
        frappe.delete_doc(doctype, name, force=True, ignore_permissions=True)
        frappe.db.commit()
        frappe.clear_cache()
    check("t")


try:
    frappe.set_user("Administrator")
    check("t")
    committed_change(
        "Role",
        c.ROLE,
        lambda: frappe.get_doc(
            doctype="Role", role_name=c.ROLE, desk_access=0
        ).insert(),
    )
    committed_change(
        "Role",
        c.POSTING_ROLE,
        lambda: frappe.get_doc(
            doctype="Role", role_name=c.POSTING_ROLE, desk_access=0
        ).insert(),
    )
    committed_change(
        "Role Profile",
        c.PROFILE,
        lambda: frappe.get_doc(
            doctype="Role Profile",
            role_profile=c.PROFILE,
            roles=[dict(role="Sales User")],
        ).insert(),
    )
    key = str(uuid4())
    committed_change(
        c.JOURNAL,
        key,
        lambda: frappe.get_doc(
            doctype=c.JOURNAL,
            request_id=key,
            actor="Administrator",
            company=pilot.COMPANY,
            customer="Training Shop 1",
            kind="Invoice",
            revision=1,
            payload="{}",
            preview="{}",
        ).insert(ignore_permissions=True),
    )
    path = Path("sites/sales-test.local/site_config.json")
    before = path.read_bytes()
    try:
        cfg = json.loads(before)
        cfg[c.CONFIG] = {}
        path.write_text(json.dumps(cfg))
        check("f")
    finally:
        path.write_bytes(before)
    check("t")
    field = frappe.db.get_value(
        "DocField", {"parent": c.JOURNAL, "fieldname": "preview"}, "name"
    )
    label = frappe.db.get_value("DocField", field, "label")
    try:
        frappe.db.set_value(
            "DocField", field, "label", "Synthetic unexpected metadata drift"
        )
        frappe.db.commit()
        frappe.clear_cache()
        check("f")
    finally:
        frappe.db.set_value("DocField", field, "label", label)
        frappe.db.commit()
        frappe.clear_cache()
    check("t")
    print(
        "Dormant predicate: exact empty schema and unique index passed; role, service role, profile, nonempty journal, any config, schema drift denied."
    )
finally:
    frappe.destroy()
