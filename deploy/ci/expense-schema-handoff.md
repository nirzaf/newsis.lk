# Expense schema and gateway adoption — operator handoff

**Status: BLOCKED for production release until isolated ERPNext acceptance and operator adoption.** Normal delivery is authorised; this handoff does not authorise skipping prerequisites, mutating production without a verified backup, editing release receipts or disabling the default-deny controller.

## Evidence

[PR #83](https://github.com/nirzaf/newsis.lk/pull/83) originally passed the five required [NEWSIS delivery #236 validation jobs](https://github.com/nirzaf/newsis.lk/actions/runs/52983088726) at `0a5126aa5ba9648e9899682249bd01ef77a72b77`. This includes full browser validation, pure expense policy tests, training and Live APK builds and Android instrumentation compilation (not instrumentation execution). Isolated ERPNext execution remains unverified. Main subsequently moved to storefront artwork merge `248a6648cd5f8e1b3d11eb89fa677a346579a421`; the expense branch integration preserves that change. Check the exact integrated PR head and the successful latest production receipt before operator work; no prior validation certifies a newer candidate.

The read-only preflight from successful baseline `612be0b397f47db70450a34691e581f696ebf2da` ([production delivery #235](https://github.com/nirzaf/newsis.lk/actions/runs/52965784534)) to the original expense candidate returned exit 2 with 45 changed paths, six operator-managed paths and ERP, Field Sales and order components. No release controller, live configuration or data was changed in preparation. These six paths remain identical after the storefront integration:

| Guarded path (relative to repository) | SHA-256 of the reviewed candidate |
| --- | --- |
| `newsis-field-sales/deploy/production.conf` | `da44159fd06201976ef440fc9729422c0a9430b16c9dd080f8c496169ef0f375` |
| `newsis-field-sales/deploy/sales.conf` | `7aa6d69a78537cbbb5b779ccaead158ffc42e6e92a20337e12c4018f43c3a160` |
| `newsis-field-sales/newsis_field_sales/newsis_field_sales/field_sales/doctype/field_expense/field_expense.json` | `11cdd131531b64878f4ec8142151142c8b6e184947821ef8254fa9a067161ecb` |
| `newsis-field-sales/newsis_field_sales/newsis_field_sales/field_sales/doctype/field_expense_category/field_expense_category.json` | `71fe064451b820d1a5cc6bc96f608c718ddf612caf631f23a9bbfed6cb426238` |
| `newsis-field-sales/newsis_field_sales/newsis_field_sales/field_sales/doctype/field_expense_revision/field_expense_revision.json` | `27ca52d6da7c43a40b0b725d78bbb55dab111ee442dd06a613859b39eaed4602` |
| `newsis-field-sales/newsis_field_sales/newsis_field_sales/field_sales/doctype/field_expense_settings/field_expense_settings.json` | `77240c4c6bb44eab5c4947c9dffbf2daab09f5083efba8692899da9419edf49a` |

From the trusted controller revision matching the installed server, run `python3 -B deploy/ci/release_preflight.py VERIFIED_PRODUCTION_SHA REVIEWED_CANDIDATE_SHA --repo /path/to/reviewed/checkout`. Both placeholders must be replaced with verified full commits. Preflight has no VPS evidence, so it must continue to fail closed for managed files even if they were separately adopted. If any hash or changed-path set differs, identify and review every new path instead of relying on this handoff.

## Required sequence

1. **Authorised operator access and isolation:** Verify the authorised VPS identity, current delivery controller hash, live receipt, active main and release lock. Confirm an isolated disposable/mail-muted ERPNext v16 test site with synthetic company, employee, salesperson/device and roles; do not run tests on live or the shared training site. Required private image and frozen fixtures stay on the protected VPS. Do not use a personal workstation, production database or customer evidence as a substitute.
2. **Backups before schema change:** Under the release lock and approved maintenance window, preserve the live image/checkout and two most recent verified rollback points. Take and verify ERPNext database **and private files** backups for both live and training, plus related protected recovery points (Medusa/sync as required by existing delivery policy). Validate restoration on disposable copies. Preserve original configuration, controller, protected schema copies and receipts. Never overwrite old verified rollback points or delete persistent storage.
3. **Disposable rehearsal:** Build the exact candidate custom ERPNext image. On `sales-test.local` only, using its isolated bench and database, load the four scoped DocTypes, in order: `field_expense_settings`, `field_expense_category`, `field_expense`, `field_expense_revision`. Use the existing scoped Frappe `reload_doc("field_sales", "doctype", slug)` mechanism instead of a blanket migration. Confirm Settings is a Single (no individual table), the other three tables and candidate metadata/required fields, unique expense and mutation identifiers, role grants/command-only record permissions, no unexpected changes to existing schema/records, and Enabled defaults to false. Repeat the exact four reloads and verify no destructive changes, duplicate fields, data seeding or business postings.
4. **Run real acceptance:** On the isolated site, execute `bench --site sales-test.local run-tests --module newsis_field_sales.tests.test_expense_integration`. Verify rollback-safe replay, required JPEG evidence and private File serving/denial, cross-representative/company/device restriction, self-approval denial, over-limit review, rejection and correction, immutable evidence, stale revisions, concurrent commands, actual report and XLSX generation and no GL/invoice/payment/stock delta. Check real camera/offline journal/restart/reconnect and approval status on a physical Android training handset; CI only compiled instrumentation, not physical execution. Rehearse proxy configuration with the same seven exact expense RPCs, no wildcard grant, with syntax and authenticated/unauthenticated access tests.
5. **Separate protected schema adoption:** After passing the rehearsal and specific operator sign-off on site scope, maintenance, backups and exact files, load only the four reviewed DocTypes on the intended training site, then on the intended live site. Confirm metadata and real tables/unique indexes on both, repeat idempotence and keep Field Expense Settings **disabled**. Install exact reviewed JSONs byte-for-byte into protected verified-schema copies following existing bottle/Centre handoff, preserving other receipts. Do not run an unscoped migration, drop tables, seed live categories or submit a live expense.
6. **Separate protected gateway/controller adoption:** The current release controller does not recognise expense JSONs, and the training proxy is not an automatic exception. Review and test a separate narrow operator-owned controller change that recognises only these four exact schema paths after protected-copy byte verification **and** actual metadata/table/unique constraint checks on both sites. Its proxy allowance must require exact reviewed bytes already installed at the actual mounted live and training policy paths (verify mounts from the authorised operator, not guesses), with the seven narrowly listed methods and successful config/access verification. Preserve all other default-deny rules; tests must reject absent/different/symlinked copies, missing tables/constraints, wrong site or additional schema/proxy paths. Install the reviewed controller separately under the lock with backups and compare hashes; the final draft integrates the separate reviewed controller **source** for exact-tree evidence; it does not install or activate the operator controller. Re-check that settings stay disabled. Do not edit the controller baseline or manufacture a success receipt.
7. **Normal merge and release only after operator evidence:** Re-check this PR's current base/head, required validation and branch protection, actual adopted schema and proxy evidence. Merge only when verified and release through normal NEWSIS main delivery. Confirm exact main SHA, normal production receipt, staging twice, health and observability; keep feature disabled until approved pilot validation. Published Live 2.9.0 / versionCode 28 predates this module. This integrated draft prepares Live 2.10.0 / code 29 and distinct training 2.4 / code 15. The exact final candidate tree includes the reviewed controller source by ordinary branch integration. Verify that the later separately approved controller-to-main merge and final expense-to-main merge preserve that exact reviewed tree. Any change requires new physical evidence and exact CI; these version values alone are not a release. No bypass, no unsigned APK to staff, no promise of stopped-app autonomous expense sync.
8. **Enable only after acceptance:** Authorised System Managers configure categories, review thresholds, mandatory receipt and reviewer roles; explicitly approve pilot scope. Approval records are not reimbursements or payments. Update staff guide and gradually enable. On regression disable new expenses and preserve original pending UUIDs, File evidence and audit history; code/config rollback is separate from a retained additive schema. No data deletion, financial reversals or direct release-baseline reset.

See the [expense-specific implementation and recovery guide](../../newsis-field-sales/EXPENSE_MANAGEMENT.md) and [delivery policy](README.md).

## Final candidate and training APK binding

The draft integrates the verified Live v28 main (version-only change since
the reviewed expense source); source policy and expense logic are unchanged.
The training workflow additionally produces `training-apk-provenance.json`
next to its debug APK. It binds the actual checkout tree, candidate PR commit,
successful build run/attempt, training package, version code/name, signer
certificate digest and exact APK byte length/SHA-256. This is an unsigned
**Live** release candidate and a separately debug-signed training build, not
authorisation to distribute an unsigned or debug Live APK.

The physical-device acceptance operator must retain the exact tested training
APK and its provenance privately, verify the installed package/version and
actual installed APK digest/signer, run the spare-device synthetic checklist
and bind that evidence to this exact reviewed tree. Any source-tree movement invalidates previous handset/provenance evidence;
regenerate on the final integrated tree and rerun required checks. This draft
contains the independently technically reviewed controller commit. Preserve
its normal ancestry; separately approving/merging that controller PR into
main is an operator-controlled source step, not installation. If the
resulting later expense merge has the identical tested tree, its receipt
remains valid; otherwise retest and rebind. The normal main-only configured-certificate
signing pipeline remains unchanged. No device, schema or proxy was changed
by this draft version/provenance preparation.
