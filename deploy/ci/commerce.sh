#!/usr/bin/env bash
set -euo pipefail
docker build -t newsis-bridge:ci qts-sync
docker run --rm --network none newsis-bridge:ci node --import tsx -e 'import("./policy.ts")'
bash deploy/ci/test-bridge.sh
docker build -t newsis-backend:ci apps/backend
docker run --rm --network none -w /app newsis-backend:ci node_modules/.bin/tsc --noEmit
# Exercise the cron parser interface used by Medusa's scheduler.
docker run --rm --network none -w /app newsis-backend:ci node -e '
  const schedule = require("node-schedule")
  const job = schedule.scheduleJob({rule:"*/5 * * * *", tz:"Asia/Colombo"}, () => {})
  if (!job || job.nextInvocation().getMinutes() % 5 !== 0) throw Error("Invalid cron schedule")
  job.cancel()
'
docker run --rm --network none -e NEWSIS_MAIL_TOKEN=fixture \
  -v "$PWD/apps/backend/tests/transactional-mail.cjs:/app/.medusa/server/test.cjs:ro" newsis-backend:ci node test.cjs
dir=$(mktemp -d)
cid=$(docker create newsis-backend:ci)
trap 'docker rm "$cid" >/dev/null; rm -rf "$dir"' EXIT
docker cp "$cid:/app/.medusa/server/public/admin" "$dir/original-admin"
cp apps/backend/{brand.py,english.py,newsis.png} "$dir/"
(cd "$dir" && python3 brand.py && test -s qts-stage/index.html)
