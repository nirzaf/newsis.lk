# Storefront Centre test procedure

Run in `apps/backend` with the pinned pnpm dependencies, FFmpeg and ffprobe. Use a disposable PostgreSQL database called `isolated` at `127.0.0.1:55749` and a separate local Redis instance. Set `DATABASE_URL`, `REDIS_URL`, disposable `JWT_SECRET` and `COOKIE_SECRET` and no mail, ERP or telemetry variables. Never reuse live configuration.

```sh
export NEWSIS_CENTRE_LOCAL=1 NODE_ENV=development
export NEWSIS_TEST_FIXTURE="$(mktemp -d)/roles.json"
node_modules/.bin/medusa db:migrate
node_modules/.bin/medusa exec ./tests/centre-fixture.cjs
node_modules/.bin/medusa develop --host localhost --port 9000
```

Run the following from a second shell with the same fixture path. The tests save and publish in the disposable store, restore the original content, exercise concurrent writes and test a short-lived automatic campaign. Do not run them concurrently. The private fixture contains generated credentials. Never upload it.

```sh
node tests/centre-http.cjs "$NEWSIS_TEST_FIXTURE"
python3 tests/catalogue-http.py "$NEWSIS_TEST_FIXTURE"
node tests/image-http.cjs "$NEWSIS_TEST_FIXTURE"
NODE_PATH="$PWD/../../newsis-field-sales/node_modules" node tests/image-browser.cjs "$NEWSIS_TEST_FIXTURE"
node tests/centre-deals-http.cjs "$NEWSIS_TEST_FIXTURE"
node -r ts-node/register/transpile-only --test tests/centre-deals.cjs tests/centre-media.cjs tests/centre-schedule.cjs src/admin/centre/admin.test.cjs
```

For a browser check, start the local Vite shop at `http://localhost:5194` with its local public key and the backend URL `http://localhost:9000`. Open `/app/storefront` in the disposable Admin. Follow the [illustrated guide](../../../docs/storefront-centre.md) using the built-in Rose video and Earth image. Verify a draft is absent in a separate tab before publication, check a timed theme and offer across both clock boundaries with the tab open, and verify media after a restart. Confirm keyboard navigation, reduced motion, dismissal and the cart drawer on small screens.

After changing shipped artwork in the shop's `public/hero`, `public/images` or the repository's `public/assets`, regenerate the backend inventory with `node tests/centre-storefront-files.cjs --write` in `apps/backend`. Run the command without `--write` to verify the checked-in inventory. Commit the updated inventory alongside the artwork. Use a matching JPG poster for each video. Product images under the public Medusa static origin are discovered from the published online catalogue at request time.

The release integration suite separately tests stock and financial posting on private ERP fixtures in both posting modes.

## Image policy release

The browser test uses the existing Field Sales Playwright installation with Chromium. The HTTP test temporarily changes the saved limit on the disposable store. Both create synthetic uploads.

Before any authorised deployment, back up the Medusa database and review the additive Centre Media migration `Migration20261228175339`. Run the normal operator-managed Medusa migration before switching API and Admin builds. Verify the `centre_image_setting` table and revision index. No media backfill is required. Keep the table if rolling back the application. The previous version ignores it.

Keep the 30 MiB proxy limit. Native multipart requires Content-Length. Two processing slots per process limit simultaneous work. Each image has a 30-second processing budget. Recheck the native middleware ordering test on Medusa upgrades.
