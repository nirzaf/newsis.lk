#!/bin/bash
set -eu
cd /opt/medusa
docker compose ps
for route in api.newsis.lk/health admin.newsis.lk/ admin.newsis.lk/app/ api.newsis.lk/app/ api.newsis.lk/admin/users/me; do
  curl -so /dev/null -w "$route %{http_code}\n" -H "Host: ${route%%/*}" -H 'X-Forwarded-Proto: https' "http://127.0.0.1:9090/${route#*/}"
done
curl -fsS https://erp.newsis.lk/api/method/ping
