#!/bin/bash
# Run from the backend directory containing the extracted original-admin build.
set -euo pipefail
cd "$(dirname "$0")"
test -f qts-admin/index.html
version=$(python3 brand.py)
[[ "$version" =~ ^qts-[a-f0-9]{16}$ ]]
if [[ -n "${1:-}" && "$1" != "$version" ]]; then
  echo "The staged build differs from the tested version" >&2
  exit 1
fi
docker run --rm --network none -v "$PWD/qts-stage/$version:/test:ro" newsis-pnpm:10 sh -ec '
  for f in /test/*.js; do node --input-type=module --check < "$f"; done'
backup=$(mktemp -d "$PWD/admin-backup-XXXXXXXX")
cp -p qts-admin/index.html qts-admin/quadrate.png "$backup/"
echo "Previous Admin saved in $backup"
chmod -R a+rX "qts-stage/$version"
if [[ -d "qts-admin/$version" ]]; then
  diff -qr "qts-stage/$version" "qts-admin/$version"
else
  cp -a "qts-stage/$version" qts-admin/
fi
install -m 644 qts-stage/quadrate.png qts-admin/quadrate.tmp
mv qts-admin/quadrate.tmp qts-admin/quadrate.png
install -m 644 qts-stage/index.html qts-admin/index.tmp
mv qts-admin/index.tmp qts-admin/index.html
echo "Published $version"
