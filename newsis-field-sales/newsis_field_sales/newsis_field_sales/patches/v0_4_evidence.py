"""Mark legacy evidence unprocessed without changing any payload, sync state or timestamp."""

import frappe


def execute():
    tx = frappe.qb.DocType("Mobile Sync Transaction")
    frappe.qb.update(tx).set(tx.evidence_expired, 0).where(tx.evidence_expired.isnull()).run()
