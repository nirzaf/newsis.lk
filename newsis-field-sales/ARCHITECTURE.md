# NEWSIS Field Sales architecture

The training deployment uses one assigned seller, one active device and LORRY 1 DAG. All ERP data belongs to an isolated site called `sales-pilot.local`. Staff must keep real names, financial transactions and personal photographs out of the pilot.

## Application boundaries

| Component | Responsibility |
|---|---|
| `src`, `apps/mobile/src`, `apps/management` | React 19 with TanStack Start in SPA mode. Router loads the shared entry, Form manages sign-in, Query caches management requests and Table renders reports. Tailwind and local shadcn-style controls provide presentation. |
| `packages/contracts.ts`, `engine.ts` | Shared TypeScript shapes and Zod checks. Integer LKR cents, basis points and half-up rounding. Whole stock units only. Price, credit and availability checks run before a local commit. |
| `packages/store.ts`, `browser-store.ts`, `client.ts` | Serialize changes by user and device. Web snapshots and the demo use IndexedDB with AES-GCM, an origin-local nonexportable key, optimistic version checks and Web Locks. Site data deletion loses pending browser work. Browser login requires connectivity after reload. |
| `plugins/native.ts`, Android `lk.newsis.sales` | Typed Capacitor bridge. Kotlin owns the SQLCipher file, Keystore-backed key, 12-hour login, network session, worker, biometric cold unlock and Bluetooth raster output. Camera and Geolocation use Capacitor. Native plugins operate without a TypeScript ORM. |
| `newsis_field_sales` | Frappe custom app with 15 DocTypes, permission hooks, controller validation, versioned RPCs and an hourly optional notification job. ERPNext owns inventory and finance. |
| `deploy` | Static web and a narrow API proxy on host loopback. A dedicated Cloudflare tunnel exposes just the sales hostname. Database, Redis, workers and site use their own private network and storage. |

## One transaction

1. Generate a UUID, preserve device time and bind the active shift. A sale snapshots customer, lines, rates, discounts, tax, cash, vehicle assignment through the shift and a mobile reference. The engine computes the next snapshot on a copy.
2. Android checks the previous version and independently validates the stock difference. SQLCipher writes state, lines, payment data and the ordered outbox in a single transaction. The UI can print only a committed record. Evidence travels inside its event for retry. The web client saves state and queue together under a single compare-and-swap transaction.
3. A single-device foreground drain and WorkManager share native claims. Work is network-constrained with recovery every 15 minutes. Transient failures use exponential delays and jitter. Expiring leases allow interrupted work to be reclaimed. A failed dependency blocks newer work. The server compares event identity, owner, device and canonical payload digest. A replay returns the earlier ERP reference.
4. The Frappe request validates role, device, employee, assigned route and vehicle, customer, stock and pricing. It submits one Sales Invoice with Update Stock and any required Payment Entry within the request transaction. Credit alone creates no receipt. Unverified payments wait for review. Returns use ERP credit notes. A failed request rolls back its financial changes and sync record together.
5. Route downloads replace the master snapshot only when no shift, draft or unsent work can be overwritten. This release uses a full scoped download. Preserve event references and look up final ERP numbers for reprinting. Keep more than one selling device off the same allocation.

## Isolation and operational limits

Medusa remains the online store and checkout. The existing `qts-sync/policy.ts` accepts only FINISHED GOODS STORES - NCH. Field payments and sales stay in ERPNext. No production customer, stock or accounting feed connects to this pilot. The management client has no direct database connection. The demo uses an independent local store and never posts to ERP.

Browser access expires after eight hours. Android keeps pending work after logout. Revocation takes effect on the next successful contact or at expiry. Offline devices cannot receive an immediate remote lock. Browser encryption shares its key storage with the origin. Use managed devices before processing private data. No automatic financial record purge is implemented. Device loss, key loss, private photo retention and disposal require an approved operating policy.

## References

The implementation follows [TanStack Start SPA mode](https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode), [Capacitor Android](https://capacitorjs.com/docs/android), [Frappe REST session authentication](https://docs.frappe.io/framework/user/en/api/rest) and [Cloudflare Tunnel ingress configuration](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/configuration-file/). The Bun lockfile pins the installed frontend packages. ERPNext 16.64.0 and Frappe 16.67.1 were exercised on the isolated site.
