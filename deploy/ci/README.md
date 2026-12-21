# NEWSIS delivery

The [NEWSIS delivery workflow](../../.github/workflows/newsis.yml) runs checks on pull requests to main, pushes to main and codex branches, and manual runs. Only a successful push event for `nirzaf/newsis.lk` on `refs/heads/main` can enter production. No human approval step is configured. A rerun of an eligible push can retry a failed release while that revision remains current.

## Release flow

1. Verify the release policy, rollback simulation, Compose files, stock arithmetic and pack units. Build and type-check the storefront and Medusa. Smoke-test the storefront health route with a disposable key. Check the Admin branding and mock email delivery with networking disabled.
2. Run Field Sales type checks, lint, unit tests, Playwright and Android builds. Compile the Android instrumentation suite. The downloadable debug APK is for training. Build distinct production and training web bundles.
3. On main, publish Medusa and the sync bridge to GHCR with commit tags. Transfer the Field Sales web artifact from the same workflow run after verifying its SHA-256 digest. Only the production job has access to the protected SSH identity. It sends the exact SHA and image digests, with a short-lived read token over standard input. No GitHub runner has an interactive deployment shell.
4. The VPS serializes releases and compares the current public main tip with the requested SHA. The last successful release must be an ancestor. Changes are computed across the entire gap so skipped runs do not lose updates. A failed image digest check stops the release.
5. Run the checkout and ERPNext integration tests twice on separate disposable databases with no external network, real mail or live sites. Test stale inventory, simultaneous holds, checkout, manual capture, advance, full fulfilment, replay, missing payments, missing orders and recovery. Automatic financial posting is exercised only inside the isolated test network.
6. Before switching applications, back up ERPNext with files, Medusa and the sync database. Back up the training ERP for Field Sales changes. Build the final storefront using the existing public Store key on the VPS and the ERPNext applications against the installed custom image. Verify main again, then switch only affected services. Production posting stays disabled.
7. Check the storefront, Admin, API, ERPNext, both Sales sites, stock service and bridge. On activation or health failure restore previous files and image references, restart affected services and repeat checks. Docker volumes and business transactions remain intact. Database recovery requires a separate decision.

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
- The GitHub environment `production` permits only the branch `main`. Its secret `NEWSIS_DEPLOY_KEY` is dedicated to the forced command. `NEWSIS_KNOWN_HOST` pins the verified ED25519 host key. Never put a personal SSH key, production site configuration, fixture database, token or backup in the repository.
- The VPS owns `/opt/newsis-delivery/bin/{release.py,stage.sh,staging.yaml}`. A workflow cannot overwrite these trusted files. Install reviewed updates separately and compare their checksums. Keep the restricted SSH entry tied to the installed script and keep the parent directory private.
- The server reads `seeds/erp.sql.gz` and `seeds/shop.dump` under that directory. Use only isolated, mail-muted test fixtures with no transactions and no working login credentials. Test them with the current Medusa, Frappe and ERPNext images when upgrading.
- The `last` file records the last successful full SHA. The initial baseline is the previously deployed checkout revision `2901aec`. The first main update must include that commit in its ancestry. Do not squash that initial update.
- Inspect Actions for the failed job and the private release directory for `stage.log`, `backup/` and `receipt.json`. Revert the offending change through a new commit on main to roll forward. If connectivity was interrupted, check the actual running images and health before retrying. Never restore a database just to roll back code.
- Keep current and previous release directories, referenced bind mounts, images and recovery points. Monitor VPS disk and GHCR usage. Release directories are retained for operator review.
