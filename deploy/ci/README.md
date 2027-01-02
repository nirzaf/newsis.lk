# NEWSIS delivery

The [NEWSIS delivery workflow](../../.github/workflows/newsis.yml) runs checks on pull requests to main, pushes to main and codex branches, merge groups, nightly and manual runs. Only a successful push event for `nirzaf/newsis.lk` on `refs/heads/main` can enter production. No human approval step is configured. A rerun of an eligible push can retry a failed release while that revision remains current.

## Validation

See [CI performance and replay](PERFORMANCE.md) for the measured baseline, dependency graph, cache isolation, bypass for selective **testing**, job timings and validation limits. The workflow reports the selected jobs in the policies summary and checks the tested revision again in `validation`. Use that check when configuring required PR checks. Existing repository rules are unchanged.

- For a PR, run policies and telemetry first. Policies include the handbook, security configuration and release simulations. Successful policies permit the affected application jobs. A new PR event supersedes the previous run for the same PR.
- For a complete development run, choose **NEWSIS delivery → Run workflow → Run every validation**. Set `NEWSIS_FORCE_FULL=true` as a repository variable to force complete testing across events. The override cannot grant release access.
- Main, merge groups and the nightly run at 20:43 UTC always test everything. Release jobs still require a main push. Direct, intentional signing on main remains in **Field Sales verification**, separate from **NEWSIS delivery**.
- Review the workflow logs and performance summary if a check is missing. A superseded PR needs a run on its current head and base. For a candidate requiring physical acceptance evidence, use a full **PR** run on that exact candidate. A partial or manual run cannot satisfy the existing receiver.

## Release flow

1. On a full delivery run, verify the release policy, rollback simulation, Compose files, stock arithmetic and pack units. Build and type-check the storefront and Medusa. Smoke-test the storefront health route with a disposable key. Check the Admin branding and mock email delivery with networking disabled.
2. Run Field Sales type checks, lint, unit tests, Playwright and Android builds. Compile the Android instrumentation suite. The downloadable debug APK is for training. Build distinct production and training web bundles.
3. On main, publish Medusa and the sync bridge to GHCR with commit tags. Keep both Field Sales bundles in a workflow artifact. The protected production job waits for a release receipt for the exact commit, run ID and attempt.
4. The VPS polls the public GitHub API every two minutes using outbound HTTPS. A release requires the latest main push in this repository, all four original CI jobs successful and the production job in progress. The workflow now also requires the aggregate validation job before production can start. The VPS checks out the matching main SHA and builds locally with the locked dependencies. GHCR images are retained as build outputs. The server needs no registry credentials or inbound deployment access. The last successful release must be an ancestor. Changes are computed across the entire gap so skipped runs do not lose updates.
5. Run the checkout and ERPNext integration tests twice on separate disposable databases with no external network, real mail or live sites. Test stale inventory, simultaneous holds, checkout, manual capture, advance, full fulfilment, replay, missing payments, missing orders and recovery. Automatic financial posting is exercised only inside the isolated test network.
6. Before switching applications, back up ERPNext with files, Medusa and the sync database. Back up the training ERP for Field Sales changes. Build the final storefront using the existing public Store key on the VPS and the ERPNext applications against the installed custom image. Verify main again, then switch only affected services. Production posting stays disabled.
7. Check the storefront, Admin, API, ERPNext, both Sales sites, stock service and bridge. On activation or health failure restore previous files and image references, restart affected services and repeat checks. Docker volumes and business transactions remain intact. Database recovery requires a separate decision.
8. Publish a plain-text receipt with the already-public Git SHA at `/assets/newsis-release-RUN-ATTEMPT.txt`. A failed attempt reports `failed-` plus the SHA. GitHub marks deployment successful only after it reads the matching receipt. Internal logs, configuration and customer data stay private.

9. After production succeeds, record the exact deployed commit as `production-RUN_ID-ATTEMPT` before archiving. These tags match the VPS receipt identifiers. For example, `production-51005811846-2` points to [attempt 2](https://github.com/nirzaf/newsis.lk/actions/runs/51005811846/attempts/2). Existing tags must match and are never moved. Failed or skipped production jobs create no tags. The separate `source-SHA` releases keep one archive per commit.

## Deployment boundaries

| Change | Automatic action |
| --- | --- |
| apps/storefront or public | Storefront and legacy public asset mount |
| apps/backend | Medusa backend and versioned branded Admin |
| qts-sync/orders.py or checkout.py | Recreate the two Python services |
| qts-sync bridge code | Replace the bridge image |
| ERPNext custom app code | Rebuild the custom application image and refresh dependent services |
| Field Sales web, including the shared screens in apps/mobile/src | Release the separate training and live builds |
| Field Sales native project in apps/mobile/android | Build artifacts only |
| Documentation or CI configuration | Run checks without restarting application services |

Schema changes, patches, infrastructure, mail configuration and migration files require separate operator handling. Never remove the gate to clear a failed release. Review and apply the exceptional change separately, verify the deployed revision and reconcile the release baseline before continuing. An application rollback cannot undo a database migration.

For the 31 December bottle-return schema gate, see the [incident handoff and read-only release preflight](bottle-schema-handoff.md).

## Operations

- Run `bash deploy/ci/check.sh`, `bash deploy/ci/commerce.sh` and `actionlint .github/workflows/*.yml` locally. The server-only staging command requires the private frozen fixtures and the matching Docker images.
- The GitHub environment `production` permits only the branch `main`. Never put a personal SSH key, production site configuration, fixture database, token or backup in the repository. The VPS trusts the GitHub repository and branch. Restrict push access accordingly.
- The root-owned `newsis-delivery.timer` and `newsis-delivery.service` run the installed files in `/opt/newsis-delivery/bin` consisting of `release.py`, `retire_source.py`, `field.Dockerfile`, `stage.sh` and `staging.yaml`. Install reviewed controller changes separately and verify checksums. Inspect `systemctl status newsis-delivery.timer` and `journalctl -u newsis-delivery.service` on the VPS for deployment problems. The timer relies on public repository metadata and the anonymous GitHub API quota.
- The server reads `seeds/erp.sql.gz` and `seeds/shop.dump` under that directory. Use only isolated, mail-muted test fixtures with no transactions and no working login credentials. Test them with the current Medusa, Frappe and ERPNext images when upgrading.
- The `last` file records the last successful full SHA. The initial baseline is the previously deployed checkout revision `2901aec`. The first main update must include that commit in its ancestry. Do not squash that initial update.
- Inspect Actions for the failed job and the private release directory for `stage.log`, `backup/` and `receipt.json`. Revert the offending change through a new commit on main to roll forward. If connectivity was interrupted, check the actual running images and health before retrying. Never restore a database just to roll back code.
- Keep the active checkout, all referenced bind mounts, images and recovery points. Monitor VPS disk and GHCR usage. Release metadata is retained for operator review.

## Source backups on GitHub

After a main deployment receives its matching VPS acknowledgement, the archive job creates a [GitHub Release](https://github.com/nirzaf/newsis.lk/releases) tagged `source-FULL_SHA`. It publishes `newsis-FULL_SHA.tar.gz` and `SHA256SUMS` from the exact tracked Git revision. It downloads both, verifies the tag and checksum, and compares the uncompressed archive against Git. It never reads VPS files. A failed archive job leaves the working deployment in place. Check the production job separately.

1. Find the successful production job and copy its full commit ID. Match the release tag to that ID.
2. Download both assets into an empty directory. Run `shasum -a 256 -c SHA256SUMS` before unpacking. Inspect the archive using `tar -tzf newsis-FULL_SHA.tar.gz`. Replace FULL_SHA with the actual ID.
3. For a source recovery use the matching Git revision or extract the checked archive in an isolated directory. Rebuild with its lockfiles. Use the normal release process for deployment. Source archives contain neither Git history nor the database state.
4. To repair a missing archive, first confirm the production receipt and commit on main. From a trusted local clone use `bash deploy/ci/archive-source.sh FULL_SHA` with authorised GitHub access. The script checks existing assets without overwriting them. Investigate a mismatched tag or incomplete draft before retrying.

Keep database dumps, ERPNext file backups, private configuration, transaction records, release receipts and recovery logs on the protected VPS. Never attach Docker exports, live folders or server-generated files to a public release. Preserve any checkout used by a running service or its Compose configuration. A clean, unused checkout can be retired once its GitHub backup is verified. A source archive cannot replace a database restore point.

The VPS controller calls `retire_source.py` after a successful release, under the deployment lock. It processes only earlier release checkouts with matching receipts, a clean Git state and a verified public archive. It preserves active Docker bind mounts, Compose references, modified worktrees and checkouts without a matching backup. It compares the downloaded checksum and the uncompressed archive with a fresh Git export. It saves generated release acknowledgement files beside the receipt before retiring the redundant `src` directory. The next successful release retries skipped checkouts.

Run `python3 -I /opt/newsis-delivery/bin/retire_source.py` for a read-only check. Use `--apply` only for authorised cleanup. If an older override refers to a retired source directory during recovery, restore the checked source to that exact path before restarting services. Do not remove the adjacent backup directory, application images or volumes.

## Storefront Centre schema

The operator handles the first adoption separately, after the reviewed PR passes. The pull worker has no schema write step against production.

1. Verify the PR head against the release baseline. Review both migration **up** methods, their snapshots, `centre-schema.cjs`, and the access bootstrap. Confirm only one eligible Medusa user and no existing Centre data for the initial installation. Obtain specific authorisation before proceeding.
2. Build the backend from that exact Git revision. Under the delivery lock, create a private custom-format PostgreSQL dump outside all checkouts and validate the archive with `pg_restore`. Preserve the previous controller files.
3. Run the reviewed `centre-schema.cjs` on stdin with `node -` in the candidate backend image with `NEWSIS_SCHEMA=centre-v1` and the production database supplied by the operator. This scoped MikroORM migrator loads only `Migration20261227154120` and `Migration20261227154240`, in one transaction. It refuses an incomplete schema. Confirm both ledger entries and the three tables. A repeat is a read-only check. Never invoke an unscoped migration or a down migration to perform this update.
4. Execute `medusa exec ./src/scripts/initialise-storefront.js` from the candidate image on the private network. The bootstrap only grants the first Centre administrator when the access ledger is empty and there is exactly one Medusa user. Verify the active user's assignment and zero new campaigns. Do not load test fixtures or demonstration content.
5. Only after verification, install the four reviewed files at their exact repository-relative paths under the protected `/opt/newsis-delivery/verified-schema/` directory, outside the candidate checkout. Independently install the reviewed `release.py`, `stage.sh` and `centre-schema.cjs` into the operator bin directory. Check hashes. The controller checks file bytes and live migration evidence before staging. New or different migrations still stop delivery. The staging script applies the two migrations only to isolated copies of the frozen shop fixture.
6. Merge through normal checks. Verify both staging passes, the production receipt, the public snapshot and original campaigns. Check Admin assets and the persistent static volume. Revert application code separately if needed. Retain the additive tables and the backup.

### Image settings operator update

After green PR checks, verify the current controller hashes and back up Medusa under the release lock. Verify the dump. With the reviewed candidate backend image, supply the protected database environment and run `node -` with `deploy/ci/centre-schema.cjs` on stdin and `NEWSIS_SCHEMA=centre-image-v1`. This separate scope requires the Centre base schema and applies only Migration20261228175339. Repeat to verify. Confirm the unique revision index, table and migration ledger. Keep the additive table on rollback.

Preserve the previous operator files. Install the reviewed image migration and updated Centre Media snapshot in the protected verified-schema tree, retaining the other three receipts. Install and compare the reviewed centre-schema.cjs, stage.sh and release.py in the operator bin directory. Check centre_applied before merging. Staging applies the base and image scopes separately to both disposable fixtures.

### Social posting operator update

After green PR checks, verify the current controller hashes and back up Medusa under the release lock. Verify the dump. With the reviewed candidate backend image, supply the protected database environment and run `node -` with `deploy/ci/centre-schema.cjs` on stdin and `NEWSIS_SCHEMA=centre-social-v1`. This separate scope requires the Centre base schema and applies Migration20270101213900 and Migration20270102191500, adding the additive `storefront_social_post` audit/idempotency table and `storefront_social_connection` (encrypted Facebook/Instagram connection). Repeat to verify. Confirm the unique idempotency index, table and migration ledger. Keep the additive table on rollback.

Preserve the previous operator files. Install the reviewed social migration and updated Storefront Centre snapshot in the protected verified-schema tree, retaining the other receipts. Install and compare the reviewed centre-schema.cjs, stage.sh and release.py in the operator bin directory. Check centre_applied before merging. Staging applies the base, image and social scopes separately to both disposable fixtures. Facebook/Instagram posting stays disabled until the operator sets the `NEWSIS_META_*` server variables described in `docs/social-posting.md`; `NEWSIS_SOCIAL_AUTO_POST=1` additionally enables automatic posting when offers are published.

### Bottle return DocTypes operator update

The release worker accepts the nine bottle return DocType files listed in `BOTTLE_SCHEMA` only when they match the operator's copies byte for byte and the DocTypes exist on both the live and training ERPNext sites. Any other DocType change still stops delivery.

1. Under the release lock, back up both ERPNext sites, Medusa and the sync database. Verify the dumps.
2. Build the ERPNext image from the exact main revision. Rehearse on isolated copies of both databases. Confirm that existing tables are unchanged apart from the DocType metadata and that a repeat changes nothing.
3. Load only these DocTypes with `frappe.reload_doc`, child tables first, on training and then live. Never run an unscoped `bench migrate` for this update.
4. Install the reviewed JSON files at their repository-relative paths under `/opt/newsis-delivery/verified-schema/`. Preserve the previous `release.py`, install the reviewed one and compare hashes.
5. Merge through normal checks. Bottle returns stay inactive until a System Manager enables **Bottle Return Settings**. Keep the additive tables on rollback.

### Insights 3.52.2 operator installation

Build the pinned deploy/ci/insights.Dockerfile with the source archive specified
in the file and tag it newsis/erpnext:insights-3.52.2. Preserve the old base.
Check dependency consistency and the frontend and dashboard island assets.
Install the reviewed release.py on the operator host before the ERP release.
The image includes the app code only. After staged checks and a verified site
backup, schedule maintenance, register insights in sites/apps.txt once and
install it with bench on the intended site. Keep System Settings → Dashboards
on Classic for Active Business Customers and Field Sales Bank. Verify the
Insights Selling totals separately for both sales and combined finance roles.
Keep Website Retail and accounting access intact. Preserve the backup and
previous image and controller. After schema changes an image rollback alone
is insufficient.
