#!/usr/bin/env bash
# Synthetic upstream, private Docker network, no published ports or real accounts.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d)"
network="newsis-bottle-policy-$$"
image="nginx:stable-alpine"
backend="$network-backend"; gateway="$network-gateway"
cleanup() {
  docker rm -f "$gateway" "$backend" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -f "$tmp/backend.conf"; rmdir "$tmp"
}
trap cleanup EXIT
cat >"$tmp/backend.conf" <<'CONF'
server {
  listen 8000;
  location / {
    # Never a production identity; models a denial and a successful read.
    add_header X-Synthetic-Backend yes always;
    if ($http_x_synthetic_role != "desk") { return 403; }
    return 204;
  }
}
CONF
docker network create --internal "$network" >/dev/null
docker run -d --name "$backend" --network "$network" --network-alias backend \
  -v "$tmp/backend.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
for config in production sales; do
  docker run -d --name "$gateway" --network "$network" \
    -v "$root/newsis-field-sales/deploy/$config.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
  docker exec "$gateway" nginx -t
  docker exec "$gateway" curl --retry 10 --retry-connrefused --max-time 5 -sS -o /dev/null http://127.0.0.1/
  check() {
    local method="$1" route="$2" expected="$3" relayed="$4" headers
    shift 4
    headers="$(docker exec "$gateway" curl -sS --max-time 6 -X "$method" -o /dev/null -D - \
      "http://127.0.0.1/api/method/newsis_field_sales.api.v1.${route}" "$@")"
    if ! grep -Eq "^HTTP/1.1 ${expected} " <<<"$headers"; then
      echo "$config $method $route expected $expected: $(head -n 1 <<<"$headers")" >&2; return 1
    fi
    if grep -qi '^X-Synthetic-Backend:' <<<"$headers"; then
      [[ "$relayed" == true ]]
    else
      [[ "$relayed" == false ]]
    fi
  }
  workspace=(-H 'X-Newsis-Workspace: production'); desk=(-H 'X-Synthetic-Role: desk')
  for read in bottle_desk 'bottle_report?report=vehicle_stock'; do
    check GET "$read" 204 true "${workspace[@]}" "${desk[@]}"
    check GET "$read" 403 true "${workspace[@]}"
    check POST "$read" 405 false "${workspace[@]}" "${desk[@]}"
    if [[ "$config" == production ]]; then check GET "$read" 403 false "${desk[@]}"; fi
  done
  for write in bottle_accept bottle_inspect bottle_reverse bottle_reject bottle_value; do
    check POST "$write" 404 false "${workspace[@]}" "${desk[@]}"
  done
  check GET bottle_unknown 404 false "${workspace[@]}" "${desk[@]}"
  docker rm -f "$gateway" >/dev/null
done
echo 'Live and training routing contracts passed (private synthetic upstream).'
