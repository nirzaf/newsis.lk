#!/usr/bin/env bash
# Fresh, synthetic ERPNext; no external network or production configuration reaches the bench.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
name="newsis-confidential-ci-$$"
scratch="$(mktemp -d)"
# Simulate the previous installed schema: temporarily withhold only the one new
# DocType from a disposable copy, never the source checkout.
cp -R "$root/newsis-field-sales/newsis_field_sales" "$scratch/field"
relative="newsis_field_sales/field_sales/doctype/confidential_sales_request"
mv "$scratch/field/$relative" "$scratch/confidential-adoption"
net="$name-net"; bench="$name-bench"; db="$name-db"; redis="$name-redis"
erp="frappe/erpnext@sha256:0a2c23f35b509d1c98acaeb55471f2c8735e24f2d5583e3020725f77a7255f76"
database="mariadb@sha256:2b25eed044d8a905fc485627cd479a424b44561ae5f5a39b63cc3e89edbb20d8"
cache="redis@sha256:5624857f9a20b7d187dcf8d14b2aa7a5e4bf853ffb8658ceb83b6dfa74d6ab22"
cleanup() {
  docker rm -fv "$bench" "$db" "$redis" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -rf -- "$scratch"
}
trap cleanup EXIT
docker network create --internal "$net" >/dev/null
docker run -d --name "$db" --network "$net" --network-alias db -e MARIADB_ROOT_PASSWORD=synthetic-local-only "$database" \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci >/dev/null
docker run -d --name "$redis" --network "$net" --network-alias redis "$cache" >/dev/null
docker run -d --name "$bench" --network "$net" --entrypoint sleep \
  -e PYTHONPATH=/home/frappe/frappe-bench/apps/newsis_field_sales:/home/frappe/frappe-bench/apps/newsis_sidebar \
  -v "$scratch/field:/home/frappe/frappe-bench/apps/newsis_field_sales:ro" \
  -v "$root/newsis_sidebar:/home/frappe/frappe-bench/apps/newsis_sidebar:ro" "$erp" infinity >/dev/null
for _ in $(seq 1 90); do
  if docker exec "$db" healthcheck.sh --connect --innodb_initialized; then break; fi
  sleep 2
done
docker exec "$db" healthcheck.sh --connect --innodb_initialized
docker exec "$bench" bash -ec '
printf "frappe\nerpnext\nnewsis_field_sales\nnewsis_sidebar\n" > sites/apps.txt
bench set-config -g redis_cache redis://redis:6379/0
bench set-config -g redis_queue redis://redis:6379/1
bench set-config -g redis_socketio redis://redis:6379/2
bench new-site sales-test.local --db-host db --db-root-password synthetic-local-only --admin-password training-password-only --mariadb-user-host-login-scope "%" --install-app erpnext
bench --site sales-test.local set-config mute_emails 1
bench --site sales-test.local set-config field_sales_pilot 1
bench --site sales-test.local set-config allow_tests true
bench --site sales-test.local install-app newsis_field_sales
bench --site sales-test.local execute newsis_field_sales.pilot.seed
bench --site sales-test.local install-app newsis_sidebar
env/bin/python apps/newsis_field_sales/newsis_field_sales/tests/confidential_rehearsal.py before
'
mv "$scratch/confidential-adoption" "$scratch/field/$relative"
docker exec "$bench" bash -ec '
bench --site sales-test.local reload-doc field_sales doctype confidential_sales_request
bench --site sales-test.local reload-doc field_sales doctype confidential_sales_request
env/bin/python apps/newsis_field_sales/newsis_field_sales/tests/confidential_rehearsal.py after
'
# The actual controller predicate runs against the pristine isolated schema,
# then rejects each synthetic drift scenario. It never contacts production.
python3 -I - "$root" <<'PYTHON' | docker exec -i "$bench" bash -ec 'env/bin/python apps/newsis_field_sales/newsis_field_sales/tests/confidential_dormant_test.py'
import json, sys
from pathlib import Path
sys.path.insert(0,str(Path(sys.argv[1])/"deploy/ci"))
import release
schema=json.loads((Path(sys.argv[1])/release.CONFIDENTIAL_SCHEMA).read_text())
print(json.dumps({"check":release.CONFIDENTIAL_CHECK,"schema":schema}))
PYTHON
docker exec "$bench" bash -ec '
bench --site sales-test.local run-tests --module newsis_field_sales.tests.test_confidential_sales
bench --site sales-test.local execute newsis_field_sales.tests.confidential_browser_fixture.install'
docker exec -d "$bench" bash -c 'bench --site sales-test.local serve --port 8123 --noreload >/tmp/qa-server.log 2>&1'
for _ in $(seq 1 40); do
  if docker exec "$bench" env/bin/python -c 'import socket; socket.create_connection(("127.0.0.1",8123),1).close()' 2>/dev/null; then break; fi
  sleep 1
done
docker exec -i "$bench" env/bin/python - <"$root/deploy/ci/confidential-http.py"
