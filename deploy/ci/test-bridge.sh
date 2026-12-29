#!/usr/bin/env bash
# Boot the real bridge against disposable Redis and PostgreSQL. Stub only the
# external catalogue reconciliation so the test cannot reach production.
set -euo pipefail
fixture=$(mktemp -d)
net="bridge-test-$(basename "$fixture")"
cleanup() {
  docker rm -fv "$net-app" "$net-db" "$net-redis" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null
  rm -rf "$fixture"
}
docker network create --internal "$net" >/dev/null
trap cleanup EXIT
chmod 755 "$fixture"
echo '{}' > "$fixture/erp"
echo fixture > "$fixture/qts"
echo fixture > "$fixture/hook"
cat > "$fixture/sync.ts" <<'EOF'
export async function reconcile(db, id, projection, checkStock) {
  if (projection.fixture !== true) throw Error("Wrong projection")
  await checkStock()
  return {issues: []}
}
EOF
chmod 644 "$fixture"/*
docker run -d --network "$net" --name "$net-redis" --network-alias queue redis:8.6-alpine >/dev/null
docker run -d --network "$net" --name "$net-db" --network-alias db -e POSTGRES_PASSWORD=fixture postgres:17-alpine >/dev/null
for _ in {1..30}; do
  if docker exec "$net-db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker exec "$net-redis" redis-cli set qts:projection '{"fixture":true}'
docker run -d --network "$net" --name "$net-app" -e PGHOST=db -e PGUSER=postgres -e PGPASSWORD=fixture \
  -v "$fixture:/run/qts:ro" -v "$fixture/sync.ts:/app/sync.ts:ro" "${1:-newsis-bridge:ci}" >/dev/null
docker exec "$net-app" node --input-type=module -e '
  const url = "http://127.0.0.1:3100"
  for(let i=0;i<30;i++){
    if(await fetch(url+"/health").then(r=>r.ok).catch(()=>false)) break
    await new Promise(r=>setTimeout(r,500))
  }
  if(!(await fetch(url+"/health")).ok) throw Error("Startup projection failed")
  for (const path of ["catalogue-changed", "catalogue-changed", "catalogue-saved"]) {
    if ((await fetch(url+"/"+path,{method:"POST"})).status!==202) throw Error("Catalogue wake failed")
  }
' || { docker logs "$net-app"; exit 1; }
test "$(docker exec "$net-redis" redis-cli exists qts:projection)" = 1
test "$(docker exec "$net-redis" redis-cli llen qts:catalogue-wake)" = 1
test "$(docker exec "$net-redis" redis-cli llen qts:wake)" = 0
docker exec "$net-app" node --input-type=module -e '
  const url = "http://127.0.0.1:3100"
  for(let i=0;i<2;i++){
    if((await fetch(url+"/orders-changed",{method:"POST"})).status!==202) throw Error("Wake failed")
  }
' || { docker logs "$net-app"; exit 1; }
test "$(docker exec "$net-redis" redis-cli exists qts:projection)" = 0
test "$(docker exec "$net-redis" redis-cli llen qts:wake)" = 1
echo "Bridge startup, stock recheck, invalidation and duplicate wake passed"
