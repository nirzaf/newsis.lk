#!/usr/bin/env bash
set -euo pipefail
# The workflow has already loaded these exact images. Keep the standalone
# entry point self-contained and never accept an implicit pre-existing tag.
case "${1:-build}" in
  build)
    docker build -t newsis-bridge:ci qts-sync
    docker build -t newsis-backend:ci apps/backend
    docker build -t newsis-mail:ci apps/mail ;;
  --loaded) ;;
  *) exit 2 ;;
esac
docker run --rm --network none newsis-mail:ci python -B -c '
from relay import unpack
_, payload = unpack(b"Subject: Fixture\n\nhello")
assert payload == {"subject": "Fixture", "text": "hello"}
'
docker run --rm --network none newsis-bridge:ci node --import tsx -e 'import("./policy.ts")'
bash deploy/ci/test-bridge.sh
keys=$(mktemp -d)
echo '{}' > "$keys/images.json"
echo '{"api_key":"fixture","api_secret":"fixture"}' > "$keys/erp"
echo fixture > "$keys/qts"
chmod 755 "$keys" && chmod 644 "$keys"/*
docker run --rm --network none -v "$keys:/run/qts:ro" -v "$PWD/qts-sync/test-made-to-order.mjs:/app/test-made-to-order.mjs:ro" \
  newsis-bridge:ci node --import tsx test-made-to-order.mjs
rm -rf "$keys"
docker run --rm --network none -w /app newsis-backend:ci node_modules/.bin/tsc --noEmit
docker run --rm --network none -w /app -v "$PWD/deploy/ci/security-dependencies.cjs:/app/security-dependencies.cjs:ro" \
  newsis-backend:ci node security-dependencies.cjs backend
docker run --rm --network none -w /app -v "$PWD/apps/backend/tests:/app/tests:ro" newsis-backend:ci \
  node -r ts-node/register/transpile-only --test tests/centre-deals.cjs tests/centre-media.cjs tests/image-settings.cjs tests/image-optimization.cjs tests/native-image-uploads.cjs src/admin/media/uploads.test.cjs tests/centre-schedule.cjs src/admin/centre/admin.test.cjs tests/social-posting.cjs
# Exercise the cron parser interface used by Medusa's scheduler.
docker run --rm --network none -w /app newsis-backend:ci node -e '
  const schedule = require("node-schedule")
  const job = schedule.scheduleJob({rule:"*/5 * * * *", tz:"Asia/Colombo"}, () => {})
  if (!job || job.nextInvocation().getMinutes() % 5 !== 0) throw Error("Invalid cron schedule")
  job.cancel()
'
docker run --rm --network none -e NEWSIS_MAIL_TOKEN=fixture \
  -v "$PWD/apps/backend/tests/transactional-mail.cjs:/app/.medusa/server/test.cjs:ro" newsis-backend:ci node test.cjs
docker run --rm --network none -i newsis-backend:ci node - <apps/backend/tests/order-sms.cjs
docker run --rm --network none -i newsis-backend:ci node - <apps/backend/tests/order-owner.cjs
docker run --rm --network none -w /app -v "$PWD/apps/backend/tests/printing.mjs:/app/tests/printing.mjs:ro" \
  newsis-backend:ci node --test tests/printing.mjs
dir=$(mktemp -d)
cid=$(docker create newsis-backend:ci)
trap 'docker rm "$cid" >/dev/null; rm -rf "$dir"' EXIT
docker cp "$cid:/app/.medusa/server/public/admin" "$dir/original-admin"
cp apps/backend/{brand.py,english.py,newsis.png} "$dir/"
(cd "$dir" && python3 brand.py && test -s qts-stage/index.html)
