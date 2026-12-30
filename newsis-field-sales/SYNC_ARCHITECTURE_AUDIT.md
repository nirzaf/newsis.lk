# NEWSIS synchronisation architecture audit

Reviewed 30 December 2026 on `hardening/field-sales-sync`. The fetched default branch and recovery checkpoint `checkpoint/sync-1cc31d6` both pointed to `1cc31d64883ecc1909a7d923efa054b6530e07c1`. No open GitHub issues were returned at inspection. Recent changes to preserve include #70 (cancellations), #69 (independent invoice retries), #67 (vehicle availability) and #65 (bank data). This audit covers the local candidate. It gives no assurance about a running production site.

## Ownership and trust

- The Field Sales SPA runs in the browser and the Capacitor Android shell. The rep owns a local working copy. ERPNext owns accounting, effective RETAIL prices, stock and submitted documents. Field Sales does not call Medusa.
- The browser persists one versioned AES-GCM snapshot per user and device in an environment-specific IndexedDB. Authenticated additional data binds the owner. A key in the same origin cannot defend against arbitrary code running in that origin. Clearing the origin can destroy unbacked work.
- Kotlin owns the signed-in Android SQLCipher store, session, encrypted key access, commit and delivery. The WebView reads the result through `plugins/native.ts`. The on-device practice route uses browser storage. Training and Live use different application IDs.
- The Frappe app is under `newsis_field_sales/newsis_field_sales/`. A Mobile Sync Transaction identifies the durable effect. A pending upload is escrow. A Field Approval authorises a review decision. They have distinct lifetimes.
- Managers use the management UI, authenticated dashboard, approval, transfer and finance endpoints. A stale dashboard cannot grant posting authority. Recheck the latest decision on the server.
- Delivery is at least once. A successful replay of the same committed identity must return its prior result. A UUID cannot deduplicate two independently entered sales with different UUIDs. An unsaved or never-backed-up device lost permanently has no remote copy.

## Failure boundaries

Each row describes what remains authoritative when execution stops. The next stage may begin only after the previous durable boundary succeeds.

|Stage and owner|Before|During or ambiguous outcome|After and recovery|
|---|---|---|---|
|1. Capture, Billing, Collections|A draft is editable|Prevent repeated actions while saving. Camera or GPS denial leaves required evidence missing|Keep captured values and original time together|
|2. Validate, engine and sale rules|Require the authorised account, route and window|Reject stale units, invalid cents, amounts, policy or combined paid/free quantities|Create one UUID and bind session, route when supplied, device, stop and original terms|
|3. Local projection, engine.apply|Read the current snapshot|Compute on a private copy. Reordered object keys compare equal. Changed contents under one ID fail|No visible financial effect before storage commits|
|4. Atomic local write, store and Ledger|Compare expected version|Storage abort leaves the previous snapshot. Native state and outbox share the SQL transaction. Browser encryption precedes a strict read/write transaction|After a crash reload the committed record, including a pending row. Never assume the screen reflected the write|
|5. Escrow, backup_pending|The device can be the sole copy|An interrupted upload can be retried with the original body. No posting permission from an uncertain response|Saved means backed up. Recorded requires fetching the original posting receipt|
|6. Dependency selection|Rebuild from durable status and event links|A blocked sale holds its dependants. Preserve shift barriers|Choose an eligible independent visit. Keep held rows visible|
|7. Claim, web-outbox or Ledger|Check rate limit and session|Browser Web Lock and native process guard limit overlap. Native lease is attempt-scoped|On interruption a browser pass reuses Syncing. Android reclaims an expired lease. Stale completion cannot overwrite a new attempt|
|8. Transport, client or SalesApi|Send immutable JSON with active session|Timeout, proxy page or disconnect gives no receipt. Observe Retry-After|Validate shape and optional event ID. A network success alone proves nothing|
|9. Access, access.py and api/v1.py|Check active user, device, assignment, role and posting gate|Revalidate ownership while serialising device writes. Denied sessions retain work|Require authorised replacement evidence for cross-device recovery|
|10. Identity, recovery.deliver|Lock current transaction and upload|Reject changed digest, invalid receipt, foreign owner or stale approval. A lock victim needs a fresh request|A posted replay returns the saved reference without running the business handler|
|11. Business validation, finance, payments, returns, stock|Read current customer, prices, availability, approvals and allocations|Recheck against ERP, including outstanding competing claims. Reject invalid terms. Never rewrite a committed offline quote|Only valid events reach document submission|
|12. ERP documents, api/v1._apply_event|Start inside the Frappe request|Invoice, related cash payment, stock movement, financial records and sync row must share the transaction|Any business conflict rolls back the delivery savepoint before creating review evidence|
|13. Transaction commit, Frappe|Changes remain tentative|Before commit the database can roll back. After commit assume a reply could be lost|On uncertainty submit the original identity. Check submitted documents, stock and accounting entries|
|14. Acknowledgement|Require a valid official reference|Reject blank, malformed, contradictory or wrong-event replies. Older servers may omit the event echo|Persist the reference locally before updating completion or expiring evidence|
|15. Local acknowledgement write|A durable pending or leased event remains|Storage failure after ERP success cannot justify a second sale|Retry the exact event. Recover the saved ERP reference|
|16. Master refresh, register and bootstrap|Check scope and revision hints|Refresh the bank directory separately. Do not replace pending work, drafts or a different warehouse|Validate the complete route before adopting it. Preserve prior identities and history|
|17. Cancellation and inventory|Read scoped cancellation data separately|Match ERP reference and customer. Keep unconfirmed local sales. Apply explicit debt removal even if a stock download fails|Subtract matched outstanding and pending holds once. Recompute overdue. Only accept stock if explained movements reconcile per SKU|
|18. Approval centre|Pending or rejected work remains held|A fresh decision must match requester, subject, fingerprint and current review. Retries rerun business checks|Approval enables auto-replay. A renewed conflict consumes the previous grant and needs a new review|
|19. Device recovery|Manager verifies the replacement and old device|Revoke old device and move only authorised evidence and session. Reject mixed drafts or unrelated work|Drain original IDs before rebuilding the route. Preserve aliases when the local customer record is absent|
|20. Shift close, stock and operations|Keep current ownership and opening counts|Checkout cannot leapfrog unresolved financial work. Reconcile cash, cancelled receipts, non-cash holds and differences|Use settlement evidence and authorised adjustments. A later reversal cannot become a new sale or cash collection|

## Dependency and retry model

```text
active device → open shift → customer registration → visit anchor → sale
                                                                   ↓
                         credit note or return ← source invoice → allocated receipt
approved decision → same original event → authoritative receipt → local receipt
all required shift events → checkout → handover and settlement
```

A payment can name several invoices. A hold propagates through each allocation, stop, approval link, replacement and return reference. A failed registration protects its outlet. An independent subsequent visit may proceed even for the same buyer when only an invoice is held. A damaged record with uncertain effects is more restrictive. Unknown shift ownership, unparseable event bodies and missing history may require support before later work is safe. A chronological predecessor alone is insufficient to infer an invoice dependency. ERP references without a local row still require server validation. Never invent missing prerequisites. Retired Special Orders stay visible without treating them as authority to post. New Pre Orders retain their own ordering and business checks.

A regular retry uses bounded exponential delay with jitter. The browser coalesces manual, timer, focus and reconnect requests, rereads the encrypted snapshot under its lock and persists row deadlines. A server deadline wins over an early manual retry. A short run of upstream failures stops the pass. Native scheduling uses network-constrained WorkManager, a process guard, SQL leases and persisted limits. The foreground checks on resume and at 15-second intervals. Background execution depends on Android scheduling. A closed browser cannot promise a timer. See the [recovery guide](SYNC_RECOVERY_GUIDE.md).

## Accounting and stock checks

- Integer LKR cents and basis points are retained. Unit discounts round half up before multiplication. Separate paid and free lines consume the same SKU balance. Only approved whole units can be sold on the vehicle. There is no automatic zero-cost exception.
- A cash sale must have its related payment committed with the invoice. A credit invoice can legitimately have no payment. Mixed collections, advances and unverified bank or cheque components remain distinct. Clamp holds to their source invoice. Recheck current balances under lock. Cleared, returned and cancelled evidence must agree with the underlying voucher.
- A locally projected balance is provisional. Never infer cancellation merely because an invoice is absent. After a confirmed cancellation, retain the historical event and exclude it from collectible debt, valid invoice reprints and applicable local totals.
- During an open shift compute expected units from the last accepted vehicle count plus the difference between new and previous cumulative, signed movement totals for that shift. Check the session, route, warehouse, missing SKUs and actual per-product quantities. A revision is a download hint. A discrepancy requires warehouse review. It cannot reverse the independently accepted debt update.

## Commerce boundary

Storefront checkout retains the original cart identity. The Medusa workflow hook contacts the private stock bridge and expects its empty HTTP 200 response. The worker reads current Medusa orders, treats wake-ups as hints and records ERP mappings. Website orders belong to the dedicated website party in Finished Goods. The custom sidebar app validates order, delivery, return, capture and refund identities. An order cancellation that fails cannot advance its finance state. Catalogue pagination must be complete and stable before reconciliation. These are parallel commerce protections, with no new Field Sales dependency. The separate application and ERP tests do not establish a connected end-to-end commerce deployment.

## Documentation discrepancies and limits

The earlier architecture described a failed dependency as blocking all newer work, assumed a simple stock equality check and described the pilot only. Current code has selective holds, explicit transfer and reversal deltas, and a separate cancellation feed. Older pilot acceptance material allowing negative vehicle stock is superseded by the later restriction. A last sync timestamp is historical evidence of a successful write or download, never proof that all current rows are complete. The local evidence is described in the [test report](SYNC_TEST_REPORT.md). Open cases are listed in the [matrix](SYNC_EDGE_CASE_MATRIX.md).
