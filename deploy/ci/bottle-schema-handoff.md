# Field Sales bottle returns: deployment handoff

[Operator runbook](README.md) · [Feature and controls](../../newsis-field-sales/docs/BOTTLE_RETURNS.md)

## What blocked the release

The [production job](https://github.com/nirzaf/newsis.lk/actions/runs/52913599304/job/163820573323) received a failure receipt for `ccb9d3b`. Its documentation-only PR #75 followed #74, whose production job also failed. The last verified release tag for this incident was [production-52813869395-1](https://github.com/nirzaf/newsis.lk/tree/production-52813869395-1). The controller compares that deployed commit to the **entire** candidate, not only to its parent. The range includes nine new Frappe DocTypes. The controller rejects the first DocType JSON before staging; a passing application build and the default-off settings do not authorise a schema change. The public receipt intentionally omits the private exception. On the authorised host, match the service journal to the run and attempt to rule out an earlier host failure; do not post private logs.

Read-only, from a trusted checkout with both commits available:

```sh
python3 -B deploy/ci/release_preflight.py \
  44ebdc3c04b6387b0ef0a383040b87b7ef54411f \
  ccb9d3bccca24a68723c9ce64190feccb50bbd98
```

This range has 64 changed paths and nine paths requiring operator review: Bottle Inspection, Bottle Inspection Item, Bottle Return, Bottle Return Item, Bottle Return Settings, Bottle Transfer, Bottle Transfer Item, Bottle Type and Bottle Vehicle Warehouse. Exit 2 means **operator evidence required**, 1 means invalid range or Git failure, and 0 means no guarded paths in this offline preview. No result certifies production readiness. The tool does not contact the VPS, read production data, change Git or check out a candidate. Run it from the trusted policy revision that matches the installed controller, not from unreviewed PR code. For a newer head, re-read the last verified production SHA and recompute the entire range.

## Operator update for this incident

[PR #76](https://github.com/nirzaf/newsis.lk/pull/76) implements the narrow controller exception; do not implement another exception or repeat schema work blindly. Its author reports backups, rehearsal and schema adoption on training and live. These are operator-reported actions, not evidence that the new controller has been installed or that the feature is live. Check the existing recovery records first.

For PR head `bb87ef7f50f3f8aacbaac5de8dfd6b2558257b25`, the reviewed repository bytes of `deploy/ci/release.py` have SHA-256 `630f3452d400c52bb666530969270b0ab2c610d0cf4f1ea7032dac8ca36d408a`. On the deployment host, compare that with `sha256sum /opt/newsis-delivery/bin/release.py`. Also check the protected copies of the nine JSON files against the reviewed candidate and confirm the live **and** training metadata and actual tables, keeping Bottle Return Settings disabled. If the PR changes, recompute the expected hash at its new reviewed head. If they differ, stop: only the authorised operator should preserve the old file, install the reviewed controller under the delivery lock and verify the new hash. Keep backups and public release verification separate.

## Safe recovery decisions

1. **Confirm before writing.** Check the installed controller revision, private `newsis-delivery.service` journal, current release receipt and baseline, production and training site IDs, exact staged code and affected services. A missing stage log can be expected for a policy rejection. Leave the feature disabled and live applications alone while investigating.
2. **Rehearse separately.** On disposable, isolated restores of the matching sites, review the complete migration plan and unrelated pending patches. Stop on any extra change. Verify backups by restoring them, apply only the explicitly approved schema scope with the reviewed app image, and run the bottle-return tests with synthetic data only. Verify all nine DocType definitions, permissions, child tables, singleton settings and their defaults. Preserve the current live release and two additional verified rollback points per application/environment.
3. **Request the operator decision.** Production/training schema adoption, site scope, maintenance window and backups require explicit sign-off. Do not run a general site migration against a live site merely because CI failed. Keep finance, inventory, valuation and feature enablement out of the schema change. Do not seed live data.
4. **Complete the controlled release.** The controller at the failed main revision had no bottle-specific acceptance path. Even a successful database migration alone will not clear the Git diff. Either implement and independently install a separately reviewed, fail-closed controller exception pinned to those nine exact schema files **and** verifying the actual state of each authorised database, or follow a separately approved full operator release and reconcile its baseline only after verifying the complete application rollout and recording the receipt. Do not skip ahead by editing `last`, writing a success receipt, or disabling the generic guard. Retry the normal workflow only against the current eligible main SHA. Confirm the matching successful receipt, all required post-release jobs, and public health separately.
5. **Rollback or defer.** If no schema change has started, leave the last verified version live. If schema work has started, stop on unexpected changes, retain evidence and backups, and have the operator decide recovery; rolling back application code does not undo a database migration. If the feature must instead be deferred, review a separate revert of the dependent code and documentation, recompute the full range and verify no unapproved migrations remain. Do not discard the feature branch or enable bottle transactions to test a deployment.
