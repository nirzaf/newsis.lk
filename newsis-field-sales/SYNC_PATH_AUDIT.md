# Synchronisation path audit: stale data and manual retries

Reviewed 31 December 2026 on top of PR #78 (`fix/autonomous-field-sync`, automatic shift refresh). This audit asks one question for every path between Field Sales, ERPNext and QTS Commerce: can data quietly go stale, or can work stop until somebody presses a retry button? It complements the [architecture audit](SYNC_ARCHITECTURE_AUDIT.md) and the [failure matrix](SYNC_EDGE_CASE_MATRIX.md). It covers code and local tests only. Nothing here was run against a live server, ERPNext site or production data.

**Confirmed** means reproduced in a test that failed before the fix. **Suspected** means found by reading code and not reproduced here.

## Paths, triggers and failure behaviour

|Path|Trigger|On failure|How a user sees staleness|
|---|---|---|---|
|Browser outbox (`packages/web-outbox.ts`)|15 s foreground poll, `online`, a new pending record, manual Sync & retry|Per-record backoff with jitter (2 s doubling to 15 min), server Retry-After, pass pause after three upstream 5xx. Permanent 4xx becomes Failed and waits for manual retry. 409 goes to supervisor review and replays automatically after approval|Sync activity counts, per-record message, next retry time|
|Android outbox (`OutboxWorker.kt`, `Ledger.kt`)|WorkManager one-time work, 15 min periodic work, foreground `Native.sync`|Same classes as the browser, with SQL leases and WorkManager backoff|Same Sync activity screen through the native snapshot|
|Route refresh (`FieldStore.updateRoute`)|Start-up, sign-in, manual, transfer revision hint, settled open shift every minute with 1, 2, 4, 8, 15 min backoff (PR #78), between shifts every 15 min|Stock mismatch rejects the snapshot and shows a notice. A write during the download discards the snapshot and the next slot retries|Last download time, "As of" on balances, refresh notice|
|Invoice cancellations|Every pass and before a collection|Logged, retried on the next poll, never blocks uploads|Balance stays until the next successful read|
|Bank directory|Every registration|Kept at the previous revision|None needed|
|Approvals|Every registration (`approvedIds`)|Unapproved conflicts stay held|Awaiting approval count|
|Market return decisions|Route refresh|As route refresh|"Synced · awaiting decision update"|
|Bottle returns|Sale (credit and empties receipt post with the invoice), `bottle_transfer` outbox record, storekeeper accept, reject and inspect on the server|Outbox rules. Transfer status arrives with route refresh|Transfer status on the Bottles screen|
|Shift open and close|`checkin` and `checkout` records|Checkout never passes held or failed work in its shift|Sync activity|
|ERPNext scheduler|Hourly SMS retry, minute customer SMS, 5 min daily reports, attendance jobs|Job specific (see S5)|Desk records only|
|QTS catalogue bridge (`qts-sync/worker.ts`, `sync.ts`)|Signed ERP event (2.5 s delay), catalogue save, start-up, every 5 min|BullMQ 4 attempts with 10 s exponential backoff. Per-template issues recorded. `/health` 503 when the last run failed or is older than 12 min|Run history and health endpoint|
|QTS order worker (`qts-sync/orders.py`)|Medusa subscriber wake, then every minute|Backoff 5 s doubling to 120 s. Projection kept 180 s and deleted on any order wake or failure|QTS Sync Record review states|
|Checkout stock bridge (`qts-sync/checkout.py`)|Medusa complete-cart hook|Rejects a stale projection or blocked SKU|Checkout error|

## Confirmed and fixed

### F1. A bottle transfer could overtake the sale that collected its empties (matrix D16, High)

ERPNext checks the vehicle empties balance when a `bottle_transfer` arrives (`bottles.dispatch` → `bottle_rules.dispatch_lines`). Collected bottles reach that balance only when their sale posts. The outbox treated the transfer as independent, so when the earlier sale was waiting (a single 503, a retry delay or a supervisor review) the transfer was sent first, rejected with "Not enough empty bottles in the vehicle" and marked Failed. Because a failed transfer was a hard barrier, every later record in the shift then stopped until somebody pressed Sync & retry after the sale had posted.

Fix: in both the browser outbox and the Android ledger a transfer now waits for every earlier unsent sale with bottle returns, and every earlier unsent transfer, in the same shift. A waiting or failed transfer is held the same way as a sale, so independent stops keep moving. A shift close still stops at any held work. Tests: `tests/sync.test.ts` (fails before the fix) and `FieldSalesTest.bottleTransferWaitsForItsEarlierCollectionWhileOtherStopsContinue` (compiled by CI, not executed: CI has no emulator).

### F2. Android left open between shifts never refreshed route data (matrix G13, Medium)

Between shifts the browser downloads a settled route every 15 minutes. On Android the foreground poll only refreshed bank choices whenever there was no open shift, so a device left open (for example after closing a shift, or overnight within the 12 hour session) kept yesterday's stock, prices and balances until restart or sign-in. Fix: the poll asks for a full pass when the settled route is older than 15 minutes, and a failed download waits for the next 15 minute slot. Test: `tests/reconnect.test.tsx` (fails before the fix).

## Suspected or by design, not changed

- **S1. Saved cart or held record pauses automatic refresh.** A draft, or any record that is not confirmed (Failed, Conflict, pending recovery), stops every automatic route refresh for the shift, so balances, inspection decisions and transfer status stay at the last download. This protects unconfirmed work from being rebased. It is shown on Sync activity and on balances ("As of"), but not on the home screen.
- **S2. Permanent rejections wait for a person.** A 4xx rejection stays Failed until manual retry (D13). A failed stock transfer, load, check-in or check-out still stops later records in its shift. These are deliberate barriers.
- **S3. One blocked web order freezes its sibling sizes.** In `qts-sync/sync.ts` a SKU blocked by an unresolved order throws inside the template loop, so sizes after it in the same template skip price and stock updates until the order is resolved. Not reproduced: the in-memory test needs `/run/qts` fixtures and the bridge dependencies, and a fix would change the production commerce bridge.
- **S4. Open order exceptions keep the catalogue bridge red.** Any open QTS Sync Record exception marks every catalogue run failed, adds three BullMQ retries per run and keeps `/health` at 503. Data still updates. The risk is that a permanently red health check hides a real stall.
- **S5. SMS retries without a phone or template never surface.** `notifications.retry_pending` skips such rows without changing their state, so they stay Pending with no review flag. Customer SMS only. Needs a bench to test.
- **S6. Android foreground and background commits can race.** If the background worker commits while a foreground refresh downloads, the refresh can fail with a version mismatch and wait for the next slot. Not reproduced (no Android SDK here).
- **S7. Server cost of minute refresh.** Each eligible device makes ERPNext build a full bootstrap every minute during a settled shift. Revisions shrink the response, not the work. Not measured.

## Financial safeguards

No change to event identity, digests, duplicate prevention, posting gates, approvals, credit or stock ledgers, cash handling or the release gate. F1 only adds a wait before a transfer is sent and holds a transfer instead of stopping the queue, using the same hold rules that sales and payments already use. F2 only schedules an existing download. No doctype, migration, patch or server file changed.
