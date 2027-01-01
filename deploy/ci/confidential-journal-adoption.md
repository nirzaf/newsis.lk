# Dormant confidential journal adoption (operator-only)

This is a **separate prerequisite** for merging PR #91 without blocking the standard main delivery. The original controller intentionally rejects new Frappe DocType JSON. The candidate controller permits only the exact reviewed empty `Confidential Sales Request` journal after independently approved, verified operator adoption. It neither installs schema nor enables the workspace.

## Exact scope

Only `newsis-field-sales/newsis_field_sales/newsis_field_sales/field_sales/doctype/confidential_sales_request/confidential_sales_request.json`, SHA-256:

`32f38d5595393a9d0757d78cfd74e10b51840f05ac1ac4149813b7f668b4f605`

Both named sites: the live ERPNext site `srv2293778.hstgr.cloud` in `erpnext-backend-1` and training site `sales-pilot.local` in `newsis-field-backend-1`. The actual controller reads both independently. Neither site may have any `newsis_confidential_sales` config key, the new restricted role, the service marker role, or the new restricted profile. The new table must contain zero rows. No user assignment, permission or configuration changes, no invoice/payment or other stock/accounting transaction, no data seeding.

## Separate approval and protection

1. Verify current **actual live release** against the operator's last receipt, obtain the final PR tree (`git rev-parse HEAD^{tree}`), controller digest, schema hash and exact source path. The reviewed controller must match the candidate file byte-for-byte. Revalidate all details if the candidate or baseline changes.
2. Obtain explicit owner authorization for the two dormant schema installations and reviewed controller adoption, including a maintenance interval long enough for normal main CI and staging. Save the actual authorization/reference privately. Merely approving the PR or asking to merge is insufficient. Use the active delivery lock and do not change the normal stage/backup/eligibility/generic policy checks.
3. Preserve the live and two most recent verified rollback points per environment. Save exact private backup and recovery copies of both sites, actual controller, rollback references and reviewed-file state. Check database backups by restoring them **on a separate protected isolated environment**, with external posting/email/notifications disabled. Verify the intended app/site pairing. On that isolated copy, record the existing schema metadata, exact new schema scope and no business mutations. The synthetic CI rehearses withholding the journal definition, installing only this DocType, repeating the reload and comparing other metadata. Actual site restoration/adoption proof must be performed independently. A passing isolated CI job is not production adoption evidence.
4. In the approved scope only, use the reviewed app source and explicitly selected site; run the Frappe scoped DocType loader (`frappe.reload_doc("field_sales", "doctype", "confidential_sales_request")`). Never run a blanket `bench migrate`, fixture import, `confidential_profile` or seed on an operating site. Repeat the exact reload in the isolated rehearsal, verify idempotence, and compare actual metadata, physical columns, uniqueness, permissions and zero rows. For operating sites, stop on pre-existing table/schema drift, role/config activation, additional migration or any unexpected change rather than repairing unrelated schema automatically.
5. Compare the adopted exact JSON with protected operator reviewed copy under the delivery root's `verified-schema/<exact source path>`. Preserve the prior installed controller and install the reviewed new one independently under the release lock. Do not manufacture a production receipt, edit the baseline, bypass the generic operator gate, or allow stale/mixed evidence.
6. Create the private adoption evidence only after the actual authorized activities are verified. A routine main delivery verifies the root-only record, source/hash, installed controller and candidate tree, normal checked live baseline, maintenance window, independent backup/restore and idempotent scoped rehearsal evidence and actual current schema on both sites, before staging and again before/after activation. Record its checksum in the normal private release receipt; then verify public health normally. This is still **dormant**, not authorization to assign a role or post a transaction.

## Protected evidence contract

Keep all records under `/opt/newsis-delivery/operator-evidence/confidential-journal-dormant-v1/` with root-only directories, regular root-owned private 0400/0600 files, no symlinks. The delivery worker reads protected files, does not create them. Every referenced evidence object is the relative path under that directory plus SHA-256 of the real nonempty file. The common context in the approval, both site records and the adoption record consists of:

- `scope`: `confidential-journal-dormant-v1`
- `previous_release`: actual verified full prior release SHA, equal to current protected `last`
- `candidate_tree`: reviewed final Git tree (must equal the eventual main tree)
- `controller_sha256`: actual reviewed installed controller SHA, equal to candidate controller
- `schema_sha256`: exact reviewed schema digest above

The actual `approval.json` extends this context with keys `sites` (both exact site names), `not_before`, `not_after`, `approved_at` (UTC Unix seconds), `decision` (`owner-approved-dormant-schema-only`) and `authorization_ref` (protected reference to the actual owner decision).

Each site's actual adoption JSON extends that context with the site's `site`, `backup_sha256` of its verified backup, `adopted_at`, `before_journal` (`absent` or independently proven `already_empty_exact`), `after_journal_rows` (integer zero), `restore_verified`, `idempotent_reload_verified`, `other_schema_unchanged`, `roles_config_unchanged`, `metadata_match`, `unique_index_verified` (all independently proved true), and `proof` (protected detailed backup/restore, exact scope rehearsal and actual adoption record).

Final `adoption.json` extends the common context with `approval` (protected approval reference), `sites` (map of exact site names to their separate protected result references), and `adopted_at` (UTC seconds after actual adoption). These are format descriptions, **not valid receipts or simulated records to use on the host**. The controller verifies time and context consistency, receipts and evidence hashes, and real database contents/metadata; the operator remains accountable for authentic approval and backup records.

## Failure and recovery

If the baseline/controller/candidate/approval differs, either site is unavailable, the journal is nonempty, scope has been configured, a role/profile exists, or exact metadata/unique index/permissions differ, the worker fails closed. Any other guarded JSON or mixed operator migration remains under its original strict gate.

If activation fails, ordinary verified application/controller rollback and health checks apply. The new empty dormant journal may remain unused pending explicitly reviewed remediation; never drop schema, restore a production DB or reverse financial records by default. Preserve backups, rollbacks and actual adoption evidence. Do not modify other users. Any later production role/configuration/expiry/account mapping decision is independent of this prerequisite.
