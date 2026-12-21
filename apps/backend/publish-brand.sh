#!/bin/bash
set -eu
cd /opt/medusa
python3 brand.py
chmod -R a+rX qts-stage
docker run --rm -v "$PWD/qts-stage:/test:ro" newsis-pnpm:10 sh -ec 'for f in /test/qts-en-v5/qts*.js; do node --check "$f"; done'
cp -a qts-stage/qts-en-v5 qts-stage/quadrate.png qts-admin/
cp qts-stage/index.html qts-admin/index.tmp
mv qts-admin/index.tmp qts-admin/index.html
