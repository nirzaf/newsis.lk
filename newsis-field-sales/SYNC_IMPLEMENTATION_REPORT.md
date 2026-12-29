# Synchronisation hardening and rollback

**Partially Verified** · 30 December 2026 · Development branch `hardening/field-sales-sync`

The [audit](SYNC_ARCHITECTURE_AUDIT.md) traces 20 stages. The [matrix](SYNC_EDGE_CASE_MATRIX.md) records 160 distinct failure conditions. In controlled tests, 72 conditions exercised changes in this branch and 74 exercised existing protections. Eleven have partial evidence and three require external tests. The groups below share causes. Do not count each row as a separate incident.

|Impact|Changed and exercised|Existing control exercised|Partial|External|
|---|---:|---:|---:|---:|
|Critical|19|21|1|1|
|High|45|49|7|0|
|Medium|7|4|3|2|
|Low|1|0|0|0|

## Findings and changes

### Critical integrity and accounting

- **Receipt identity and commit uncertainty.** A stale read, late backup or a success-shaped response without a valid reference could leave the client and server in different states. `recovery.py` and `api/v1.py` now check an existing posting with a current locking read, require the same canonical body, rep and authorised device history, and recover the original reference before executing any business handler. Matching old backups are retired only when safe. Reused IDs with a different body, incomplete receipts and contradictory responses cannot be treated as success. A lost HTTP response is retried using the original UUID.
- **Review binding and replacement.** A stale checkpoint or superseded decision could be mistaken for a valid grant. `access.py`, `approvals.py` and `recovery.py` check identity, the latest review, fingerprint, subject, requester and approved handoff. Normal posting rules run again. A new business failure during approved delivery rolls the business effects back to the savepoint and opens a fresh review. Permission and infrastructure failures cannot grant approval.
- **Local durability.** A stale tab could replace another tab's view, and legacy status without a valid receipt could release dependent work. `browser-store.ts`, `store.ts`, `confirmation.ts`, `engine.ts` and `Ledger.kt` validate the saved envelope and version, protect immutable bodies and preserve uncertain work. Browser writes wait for the IndexedDB transaction. Native state and queue are written in the same SQLCipher transaction. A lost local acknowledgement remains replayable. Bad legacy receipts are held for verification.
- **Money and inventory.** `finance.py` retains the exact related cash voucher. `operations.py` checks submitted voucher evidence at handover, including cancellations, with a conservative historical fallback. `payments.py` limits provisional holds to the remaining source debt. `returns.py` and `stock.py` distinguish prior movements from their later reversals and validate warehouse, units, replacement stock and transfer replay. `invoice-cancellations.ts`, `payments.ts`, `sale-rules.ts` and `print-layout.ts` protect outstanding amounts and invoice use. Existing independent cancellation polling remains separate from stock reconciliation. No automatic write-off, substitution of an amended invoice, negative vehicle stock, repricing or relaxation of ERP controls was introduced.
- **Website commerce.** A re-ordered delivery could change which stock movement an earlier return consumed. Capture and refund identifiers needed stricter matching to their original payment context. The custom `newsis_sidebar/newsis_sidebar/commerce.py` validates existing links and accounts for prior movements before applying new ones. The separate checkout path now preserves the identity of a replacement cart and checks the exact private stock service acknowledgement.

### High availability and recovery

- **Transport and scheduling.** `client.ts`, `web-outbox.ts`, `SalesApi.kt`, `RetryPolicy.kt`, `OutboxWorker.kt` and `Ledger.kt` separate unconfirmed responses, throttling, authentication loss, review and permanent rejection. Server deadlines persist across restarts. A manual retry cannot bypass them. Exponential delays include jitter. Foreground and background work share native coordination and attempt-scoped two-minute leases. Expired owners cannot overwrite later results. Browser callers coalesce in process and wait briefly for another tab, then read committed data under a Web Lock. No database lock spans network delivery.
- **Dependency isolation.** `invoice-holds.ts` and `InvoiceHolds.kt` trace invoice, collection, return, customer, approval and stop references. An isolated backup failure or unapproved invoice no longer needs to block unrelated eligible stops. Multi-invoice payments wait for all prerequisites. Unknown effects and invalid shift anchors remain conservative barriers. Cycles, unreadable records and missing receipts stay visible. An approved event resumes under its original ID.
- **Account and assignment changes.** `contracts.ts`, `recovery.ts`, `plugins/native.ts` and `FieldSalesPlugin.kt` carry recovery and retry information without changing prior event identities. Preserve origin assignments during recovery, withhold work in read-only mode and protect the original account during reauthentication. A replacement device only receives eligible backed-up work.
- **Separate commerce workers.** `qts-sync/api.ts` checks bounded progress and page consistency. `qts-sync/orders.py` isolates missing or malformed order details, invalidates stale information and avoids claiming orphan payments from an incomplete pass. Payment evidence is checked in the affected order's transaction. `apps/backend/src/workflows/hooks/newsis-inventory.ts` rejects proxy pages and ambiguous stock replies. `apps/storefront/src/lib/utils/cart.ts` checks the checkout response and protects newer carts from delayed completion.

### Delays, diagnostics and usability

`packages/sync-status.ts`, `src/App.tsx` and the mobile `Mobile.tsx`, `Billing.tsx`, `Capture.tsx`, `Collections.tsx` and `mobile.css` separate confirmed receipts, pending work, review and attention. The rep can inspect the last confirmed sync, recorded attempts and next retry when available. Client error mapping filters technical content and distinguishes an unavailable service from authentication, rejected requests and storage trouble. The [recovery guide](SYNC_RECOVERY_GUIDE.md) describes safe action by role.

## Migration and compatibility

- Android upgrades in place. A v1 database first gets the existing `backed_up` field. The v2 → v3 transaction adds `last_attempt`, `server_retry` and `issue` to `outbox` plus `sync_pause` keyed by user and device. Existing conflict and failed rows receive issue categories. No queue rebuild, replacement UUID, new database key or destructive reset. Both paths and an injected schema failure were exercised. A genuinely damaged database still requires support.
- Browser IndexedDB stays at version 1. Optional scheduling and status metadata are in the existing encrypted snapshot. Existing owner and environment separation remains in place. Keep the same browser profile and avoid simultaneous use of a pre-change build.
- ERPNext uses the existing custom application, transaction, pending upload, review and voucher structures. Successful HTTP receipts include an additive `eventId`. Clients check it when present and support a valid legacy reference. An older response without the echo has weaker correlation. API callers cannot use a backup response as a receipt. No ERPNext, Frappe or Medusa core edits, new production schema, business setting, role assignment, secret, version or signing changes.
- No data migration of submitted documents occurred. Exact cash-voucher linkage is recorded for new sales. Missing historical evidence must be reconciled by Accounts through supported ERP procedures.

## Development revisions

|Local commit|Scope|
|---|---|
|`c905242`|Field Sales server, approval, stock, accounting, guarded race probe and tests|
|`b507606`|Commerce hooks, cart, synchronisation workers and custom ERP adapter|
|`503c258`|Shared client, browser storage, native Android outbox, status UI and tests|
|`fe32e72`|Repeated offline submissions, midnight and timezone regression|
|`7812b1b`|Amendment, changed offline policy, role restoration and shift replay tests|
|`a59b6e2`|Browser quota abort and sync-success signal regression tests|

For the file inventory run `git diff --name-status 1cc31d64883ecc1909a7d923efa054b6530e07c1 HEAD` from the repository root. The backup branch `checkpoint/sync-1cc31d6` identifies the original source. It contains no copy of device work or live business data.

## Rollout and rollback considerations

1. This is a local candidate. Before any separately authorised deployment, qualify the remaining environments, run CI against the exact revision and obtain restorable backups. Test server-first compatibility with supported older clients. Validate the internal stock acknowledgement through the actual proxy and test commerce independently.
2. Stage the custom ERP app, browser and an in-place Android upgrade on an authorised test cohort. Confirm unchanged queued identities, permissions, ledger totals, pending age and cash handover before widening. Use an approved release signing environment and a higher Android version code for distribution. No signed update was published here.
3. Stop rollout if receipts are lost, duplicates appear, unexplained ledger or inventory changes occur, or the queue stops progressing. Preserve pending work and review records. Use existing posting controls to contain only the affected integration. Keep recovery access and diagnostic evidence intact.
4. Roll back via a reviewed corrective release. A pre-v3 Android reader may refuse the upgraded database. Ship a forward-compatible build retaining v3 support and the original signing identity. Do not downgrade the file or reinstall. For the web preserve IndexedDB and support both snapshot shapes. For the ERP and commerce services retain digest checks, handoff links, committed mappings and review records. Reconcile queued, recorded and submitted results before resuming. Never restore an older financial database over subsequent postings as a code rollback.

## Remaining qualification and manual work

- **Critical B04 and B17.** Exercise power loss during actual device writes and migration. No service can restore a lost device or destroyed hardware key when the only copy was never backed up. Preserve the original and escalate for authorised reconciliation using independent evidence.
- **High B06, D09, G10, H06, I10, J07 and W12.** Full handset storage, unknown dependencies, accounting defaults changed mid-delivery, full password-reset/session invalidation, unavailable review history, physical evidence capture loss and linked commerce failover need further verification. An authorised person must resolve genuinely missing evidence, approvals and configuration discrepancies.
- **Medium A02, A03, A09, B05 and D15.** Measure actual radio handoff and slow links, resolver and TLS failures, OEM background restrictions and prolonged starvation. The current browser implementation rewrites the snapshot, so the synthetic throughput is not a handset capacity guarantee.
- **Release assessment.** Suitable for additional isolated and staging verification. Production readiness is unconfirmed. No release, production probe, production financial action or customer communication was performed. Exact test outcomes and limits are in the [test report](SYNC_TEST_REPORT.md).
