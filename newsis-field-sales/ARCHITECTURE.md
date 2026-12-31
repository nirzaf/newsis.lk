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
3. A single-device foreground drain and WorkManager share native claims. Work is network-constrained with recovery every 15 minutes. Transient failures use exponential delays and jitter. Expiring leases allow interrupted work to be reclaimed. A failed dependency holds linked work and shift closure. Eligible independent visits can continue. See the [synchronisation audit](SYNC_ARCHITECTURE_AUDIT.md). The server compares event identity, owner, device and canonical payload digest. A replay returns the earlier ERP reference.
4. The Frappe request validates role, device, employee, assigned route and vehicle, customer, stock and pricing. It submits one Sales Invoice with Update Stock and any required Payment Entry within the request transaction. Credit alone creates no receipt. Unverified payments wait for review. Returns use ERP credit notes. A failed request rolls back its financial changes and sync record together.
5. The v2 bootstrap requests every enabled sales item plus the assigned customers and their submitted LKR sales history. Older clients retain the original restricted v1 shape. Full route snapshots never overwrite a draft or unsent work. A manual or automatic mid-shift refresh requires a settled queue, the same user, salesperson, van and route, and per-SKU stock reconciled to verified movement deltas. Cancellation checks can update outstanding balances independently. Preserve local IDs through the acknowledgement mapping. A settled active shift checks for updated route data at most once per minute on normal foreground polls, including inspected return decisions and confirmed outstanding balances without a material transfer. Explicit transfer hints and manual refresh remain immediate. Between shifts, idle refreshes are throttled to 15 minutes while approval checks remain frequent. Preserve event references and look up final ERP numbers for reprinting. Keep more than one selling device off the same allocation.

## Separate expense module

See [Expense management](EXPENSE_MANAGEMENT.md) for schema, category policy, revision locks, independent private receipt journal, narrow authenticated RPC, reporting, feature gating and the operator migration/release handoff. Expense data is not a sales event and does not touch the sales or accounting ledgers.

## Pricing contract

`pricingVersion=2` opts in to the expanded download. A product advertises `maxDiscountBps`, `freeIssueAllowed` and `catalogOnly`. Legacy product discounts stay at zero. Paid and free rows are uniquely identified by SKU and the free-issue flag. The client, Android ledger and server all deduct the combined quantity from the same balance.

A line carries its original list price and either `discountBps` or a fixed `discountAmount` in LKR cents per piece. Round the unit discount half up, then multiply by the paid quantity. A free issue has neither discount and contributes zero charge, tax or payment. ERPNext stores a free row with its native free-item flag and full row discount so that repricing cannot restore a charge. The server compares submitted amounts and stock against the original request before committing.

Downloaded invoices carry the authoritative `outstanding` amount, including prior credit notes. Imported line amounts are display data only. A new payment or return updates the local balance once. Paid and free returns have separate quantity limits. ERP invoices outside the authorized vehicle return scope are read-only for returns.

## Isolation and operational limits

Medusa remains the online store and checkout. The existing `qts-sync/policy.ts` accepts only FINISHED GOODS STORES - NCH. Field payments and sales stay in ERPNext. No production customer, stock or accounting feed connects to this pilot. The management client has no direct database connection. The demo uses an independent local store and never posts to ERP.

Authenticated browser access lasts up to 60 days in training and 170 hours in production. Set the isolated training site’s System Settings → Session Expiry to `1440:00`. On reload the browser revalidates the HttpOnly Frappe cookie, fetches current roles and CSRF token, and rechecks salesperson device approval before opening any saved data. Local storage holds the login deadline and device ID. Explicit sign-out locks the browser even if the server cannot be reached. The sample route retains its eight-hour limit. Android keeps pending work after logout. Revocation takes effect on the next successful contact or at expiry. Offline devices cannot receive an immediate remote lock. Browser encryption shares its key storage with the origin. Use managed devices before processing private data. No automatic financial record purge is implemented. Device loss, key loss, private photo retention and disposal require an approved operating policy.

## References

The implementation follows [TanStack Start SPA mode](https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode), [Capacitor Android](https://capacitorjs.com/docs/android), [Frappe REST session authentication](https://docs.frappe.io/framework/user/en/api/rest) and [Cloudflare Tunnel ingress configuration](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/configuration-file/). The Bun lockfile pins the installed frontend packages. ERPNext 16.64.0 and Frappe 16.67.1 were exercised on the isolated site.
