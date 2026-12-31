# Field Expense adoption gate — operator review only

This proposed controller change is not the adoption or release of an expense
schema. Do not install it from a main job, mark the expense PR ready, or merge
it on the strength of CI alone. The [expense implementation PR](https://github.com/nirzaf/newsis.lk/pull/83)
and its [operator handoff](https://github.com/nirzaf/newsis.lk/blob/feat/field-expense-management/deploy/ci/expense-schema-handoff.md)
remain the source of the exact schema hashes and acceptance scope.

## Gate contract

The worker still refuses managed migrations/infrastructure by default. Only
the four explicit expense DocType JSON files and two explicit Field Sales
nginx policy paths can use the new gate. It requires:

- byte-exact, nonsymlinked, operator-owned/non-group-or-world-writable copies
  of the six repo files under protected verified-schema, raw installed live
  and training policies, and the actual observed live policy;
- a private content-addressed receipt of the reviewed controller, **exact
  final candidate Git commit and tree**, tracked-clean source, normal merge
  ancestry, exact candidate version/package and still-current published
  Android manifest with a strictly higher intended Live code;
- **actual retained tested training APK bytes**, CI provenance for that
  precise tree/build and signed training package/version/certificate, and
  independently verified installed APK digest/signer from a controlled
  spare physical handset, with completed synthetic acceptance and proof;
- protected prior raw/live/training/observed policies proving that adding
  exactly the seven agreed RPC names is the *only* difference. Read back
  **actual** read-only mounted paths and container bytes, syntax checks,
  telemetry overlay and Android update alias;
- actual four DocTypes on each intended site, exact metadata/field
  properties, permission levels and command-only roles, physical columns,
  real single-column unique indexes, Single settings without a table and
  settings disabled;
- operator-approved active maintenance window; actual fresh database,
  public/private file backups and isolated restoration for both sites
  before scoped adoption, verified candidate-bound isolated/gateway evidence.

The worker repeats that same gate **after build, staging and backup,
immediately before activation under the existing release lock**, and again
after service recreation. Actual public read-only guest/workspace/generic
API probes verify the running gateway. Public POST-only telemetry route
must still deny GET, the configured relay listener must respond to a safe
unsupported GET (no telemetry event posted), and the previously published
Android mirror's exact manifest and APK HEAD length/type must remain valid.
New-release-specific probes are not imposed on rollback to the previous
app. The existing Centre, bottle, unrelated proxy, main eligibility,
staging, rollback, backups and source archive safety remain unchanged.
Repository-only preflight still fails closed.

## Protected receipt and evidence format

All evidence and the private adoption receipt reside in
`/opt/newsis-delivery/operator-evidence/expense-v1/`, root-owned directories
with owner-only traversal/read/write and root-owned regular 0400/0600 files.
The checked hierarchy is protected, not just individual leaves. Ordinary
public source/verified-schema and actual nginx files must be operator-owned
and not group/world-writable, but need not be private. No symlinks. Keep
all actual logs/backups private, never upload them to the repository.

Create the exact receipt **only after** authorised maintenance, tested
recovery and scoped acceptance. Every evidence reference uses a relative
path under that private directory and SHA-256 of the actual nonempty file:

```json
{"path":"operator-evidence/expense-v1/<actual-file>","sha256":"<actual-digest>"}
```

Receipt shape (not a valid receipt):

```json
{
  "scope": "field-expense-v2",
  "controller_sha256": "<reviewed and installed release.py SHA-256>",
  "files": {"<each of the exact six candidate paths>":"<actual SHA-256>"},
  "candidate": {
    "commit": "<reviewed final candidate branch commit>",
    "tree": "<actual Git tree of candidate and resulting main merge>",
    "live": {"package":"lk.newsis.sales.live","version_code":29,"version_name":"2.10.0"},
    "training": {"package":"lk.newsis.sales","version_code":15,"version_name":"2.4"}
  },
  "prior_live_feed": {
    "package":"lk.newsis.sales.live","versionCode":28,"versionName":"2.9.0",
    "sha256":"<still-current public manifest digest>","size":13798307,"minimumVersionCode":0
  },
  "maintenance": {"not_before":0,"not_after":0,"adopted_at":0,"approval":"<actual evidence reference object>"},
  "prior_policy": {
    "live":"<protected prior raw live reference>",
    "training":"<protected prior training reference>",
    "observed":"<protected prior observed live reference>"
  },
  "observed_policy":"<separately reviewed actual observed policy reference>",
  "evidence": {
    "live_backup_restore":"<actual JSON record reference>",
    "training_backup_restore":"<actual JSON record reference>",
    "isolated_acceptance":"<actual JSON record reference>",
    "gateway_acceptance":"<actual JSON record reference>",
    "physical_android":"<actual JSON record reference>"
  }
}
```

Every quoted reference placeholder above must be an actual
`{"path": ..., "sha256": ...}` object, not a string. Times are actual UTC
Unix seconds within the approved maintenance period. No example values are
approval. Records themselves include same `candidate_commit` and
`candidate_tree`; proof references point to real private acceptance logs,
not a placeholder.

- Recovery record scope `expense-backup-restore-v1`, exact `site`,
  `backup_completed_at`, `restore_completed_at` (both in approved window
  and before adoption), three real `backup_sha256` keys `database`,
  `public_files`, `private_files`, proof reference, and checks mapping
  `database`, `public_files`, `private_files`, `isolated_restore`,
  `rollback_points_preserved` to true after actual verification.
- Isolated/gateway record scopes `expense-isolated-acceptance-v1`,
  `expense-gateway-acceptance-v1`, actual `completed_at` before adoption,
  `passed: true`, and actual protected proof reference.
- Physical record scope `expense-physical-training-v1`, actual
  `device_scope: dedicated-synthetic-training`, exact tested commit/tree,
  completed time before adoption, proof, `apk` and `provenance` private
  references, `installed_apk` object matching CI's actual APK package,
  version, signer digest, SHA-256 and size, and the nine checklist keys
  below. Use the CI-generated `training-apk-provenance.json` from the
  exact reviewed training APK artifact, verify the retained APK with aapt
  and apksigner and independently verify the actual installed device APK.
  Never claim running compiled instrumentation or testing an unsigned Live
  candidate. CI provenance records the real PR merge checkout/tree and
  candidate PR head. The final source tree must match that tested tree.

The operator must independently review the evidence contents and approve it;
the controller checks binding, freshness, privacy and actual running
metadata. An evidence-file hash is not independent proof of an unperformed
test.

## Final integrated candidate and protected adoption

Merge the separate reviewed controller change into main only through ordinary
review and CI, then integrate that main into the expense draft. Rebuild and
retest **that exact final source tree** before physical acceptance; any tree
movement invalidates the receipt, backup/test provenance and handset
acceptance. The separate controller code still requires a protected operator
installation; merging source alone does not install it.

On the actual VPS live nginx mounts observed.conf, not unadorned
production.conf. Derive the observed policy from the previous protected
active file with the **seven exact RPC additions only**, preserving the
signal relay and Android update alias and all other bytes. Do the equivalent
verified insertion for the raw live and training files. Verify syntax and
actual synthetic/authenticated/unauthenticated gateway behavior in the
isolated candidate, then verify running mounted policies and safe public
entry-point checks after scoped adoption.

Preserve the live release and two verified rollback points, backups,
earlier protected schema receipts, original controller and policies. At
approved maintenance take fresh database and public/private file backups
of both sites and validate isolated restoration. Run only the reviewed
scoped four-DocType reload, not a blanket migrate; keep settings disabled.
Retain original schema for rollback, keep all audit and financial records.
Only after all gates and independent exact-code review install the approved
controller separately under release lock, compare hashes and follow ordinary
delivery. Do not fabricate a receipt, overwrite the observed gateway,
disable default-deny or reset the release baseline.

## Spare physical Android checklist

Controlled spare Android device with a synthetic training identity and
isolated acceptance backend, never an active representative's real device.
Confirm exact tested/installed APK package/version/hash/signer from the
final integrated training artifact. The physical record's nine `checks`
keys, only true after actual evidence:

- `camera_and_receipt`: real photo capture, preview and private receipt;
- `offline_save`: create expense with network unavailable;
- `restart_recovery`: restart and keep durable original ID/photo/status;
- `reconnect_auto_sync`: reopen/resume/reconnect and automatically submit;
- `unchanged_replay`: lost acknowledgement/retry, exactly one record and revision;
- `approval_rejection_correction`: status and rejected correction flow;
- `identity_revocation_privacy`: user/device isolation and receipt denial;
- `sales_stock_collections_printing`: existing regression workflows and
  no expense-created sales/stock/accounting effect;
- `disabled_module`: no new entry until settings/permission are authorised.

Use the normal main-only signed Live release after pre-adoption gates. The
configured Live signer and actual public mirror still require release
verification, then a controlled higher-version Live pilot upgrade without
clearing pending app data. The module remains disabled until approved pilot.
