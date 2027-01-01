#!/usr/bin/env bash
set -euo pipefail
cmp apps/backend/src/centre/types.ts apps/storefront/src/lib/centre/types.ts
node --check deploy/ci/centre-schema.cjs
shellcheck deploy/ci/*.sh
# This file enters a public build context. Reject registry credentials and
# variable interpolation before any application builder can start.
if grep -qEv '^(node-linker=hoisted|(network-concurrency|fetch-retries|fetch-retry-mintimeout|fetch-timeout)=[0-9]+)$' apps/backend/.npmrc; then
  echo "Unexpected backend package manager settings" >&2
  exit 1
fi
docker compose -f apps/mail/compose.yaml config --quiet
bash deploy/ci/test-bottle-gateway.sh
python3 -m compileall -q qts-sync newsis_sidebar apps/mail deploy/ci
python3 -B -m unittest discover -s deploy/ci -v
python3 -B -m unittest newsis_sidebar/tests/test_product_skus.py
PYTHONPATH=newsis-field-sales/newsis_field_sales python3 -B -m unittest discover -s newsis-field-sales/newsis_field_sales/newsis_field_sales/tests -p test_item_codes.py
python3 -B -m unittest discover -s newsis_sidebar/tests -p test_pack_units.py
python3 -B -m unittest discover -s newsis_sidebar/tests -p test_stock_approval.py
node --check newsis_sidebar/newsis_sidebar/public/js/stock-approval.js
node --test newsis_sidebar/tests/customer-sms.test.mjs newsis_sidebar/tests/raw-material.test.mjs
python3 -B -m unittest discover -s newsis_sidebar/tests -p test_order_sms.py
python3 -B -m unittest discover -s qts-sync -p "test_retail*.py"
node --test qts-sync/test_retail_finance.cjs
for script in newsis_sidebar/newsis_sidebar/retail*.js newsis_sidebar/newsis_sidebar/newsis_sidebar/page/*/*.js; do node --check "$script"; done
node qts-sync/test-uom.mjs
node --check qts-sync/p0-fixture.cjs
SYNC_DB_PASSWORD=ci docker compose -f qts-sync/compose.yaml config --quiet
VITE_MEDUSA_PUBLISHABLE_KEY=pk_ci_only docker compose -f apps/storefront/compose.yaml config --quiet
POSTGRES_PASSWORD=ci JWT_SECRET=ci COOKIE_SECRET=ci BASE_URL=http://localhost:9000 docker compose -f apps/backend/compose.yaml config --quiet
