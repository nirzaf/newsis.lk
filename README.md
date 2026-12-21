# Newsis commerce

The storefront at https://newsis.lk reads the QTS Commerce Store API at https://api.newsis.lk. Manage commerce at https://admin.newsis.lk. ERPNext owns products, RETAIL prices and inventory. Update those records in ERPNext to avoid the sync overwriting changes.

| Directory | Purpose |
| --- | --- |
| apps/storefront | Newsis customer site and same-origin Store API proxy |
| apps/backend | QTS Commerce server, admin branding and gateway from /opt/medusa |
| qts-sync | [ERPNext integration and operations](qts-sync/README.md) deployed in /opt/qts-sync |
| newsis_sidebar | ERPNext sidebar extension |
| src and public | Legacy Pages site and shared public assets |

The proposed [NEWSIS Android field sales pilot](docs/field-sales.md) is deferred. The plan records the route sales workflow, pilot checks and open business decisions.

## Development

Use Node 24 and pnpm 10.34.10 via Corepack. Each service has its own lockfile for independent Docker builds. From the repository root run the following after configuring [the storefront](apps/storefront/README.md).

    corepack enable
    pnpm --filter storefront install --frozen-lockfile
    pnpm shop:dev

For production checks run each command separately.

    pnpm shop:build
    pnpm --filter storefront typecheck
    pnpm shop:start

With Chrome and uv installed, run the read-only smoke test from a second terminal. It expects the original 20-product catalog and Earth gel prices. Update the fixtures when the assortment changes.

    uv run --with playwright python -X utf8 scripts/verify-shop.py http://localhost:5176

Root pnpm build still builds the legacy Pages site. With all workspaces installed, pnpm build:all also builds the storefront and backend. Keep production environment files, database volumes and tunnel credentials outside Git. The backend branding scripts expect /opt/medusa and a pristine original-admin build. Keep the existing Compose project names and volumes when updating services.

## Continuous delivery

The [GitHub Actions pipeline](deploy/ci/README.md) verifies changes and automatically releases eligible pushes to main after staging passes. Feature branches and pull requests run checks only. The production environment keeps automatic financial posting off.

## Manual storefront recovery

Deploy a reviewed revision of apps/storefront and public to /opt/newsis with the same directory structure. Keep the server-local apps/storefront/.env containing VITE_MEDUSA_PUBLISHABLE_KEY. From /opt/newsis/apps/storefront run the following.

    docker compose up -d --build --wait
    curl -fsS http://127.0.0.1:5176/health
    systemctl is-active cloudflared-storefront

The newsis-storefront tunnel routes the apex and www to loopback port 5176. Verify https://newsis.lk/health and repeat the smoke test with https://newsis.lk as its argument. For normal releases use the main branch workflow. Check active Compose overrides before any manual recovery.

To roll back, redeploy the previous working storefront revision. For legacy fallback verify https://newsis-lk.pages.dev first, reattach newsis.lk and www.newsis.lk as custom domains on the newsis-lk Pages project and restore both proxied CNAMEs to newsis-lk.pages.dev. Leave API, admin, ERP and mail records unchanged.
