# Technical documentation

[Release Notes](../../README.md) › [User Guide](../README.md) › Technical documentation

For authorised engineers. Keep host-specific configuration, recovery artefacts, credentials and customer data in restricted systems. This public chapter describes the repository contract. Check the running image and installed apps before making changes.

## Trace a request

```mermaid
flowchart TD
  Shop[NEWSIS.lk shop] --> H[Hono and TanStack Start]
  H -->|Store SDK| M[Newsis.lk ECommerce Backend API]
  A[QTS Commerce Admin] --> M
  M --> P[(Commerce PostgreSQL)]
  M --> R[(Redis events and locks)]
  M -->|Complete cart| C[Checkout stock service]
  C --> R
  C --> E[ERPNext]
  E -->|Signed change| B[Catalogue bridge]
  B --> S[(Sync PostgreSQL)]
  B --> M
  M -->|Wake up| O[Order worker]
  O --> E
  F[Field Sales] -->|Frappe methods| E
  E --> D[(ERP site database)]
  M --> L[Private mail relay]
  E --> L
```

1. See `apps/storefront` for React, TanStack Start, TanStack Query, Hono and the Medusa JS SDK 2.25.0. The root `src` is an earlier Pages application. Shared images also come from `public`.
2. Browser requests under `/commerce/` pass only Store and customer-auth paths to the configured backend. The handler forwards selected headers, times out after 30 seconds and returns no-store. A public channel key identifies catalogue scope. Customer authentication is separate.
3. `apps/backend` configures Medusa 2.25.0, Admin extensions, transaction notifications, Redis workflows, events and locks. The public gateway restricts ERP-owned writes. Customer, product, variant, inventory item, reservation, cart, order, fulfilment, payment and refund remain Medusa entities.
4. `qts-sync` projects catalogue and order state in opposite directions. `newsis_sidebar` provides the Frappe portal and commerce extensions. `newsis-field-sales` contains the React web and Capacitor Android clients, dashboard and custom Frappe application. Its older test notes record Frappe 16.67.1, ERPNext 16.64.0 and Python 3.14. Confirm the target separately.

## Set up local verification

Use Node 24, Corepack, pnpm 10.34.10, Docker and the Field Sales package's specified Bun version. Configure the [storefront](../../../../apps/storefront/README.md) with a test channel and isolated backend first. The default API points to production. Never run write tests against that default.

```sh
corepack enable
pnpm --filter storefront install --frozen-lockfile
pnpm --filter storefront typecheck
pnpm shop:build
pnpm shop:start
```

In a second terminal check `http://127.0.0.1:5176/health` and browse the local Sri Lankan store. Use `pnpm shop:dev` for interactive development. From the repository root run the policy and commerce checks. Field browser tests require the browser specified by Playwright configuration.

```sh
bash deploy/ci/check.sh
bash deploy/ci/commerce.sh
cd newsis-field-sales
bun install --frozen-lockfile
bun run typecheck
bun run test
bunx playwright test
```

| Configuration | Purpose and boundary |
| --- | --- |
| `VITE_MEDUSA_PUBLISHABLE_KEY`, `VITE_MEDUSA_BACKEND_URL` | Browser-visible channel key and target API. Rebuild for the target environment. |
| `DATABASE_URL`, `REDIS_URL` | Private commerce database and coordination services |
| `JWT_SECRET`, `COOKIE_SECRET` | Server-only authentication configuration |
| `NEWSIS_MAIL_TOKEN` | Optional server-only notification provider configuration |
| `QTS_AUTO_POST` | Production value 0. Only separately authorised isolated tests use posting. |

## Inspect APIs and background processing

| Interface | Expected behaviour |
| --- | --- |
| Store and customer authentication | Read region, catalogue and prices, maintain the customer's cart, addresses, shipping and payment session, complete once and check the order reference |
| Admin | Authenticated staff and restricted service callers. New integrations should use the SDK and native workflows. |
| Discovery and UCP | Robots, sitemap, machine-readable products, discovery, catalogue lookup, carts, checkout sessions and MCP routes. Inspect the [route register](../../coverage.md) and [Search and AI discovery](../../../seo/README.md). Route presence does not certify a connected external buyer. |
| Private bridge | POST `/events` for signed changes and `/orders-changed` for order wake-ups. GET `/health` for status. Redis queues hold work signals. |
| Stock service | Private `/reserve` and `/release` coordinate attempts. GET `/health` checks projection and warehouse. Never expose these routes to browsers. |
| Field Sales | Frappe session login and `/api/method/newsis_field_sales.api.v1.` methods. Use the session CSRF header on writes. Check the role, assignments and active device. The proxy may expose a subset. |

The catalogue worker serialises changes, retries failed jobs with backoff and sweeps every five minutes. PostgreSQL stores **runs** with outcome and report, **changes** by run and **mappings** by SKU with commerce IDs, price, quantity and last seen time. Run history is retained for 90 days. The order worker reconciles at startup, on signals and each minute. A three-minute projection expiry protects checkout. See [stock safeguards](../06-inventory-management/README.md).

```mermaid
sequenceDiagram
  participant Web as Store
  participant API as Commerce
  participant Hold as Stock service
  participant Worker as Order worker
  participant ERP as ERPNext
  Web->>API: Complete cart
  API->>Hold: Validate lines and attempt
  Hold->>ERP: Check current warehouse balance
  alt Stale or insufficient
    Hold-->>API: Reject
    API-->>Web: Review cart
  else Available
    Hold-->>API: Temporary hold
    API-->>Web: Confirm successful order
    API->>Worker: Signal reconciliation
    Worker->>ERP: Match or create Sales Order
    Worker->>Hold: Replace hold with committed demand
  end
```

## Manage schema and recovery

1. Inspect the applicable model and existing migration history. Use the matching Medusa CLI to generate and review changes for a custom module, then test `medusa db:migrate` only in an isolated copy. Avoid direct edits to core tables.
2. For Frappe install the required custom app in the target bench, verify `bench --site SITE list-apps` and test `bench --site SITE migrate` with the same revision in web, workers and scheduler. Review patch effects independently. The [bridge runbook](../../../../qts-sync/README.md) describes one-time audit installation. Never bootstrap an existing catalogue.
3. Check document permissions and repeat a synthetic event. Expect the same source key and one financial effect. The Field Sales app uses site DocTypes and a unique mobile transaction identity. An interrupted device retries the original event.
4. Require a separate migration plan, tested backups and approval. Follow [recovery](../18-maintenance-and-backup/README.md) if activation fails. Restoring a container cannot undo schema changes.

## Diagnose latency and delivery

- Compare browser request times, server timing, item count and API duration on the same country, currency and pack. Separate cold navigation from repeat queries. Query defaults use one minute of freshness. Cart and checkout hooks request current data.
- Region reads use process-local caching with a five-minute fresh window and up to 24 hours of stale reuse during refresh. Product detail uses a 15-second server cache. Its route advertises 60 seconds of shared freshness and 600 seconds of stale reuse while refreshing. Inspect route response headers separately from the no-store proxy. Never reuse personal responses across sessions. Redis coordinates background work and stock holds. This history does not establish a shared Redis catalogue cache.
- Inspect the last successful bridge run and failed mappings, order worker age, private service health and **QTS Sync Record**. Resolve the source and verify replay. Never flush Redis as an order retry.
- [Outgoing mail](../../../../apps/mail/README.md) uses a private SMTP and HTTP relay. Compare ERP **Email Queue**, commerce notification outcome and provider delivery events. Acceptance alone does not prove inbox delivery. Keep reset links and message bodies out of logs.
- For development checks use [delivery operations](../../../../deploy/ci/README.md), [Field Sales configuration](../../../../newsis-field-sales/newsis_field_sales/README.md) and the [documentation validation rules](../../coverage.md). No production restore or submission is required to read this guide.

## Check partner and mobile boundaries

- **UCP** is the shop's machine-facing commerce protocol. Read GET `/.well-known/ucp` and GET `/ucp/v1/` for the advertised version and operations. Under that base, POST to `catalog/search` or `catalog/lookup`, POST to `cart` and use GET, PUT or DELETE on that cart ID. POST to `checkout-sessions` and use GET or PUT for the current session. Complete or cancel with the matching POST action. Restrict state-changing verification to disposable test data. `/ucp/mcp` accepts POST for the tool protocol.
- A quick-buy link takes comma-separated variant and quantity pairs with positive quantities up to 100 per pair. Form-based cart addition can resolve product and option selections. Verify resulting lines and the country before proceeding. Keep resume links private.
- Production Field Sales accepts login and logout plus session, dashboard, attendance and device status through the scoped proxy. Only training exposes the additional seller, collection, transfer and adjustment operations. Build with `VITE_FIELD_ENV=production` only for the live web bundle. Android Demo and training omit this setting. Keep browser storage separate. The training session window is 60 days. Production follows ERP session expiry.
- The **issue_invoice**, **revoke_invoice** and **invoice_pdf** methods require manager or accounts permission and are outside both public proxy lists. Do not advertise a customer PDF download. The private mail relay accepts commerce POST `/send` and ERP SMTP. Check attachments and final delivery separately.

---

[← Previous · End-to-end practice and daily close](../21-end-to-end-workflows/README.md) | [Back to User Guide](../README.md) | [Next · Staff portal and external ERPNext departments →](../23-staff-portal/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
