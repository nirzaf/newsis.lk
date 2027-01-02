#!/usr/bin/env bash
# Server-side only. Both databases are private, frozen test fixtures.
set -euo pipefail
src=$(realpath "$1")
seeds=$(realpath "$2")
tools=$(dirname "$(realpath "$0")")
test -s "$seeds/erp.sql.gz" && test -s "$seeds/shop.dump" || exit 1
tmp=$(mktemp -d /var/tmp/newsis-stage-XXXXXXXX)
cd "$tmp"
umask 022
export COMPOSE_PROJECT_NAME
COMPOSE_PROJECT_NAME="newsis-stage-$(openssl rand -hex 6)"
cp "$tools/staging.yaml" compose.yaml
cleanup() {
  docker compose down --volumes --timeout 4 >/dev/null 2>&1 || return 1
  rm -rf -- "$tmp"
}
trap cleanup EXIT
mkdir -p init tools code sites/preview.local/{logs,private/files,public/files}
cp "$seeds/erp.sql.gz" init/
chmod 444 init/erp.sql.gz
cp "$src"/qts-sync/{test_p0,test_holds,test_checkout_e2e,orders,checkout}.py code/
cp "$src/newsis_sidebar/newsis_sidebar/commerce.py" .
cp "$src/qts-sync/p0-fixture.cjs" tools/seed.js
chmod 644 code/*.py commerce.py tools/seed.js
printf '%s\n' frappe erpnext hrms newsis_sidebar >sites/apps.txt
python3 - <<'PY'
import secrets, json, pathlib
pw = secrets.token_hex(24)
pathlib.Path("dbpw").write_text(pw)
pathlib.Path("sites/preview.local/site_config.json").write_text(json.dumps(dict(
    db_name="preview", db_password=pw, db_host="order-check-db", db_type="mariadb",
    mute_emails=1, pause_scheduler=1, redis_cache="redis://queue:6379/1",
    redis_queue="redis://queue:6379/2", redis_socketio="redis://queue:6379/3")))
pathlib.Path("fixture.env").write_text(
    f"DATABASE_URL=postgres://medusa:{pw}@pg:5432/medusa\nREDIS_URL=redis://queue:6379\n"
    f"JWT_SECRET={secrets.token_hex(32)}\nCOOKIE_SECRET={secrets.token_hex(32)}\nNODE_ENV=production\n")
PY
chmod 444 dbpw
chown -R 1000:1000 sites tools
dc() { docker compose "$@"; }
erp() { dc exec -T -e P0_FIXTURE=isolated -e QTS_AUTO_POST="$mode" erp env/bin/python -u "/opt/p0/$1.py" "${@:2}"; }
for mode in 0 1; do
  dc up -d --wait --wait-timeout 150 pg queue order-check-db erp
  dc exec -T pg pg_restore --no-owner --no-acl --exit-on-error -U medusa -d medusa < "$seeds/shop.dump"
  if [[ -f "$src/apps/backend/src/modules/storefront/migrations/Migration20261227154120.ts" ]]; then
    dc run --rm -T --no-deps -e NEWSIS_SCHEMA=centre-v1 medusa-app-1 node - < "$tools/centre-schema.cjs"
  fi
  if [[ -f "$src/apps/backend/src/modules/centre-media/migrations/Migration20261228175339.ts" ]]; then
    dc run --rm -T --no-deps -e NEWSIS_SCHEMA=centre-image-v1 medusa-app-1 node - < "$tools/centre-schema.cjs"
  fi
  if [[ -f "$src/apps/backend/src/modules/storefront/migrations/Migration20270101213900.ts" ]]; then
    dc run --rm -T --no-deps -e NEWSIS_SCHEMA=centre-social-v1 medusa-app-1 node - < "$tools/centre-schema.cjs"
  fi
  dc up -d --wait --wait-timeout 210 medusa-app-1 newsis-checkout-stock
  dc exec -T -e P0_FIXTURE=isolated medusa-app-1 medusa exec ./tools/seed.js >seed.log 2>&1
  dc exec -T erp sh -c 'umask 077; cat >/tmp/fixture.json' <tools/context.json
  erp test_p0
  erp test_checkout_e2e checkout
  dc exec -T -e P0_FIXTURE=isolated -e P0_CAPTURE="$(dc exec -T erp cat /tmp/payment-id)" medusa-app-1 medusa exec ./tools/seed.js >capture.log 2>&1
  erp test_checkout_e2e capture
  erp test_checkout_e2e fulfilled
  erp test_checkout_e2e discrepancies
  erp test_holds
  dc down --volumes --timeout 4
  rm -f tools/context.json
done
