"""Compare schema-only reload on a fresh synthetic baseline; no production data."""

import hashlib
import json
import os
from pathlib import Path
import sys

import frappe
from newsis_field_sales import confidential as c, pilot

frappe.init(site="sales-test.local", sites_path=os.path.abspath("sites"))
frappe.connect()
pilot.guard()
assert frappe.local.site == "sales-test.local"
snapshot = Path("/tmp/newsis-confidential-pristine-schema.json")


def manifest():
    # Compare all existing physical columns and DocType fields/permissions, not
    # business table rows. Frappe may update metadata's modified timestamps.
    columns = frappe.db.sql("""select TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,COLUMN_KEY,IS_NULLABLE
        from information_schema.COLUMNS where TABLE_SCHEMA=database() and TABLE_NAME!='tabConfidential Sales Request'
        order by TABLE_NAME,ORDINAL_POSITION""")
    doctypes = []
    names = frappe.get_all(
        "DocType", filters={"name": ["!=", c.JOURNAL]}, pluck="name", order_by="name"
    )
    for name in names:
        doc = frappe.get_doc("DocType", name)
        doctypes.append(
            (
                name,
                doc.module,
                doc.autoname,
                [
                    (
                        f.fieldname,
                        f.fieldtype,
                        f.options,
                        f.reqd,
                        f.read_only,
                        f.permlevel,
                        f.unique,
                    )
                    for f in doc.fields
                ],
                [
                    (
                        r.role,
                        r.permlevel,
                        r.read,
                        r.write,
                        r.create,
                        r.submit,
                        r.cancel,
                        r.delete,
                        r.export,
                        r.report,
                    )
                    for r in doc.permissions
                ],
            )
        )
    # Only synthetic test database, no row content.
    return dict(
        columns=hashlib.sha256(json.dumps(columns, default=str).encode()).hexdigest(),
        doctypes=hashlib.sha256(json.dumps(doctypes, default=str).encode()).hexdigest(),
    )


try:
    if sys.argv[1] == "before":
        assert not frappe.db.exists(
            "DocType", c.JOURNAL
        ) and not frappe.db.table_exists(c.JOURNAL, cached=False)
        snapshot.write_text(json.dumps(manifest()))
    elif sys.argv[1] == "after":
        assert frappe.db.exists("DocType", c.JOURNAL) and frappe.db.table_exists(
            c.JOURNAL, cached=False
        )
        assert frappe.db.count(c.JOURNAL) == 0
        assert json.loads(snapshot.read_text()) == manifest(), (
            "Other existing schema differed after scoped reload"
        )
        print(
            "Scoped journal reload: absent baseline → one empty journal; second reload idempotent; other schema metadata unchanged."
        )
    else:
        raise ValueError("Expected before or after")
finally:
    frappe.destroy()
