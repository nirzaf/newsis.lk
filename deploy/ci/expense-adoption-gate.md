# Field Expense adoption gate — operator review only

This proposed controller change is not the adoption of an expense schema. Do
not install it from a main job, mark the expense PR ready or merge it on the
strength of CI alone. The [expense implementation PR](https://github.com/nirzaf/newsis.lk/pull/83)
and its [operator handoff](https://github.com/nirzaf/newsis.lk/blob/feat/field-expense-management/deploy/ci/expense-schema-handoff.md)
remain the source of the exact candidate file hashes and acceptance requirements.

## Gate contract

The worker still refuses all managed migrations/infrastructure by default.
Only the four explicit Expense DocType JSON files and the two explicit Field
Sales nginx policy paths can use this new gate. It requires:

- byte-exact, non-symlink, operator-owned/non-group-or-world-writable copies
  of the six repo files in the protected verified-schema tree, plus live raw,
  training and separately reviewed observed policy files;
- a receipt binding the exact controller digest, all six candidate digests
  and observed policy digest, with content-addressed local evidence files;
- read-back of the **actual** live/training mounted policy paths, read-only
  mounts and container bytes, and nginx syntax checks. The observed live
  policy preserves the distinct signal relay and Android update alias;
- the actual four DocTypes on each intended ERP site, exact metadata,
  field properties and command permissions, all physical columns, all
  required single-column unique indexes, Single Settings without a table,
  and disabled settings. The checker only reads; it applies no schema.

The existing Centre, bottle, ordinary proxy, production eligibility,
staging, rollback, backup and source archive checks are unchanged. A
repository-only preflight still fails closed. This is not a generic
permission to edit either nginx proxy.

## Protected receipt and deployment

Only after authorised maintenance, recovery and scoped acceptance, an
operator may create the root-owned private receipt
`/opt/newsis-delivery/verified-schema/expense-adoption.json`. It is not a
GitHub artifact. Do not create placeholder files or guess evidence. The
following is a **shape**, not a valid receipt:

```json
{
  "scope": "field-expense-v1",
  "controller_sha256": "<digest of reviewed and installed release.py>",
  "files": {
    "<each of the exact six candidate paths>": "<sha256>"
  },
  "observed_sha256": "<digest of separately reviewed active observed.conf>",
  "evidence": {
    "live_backup_restore": {"path": "operator-evidence/<actual protected record>", "sha256": "<digest>"},
    "training_backup_restore": {"path": "operator-evidence/<actual protected record>", "sha256": "<digest>"},
    "isolated_acceptance": {"path": "operator-evidence/<actual protected record>", "sha256": "<digest>"},
    "gateway_acceptance": {"path": "operator-evidence/<actual protected record>", "sha256": "<digest>"},
    "physical_android": {"path": "operator-evidence/<actual protected record>", "sha256": "<digest>"}
  }
}
```

Before signing the receipt, take fresh database and public/private file
backups for **both** sites and verify restoration in a protected isolated
environment. Preserve the live release, two verified rollback points,
all backup originals, earlier schema receipts and the existing controller
and policies. Use a scheduled maintenance window for scoped adoption,
never an unrestricted migrate. Sign off on actual synthetic API, privacy,
concurrency, gateway and handset acceptance. The controller treats
content-addressed operator evidence as trust input, not as a substitute for
actual verification; its live and training metadata and mount checks remain
independent.

On the actual VPS the live nginx mounts `field-live/observed.conf`, not
unadorned production.conf. Derive the reviewed observed policy from the
previous protected active file with the **seven exact RPC additions only**;
check a reverse diff proves all other bytes are retained, syntax checks
pass, and authenticated/unauthenticated HTTP and mobile update feed behavior
are unchanged. Keep prior policies and the actual output of the acceptance
checks in the protected evidence directory. Do not install or reload an
unreviewed configuration. No expense submission or financial posting is
part of production adoption.

Only after those gates and operator approval install the checked controller
separately under the release lock, verify exact digests and rerun the full
ordinary delivery process. Do not manufacture a receipt or reset the
release baseline to bypass a guarded change. Leave feature settings
disabled until the approved training pilot is ready.

## Spare Android training-device checklist

Use a controlled spare Android device and synthetic training sign-in,
never a representative's unsynchronised production device. Verify app
build/package/version; capture receipt photo and validate preview; save a
new expense while offline; restart the process and confirm the durable
entry remains; reconnect and confirm automatic upload with a single
immutable expense/revision; simulate a lost response and retry without
duplication; verify approved/pending/rejected transitions and correction,
revoked/changed identity denial, receipt privacy, manual sync fallback,
existing sale/collection/stock/printing workflows and no accounting or
stock movement from expenses. Check disabled-expense feature behavior and
record exact installed APK and evidence. Instrumentation compilation
alone is not physical execution. Do not enable the production module until
this check and all adoption gates pass.
