# NEWSIS delivery

The [NEWSIS delivery workflow](../../.github/workflows/newsis.yml) runs checks on pull requests to main, pushes to main and codex branches, and manual runs. Only a successful push event for `nirzaf/newsis.lk` on `refs/heads/main` can enter production. No human approval step is configured. A rerun of an eligible push can retry a failed release while that revision remains current.

## Release flow

1. Verify the release policy, rollback simulation, Compose files, stock arithmetic and pack units. Build and type-check the storefront and Medusa. Smoke-test the storefront health route with a disposable key. Check the Admin branding and mock email delivery with networking disabled.
2. Run Field Sales type checks, lint, unit tests, Playwright and Android builds. Compile the Android instrumentation suite. The downloadable debug APK is for training. Build distinct production and training web bundles.
3. On main, publish Medusa and the sync bridge to GHCR with commit tags. Keep both Field Sales bundles in a workflow artifact. The protected production job waits for a release receipt for the exact commit, run ID and attempt.
4. The VPS polls the public GitHub API every two minutes using outbound HTTPS. A release requires the latest main push in this repository, all four CI jobs successful and the production job in progress. The VPS checks out the matching main SHA and builds locally with the locked dependencies. GHCR images are retained as build outputs. The server needs no registry credentials or inbound deployment access. The last successful release must be an ancestor. Changes are computed across the entire gap so skipped runs do not lose updates.
5. Run the checkout and ERPNext integration tests twice on separate disposable databases with no external network, real mail or live sites. Test stale inventory, simultaneous holds, checkout, manual capture, advance, full fulfilment, replay, missing payments, missing orders and recovery. Automatic financial posting is exercised only inside the isolated test network.
6. Before switching applications, back up ERPNext with files, Medusa and the sync database. Back up the training ERP for Field Sales changes. Build the final storefront using the existing public Store key on the VPS and the ERPNext applications against the installed custom image. Verify main again, then switch only affected services. Production posting stays disabled.
7. Check the storefront, Admin, API, ERPNext, both Sales sites, stock service and bridge. On activation or health failure restore previous files and image references, restart affected services and repeat checks. Docker volumes and business transactions remain intact. Database recovery requires a separate decision.
8. Publish a plain-text receipt with the already-public Git SHA at `/assets/newsis-release-RUN-ATTEMPT.txt`. A failed attempt reports `failed-` plus the SHA. GitHub marks deployment successful only after it reads the matching receipt. Internal logs, configuration and customer data stay private.

## Deployment boundaries

| Change | Automatic action |
| --- | --- |
| apps/storefront or public | Storefront and legacy public asset mount |
| apps/backend | Medusa backend and versioned branded Admin |
| qts-sync/orders.py or checkout.py | Recreate the two Python services |
| qts-sync bridge code | Replace the bridge image |
| ERPNext custom app code | Rebuild the custom application image and refresh dependent services |
| Field Sales web | Release the separate training and live builds |
| Android | Build artifacts only |
| Documentation or CI configuration | Run checks without restarting application services |

Schema changes, patches, infrastructure, mail configuration and migration files require separate operator handling. Never remove the gate to clear a failed release. Review and apply the exceptional change separately, verify the deployed revision and reconcile the release baseline before continuing. An application rollback cannot undo a database migration.

## Operations

- Run `bash deploy/ci/check.sh`, `bash deploy/ci/commerce.sh` and `actionlint .github/workflows/*.yml` locally. The server-only staging command requires the private frozen fixtures and the matching Docker images.
- The GitHub environment `production` permits only the branch `main`. Never put a personal SSH key, production site configuration, fixture database, token or backup in the repository. The VPS trusts the GitHub repository and branch. Restrict push access accordingly.
- The root-owned `newsis-delivery.timer` and `newsis-delivery.service` run the installed files in `/opt/newsis-delivery/bin` consisting of `release.py`, `field.Dockerfile`, `stage.sh` and `staging.yaml`. Install reviewed controller changes separately and verify checksums. Inspect `systemctl status newsis-delivery.timer` and `journalctl -u newsis-delivery.service` on the VPS for deployment problems. The timer relies on public repository metadata and the anonymous GitHub API quota.
- The server reads `seeds/erp.sql.gz` and `seeds/shop.dump` under that directory. Use only isolated, mail-muted test fixtures with no transactions and no working login credentials. Test them with the current Medusa, Frappe and ERPNext images when upgrading.
- The `last` file records the last successful full SHA. The initial baseline is the previously deployed checkout revision `2901aec`. The first main update must include that commit in its ancestry. Do not squash that initial update.
- Inspect Actions for the failed job and the private release directory for `stage.log`, `backup/` and `receipt.json`. Revert the offending change through a new commit on main to roll forward. If connectivity was interrupted, check the actual running images and health before retrying. Never restore a database just to roll back code.
- Keep current and previous release directories, referenced bind mounts, images and recovery points. Monitor VPS disk and GHCR usage. Release directories are retained for operator review.
