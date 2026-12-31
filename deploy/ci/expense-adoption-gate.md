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
  explicitly persisted Settings Enabled = 0 and Pause new entries = 0
  (read-only Single rows, no import from not-yet-deployed controller);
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
scoped four-DocType reload, not a blanket migrate; use the authorized
candidate maintenance context to explicitly save Settings Enabled = 0 and
Pause new entries = 0. The previous application is still running, so the
pre-activation gate checks persisted rows and exact metadata without
importing a not-yet-deployed DocType controller. Never copy candidate code
over the running application's source merely to make this check pass.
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

## Explicitly owner-approved deferred-device normal release (alternative)

The strict `field-expense-v2` receipt above remains the default and is
unchanged in substance. A normal release with physical acceptance deferred
requires a **different**, narrowly scoped receipt, and only after documented
owner authorization of that exact exception. This alternative does NOT
assert that a physical handset passed and does NOT waive any independent
review, exact candidate/CI, isolated/gateway acceptance, fresh recovery,
schema, actual mounted policy, maintenance, rollback, previous Android
mirror or normal Live signing requirement. It cannot authorize an unsigned
APK for use. Repository-only preflight remains default-deny.

Use `scope: "field-expense-v3-deferred-device"` in the protected adoption
receipt. Keep every other field, file hash and required evidence above. In
`evidence`, replace **only** `physical_android` with a protected reference
named `deferred_android`. Both keys together, omission, self-asserted green
CI or a mismatched scope fail closed. The deferred record has precisely the
following keys (all hashes/identifiers, dates and evidence references below
are placeholders; never install this example):

```json
{
  "scope": "expense-deferred-physical-v1",
  "candidate_commit": "<reviewed exact candidate commit>",
  "candidate_tree": "<reviewed exact candidate tree>",
  "decision": "owner-approved-normal-release-with-deferred-physical-acceptance",
  "physical_status": "pending-post-release",
  "approved_at": 0,
  "deadline_seconds": 604800,
  "deadline_start": "verified-signed-live-and-authorized-expense-availability",
  "owner_approval": "<protected explicit written owner decision>",
  "independent_review": "<protected exact-candidate independent review>",
  "post_release_plan": "<protected actual plan>",
  "training_apk": "<retained actual CI APK file>",
  "training_provenance": "<actual CI training metadata file>",
  "live_provenance": "<actual CI Live build metadata file>",
  "ci_artifacts": {
    "newsis-field-training": {"id": 0, "archive": "<actual downloaded GitHub ZIP>"},
    "newsis-live-build-provenance": {"id": 0, "archive": "<actual downloaded GitHub ZIP>"}
  }
}
```

Replace each reference placeholder with the actual private
`{"path": "...", "sha256": "..."}` object described above. The owner
decision explicitly authorizes real production use, all existing eligible
representatives, and handset verification **after** release, not a general
waiver or confirmation of a passed test. The operator and independent
reviewer record their review of that decision, exact candidate, recovery,
remaining risk and post-release checks. The approval timestamp is actual and must precede adoption. The maximum
waiting interval is exactly seven days (604800 seconds) from **verified
signed Live release and actual authorized expense availability**, not from
CI, merge, or schema adoption. No absolute deadline is invented before
availability. After both conditions are verified, the operator records the
actual availability time (the later of the two events), actual signed
package/code/hash, the activation evidence, the due UTC timestamp exactly
604800 seconds later, and durable follow-up. Do not repeatedly re-date an
uncompleted deferral to treat it as acceptance.

The protected post-release plan JSON has exactly these keys:
`scope: "expense-post-release-device-plan-v1"`, `candidate_commit`,
`candidate_tree`, `live` (the exact live package/version object from the
candidate), `deadline_seconds` (604800), `deadline_start` (same fixed
start condition), `checks` (each of the nine
checklist keys above mapped to the literal string `"pending"`), and
`disable_and_recover` (a protected reference to the actual approved
disable/recovery procedure, including responsible operator and escalation).
The actual acceptance must be recorded separately, after physical exercise,
with the precise installed signed Live artifact, relevant version, signer,
SHA-256, device scope, checks and evidence; never change the historical
deferred receipt to simulate a prior physical pass.

Download the **original GitHub artifact archives** from the successful
exact candidate NEWSIS delivery pull-request run (not a repacked ZIP),
e.g. using authorised GitHub CLI `gh api repos/nirzaf/newsis.lk/actions/artifacts/ID/zip`
with private output. Check the actual public GitHub run/attempt/jobs and
artifact IDs/digest/length. Retain both original archives and corresponding
exact extracted training APK, training-provenance JSON and Live-provenance
JSON in the private evidence directory. The controller checks the actual
GitHub run head, repository, workflow, completion, required job conclusions,
artifact names/IDs/archive digest/size, and actual file bytes within those
archives in addition to the protected refs and exact source tree.
The new `newsis-live-build-provenance` CI artifact is **metadata only**
for the nondebug unsigned Live build and deliberately contains no Live APK.
The existing unsigned signing input remains trusted-main-only. This metadata
is not proof of signing, distribution or physical exercise.

After the normal verified main release, verify its signed higher-version
Live APK through the existing configured-certificate signing job, deployed
source receipt and the actual public Android manifest/download hash.
Keep `Field Expense Settings.enabled` off throughout adoption and rollout
verification. The authorised System Manager may then set real expense
categories, optional limits, receipt and editing policy, and distinct
approval permissions with business approval; enable the module for normal
eligible reps via existing RBAC once that policy is ready. Do not invent
categories, approve rules, enable global automatic approval, grant new roles
or treat expense approval as accounting payment. Existing sales, stock,
collections and payment workflows remain separate.

Send the actual signed update via the normal Live update channel; preserve
existing app data and pending work. Observe status, security and financial
regressions promptly. Follow the nine physical checklist checks with the
client using authorised activity; avoid fabricated accounting activity on
live data. Real expenses may be recorded under approved business policy.
Do not create dummy real financial transactions, expose private receipts or
test another identity without authority. Keep synthetic or controlled fault
injection on isolated environments. If a material defect occurs, pause new
entries via **Field Expense Settings → Pause new expense entries (keep
reviews and history)**, leaving Enabled on. Preserve original
UUIDs/records/receipts, reconcile
using approved review, and perform the existing verified rollback or a
forward fix. If the post-release acceptance deadline is missed, notify the
owner and set that same new-entry pause flag pending review; do not turn off
the whole module. Existing server-confirmed write replay, history/private
receipts, authorized reviews and permitted corrections remain available.
An unaccepted original receives a distinct HTTP 423, is durably held without
retry spam or deletion and automatically resumes the same UUID only when
authorized access reopens. An offline device may retain a locally saved
original while unaware of the pause, but cannot create a server record while
paused. No automatic reopening or indefinitely renewed implied approval.

The private actual production receipt records the selected adoption scope,
candidate commit/tree, adoption receipt digest, physical status and
(for this alternative) deadline interval/start condition with status
pending verified availability. The actual calculated due date belongs to
the separate protected activation evidence and durable follow-up. Its
public counterpart remains the normal
exact deployment revision only. Do not refer to device acceptance as passed
until actual signed-handset evidence and independent review are complete.
