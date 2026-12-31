# Recovering NEWSIS Field Sales work

## For the salesperson

Open **Sync activity** from the status button. Keep the app data, original phone, account and browser profile. Never re-enter a saved transaction because its confirmation is missing. Never clear site data, reset the database, uninstall the app or create a replacement invoice to remove a warning.

**Total pending** includes everything still missing a confirmed receipt. **Awaiting approval** and **Needs attention** are subsets. **Synced** counts confirmed rows. The last successful sync can refer to an earlier transaction or download. Even zero pending uploads does not prove the latest return decision or balance has arrived. With the app open, online, and the assigned shift settled, the route data refreshes automatically at roughly one-minute intervals; transfer revisions can trigger a sooner refresh. Check Last download / the balance as-of time. New drafts, unresolved transactions, connectivity, server limits or mismatched stock can defer a refresh. A draft saved while a pull is in progress keeps its original version; the late response cannot replace it. The last successful download time changes only when a new snapshot is accepted, and a failed refresh notice remains visible through routine checks until the route can be refreshed. Repeated failed automatic pulls wait longer each time (2, 4, 8, then 15 minutes) and return to one minute after a successful download, while server rate limits still take priority. Sync & retry remains available. A stock, permission or supervisor conflict must be reviewed by the authorised role; automatic sync never overrides it. Check the individual invoice and outstanding amount before collecting.

|What you see|What to do|What happens next|
|---|---|---|
|Saved locally, pending, or connection unavailable|Keep the original record. Reconnect and open the same workspace|The app retries eligible work automatically|
|Syncing after interruption|Allow the active attempt time to finish|A restart can recover the same ID after the current claim expires|
|Next retry when online|Wait until the indicated time. Keep a browser tab open or resume the app|The time is the earliest opportunity. Network, device and dependency restrictions may delay it|
|Sign in again or access denied|Use the original authorised account. Contact management about a disabled device or role|The saved queue remains scoped to its owner|
|Waiting for a linked transaction|Check earlier entries for the same outlet, visit or invoice|Independent visits can continue. A collection, return or checkout may still have to wait|
|Waiting for approval|Give the supervisor the record type, approximate time and short reference over an approved internal channel|After a valid decision the next online check retries the same record|
|Rejected or validation failed|Contact the supervisor. Preserve the original. Use **Sync & retry** only after correction|An unauthorised request stays blocked. Manual retry cannot override a server limit or decision|
|Receipt missing or saved data incomplete|Keep the device intact. Contact support before attempting to collect or reprint|Uncertain records remain protected. Some unknown effects require stopping that shift|
|Storage full or unable to save|Release space outside NEWSIS. Check Sync activity and the original draft before continuing|If the result is uncertain, ask support to verify the original before entering any new transaction|
|Vehicle count differs|Report the affected item, vehicle and actual count. Do not force a stock adjustment or resell disputed pieces|Confirmed cancellations can still remove debt. Unexplained inventory stays under review|

After the synchronization reliability follow-up, saving another transaction during a running foreground upload requests one automatic follow-up instead of waiting for the next poll. A malformed incremental route response discards the revision cache, not the accepted local route or pending work. The next eligible automatic download asks for the full data; check the **Last download** time before relying on new balances. An incomplete device check or unconfirmed backup reply never grants new posting authority; keep the original record and follow the same retry and review procedure. See the [follow-up audit](SYNC_RELIABILITY_FOLLOWUP.md).

When the client is idle between shifts, an Android route refresh waits if another foreground sync is running or the server requests a later retry; the next eligible check can claim the slot. A damaged bottle collection cannot release a dependent transfer. Preserve the original record and ask the office to inspect it.

An offline or projected balance can be stale. Do not collect on an invoice reported cancelled until the official status is checked. Android may postpone background work under battery restrictions. Opening the app while online gives it a foreground opportunity. A closed browser does not run an outbox worker.

## Supervisor and finance procedure

1. Locate the original in **Approval centre** or **Sync issues** using authorised staff access. Confirm the rep, device, route, shift, customer and type match. Check for an already posted ERP reference before releasing a retry.
2. If a posting exists, compare invoice status, receipts, Payment Entry allocations, Stock Ledger movements, Payment Ledger and GL. A missing phone response alone is no reason to cancel, repost or adjust balances. Recover the original receipt through normal sync.
3. For a genuine shortage inspect the vehicle warehouse, transfer, cancellation and return history. Include free items and replacements. Resolve any real discrepancy using the normal warehouse approval process. Accounts must verify missing valuation. Never enable negative inventory or grant blanket zero-value posting.
4. For disputed collections, check current outstanding, cancelled vouchers, credit notes, pending bank and cheque evidence, advances and earlier payments. Escalate contradictions to Finance. Preserve the original transaction and follow approved ERP correction procedures.
5. Approve only the latest matching review after its underlying cause is resolved. A review permits a retry, never an override of server validation. If another conflict appears, review the new evidence. A rejected, missing, stale or mismatched decision cannot release a transaction.
6. Confirm a final ERP reference and matching ledger effects before closing the case. Verify ordinary receipts independently of disputed work. Never force shift settlement to hide a queue discrepancy.

## Replacement, escalation and operations

- If a device is available, let it finish saving and backing up before replacement. A draft recovery copy on that phone is separate from encrypted server escrow. Only completed backups are recoverable remotely.
- Verify the salesperson and replacement ID, then use the existing replacement approval. The predecessor must be revoked. Use a clean authorised assignment without a separate draft or unsent work. Let the replacement recover its queue, post original IDs and refresh before creating new work. Preserve the old device for reconciliation if it returns.
- If a backup is absent, corrupt, from another owner or conflicts with current drafts, stop the handoff. Compare authorised ERP and device evidence. Never copy authentication material, edit queue rows or reconstruct a missing financial event automatically.
- Escalate repeated service failures after the next eligible retry, dependency cycles, permanent validation failures, invalid receipts, unrecognised storage or mismatches. Record only app version, workspace type, time range, operation, counts, status category and whether the device restarted. Keep private identifiers inside authorised systems. Do not attach raw payloads, GPS, images, logs containing financial data or secrets.
- Operations should compare queue age, failure category, last confirmed progress and retry deadlines. For an authorised rollout use NEWSIS-only read-only observability and compare deployment marker, aggregate errors and correlated activity across versions. A drop in pending events without corresponding receipts is a stop condition. This audit made no production observations.
