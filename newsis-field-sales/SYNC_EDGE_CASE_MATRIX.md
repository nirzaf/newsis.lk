# Synchronisation edge case matrix

Count one failure condition per ID. Rows may share a root cause or test. These counts are not independent production incidents or numbers of tests. Severity describes impact before mitigation.

- **Hardened** means changed behaviour exercised in a controlled test. A test key identifies the suite and the scope tested. Check the [test report](SYNC_TEST_REPORT.md) for simulated dependencies.
- **Existing verified** means the checked protection was already present, even when new regression tests were added.
- **Partial** means the named combination or environment still lacks direct validation. **External** requires a lab fault or device. Neither status counts as verified.
- Critical covers loss, duplicate effects or financial and inventory corruption. High covers blocking, isolation or reconciliation. Medium covers delays or avoidable intervention. Low covers usability or diagnostics.

|Severity|Hardened|Existing verified|Partial|External|Cases|
|---|---:|---:|---:|---:|---:|
|Critical|19|21|1|1|42|
|High|46|49|7|0|102|
|Medium|8|4|3|2|17|
|Low|1|0|0|0|1|
|Total|74|74|11|3|162|

## Evidence keys

Paths are relative to the Field Sales directory unless indicated. For a partial or external case the key names the closest control, not proof of the missing simulation.

|Key|Tests|
|---|---|
|S|tests/sync.test.ts including the 1,001-event run|
|K|tests/ledger-recovery.test.ts, engine.test.ts, pricing.test.ts, sale-rules.test.ts, returns.test.ts and payments.test.tsx|
|L|tests/live.test.ts for HTTP, conflict text and deadlines|
|T|tests/reconnect.test.tsx and session.spec.ts for the native bridge, session and online status|
|U|tests/sync-status.test.ts and tests/setup.spec.ts for user-visible status|
|B|tests/setup.spec.ts, storage.spec.ts and mobile.spec.ts on Chrome|
|N|FieldSalesTest.kt, ConflictMessageTest.kt and RecoveryTest.kt on Android SQLCipher, using a test delivery service|
|R|Frappe test_server_replay.py, test_recovery.py and the corresponding approval cases in test_sales_rules.py|
|F|Frappe test_financial_sync.py, test_payment_flow.py, test_payments.py, test_returns.py, test_route.py, test_sales_rules.py, test_tour.py, test_automatic_visits.py and test_vehicle_load.py|
|D|scripts/verify_sync_race.py on a second clean synthetic ERPNext site|
|W|Repository root qts-sync/test_replay.py, test_retail_worker.py, test-catalogue-pages.mjs, backend stock-hold.cjs, storefront checkout-replay.test.mjs and isolated finance commit probe|

## A. Network and responses

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|A01|Medium|Offline while queued|Local outbox|Reconnect with original ID|Existing verified|S N|
|A02|Medium|Intermittent or slow connection|Bounded HTTP timeout|Simulated I/O loss recovers, real radio latency unmeasured|Partial|N S|
|A03|Medium|Wi-Fi to cellular handoff|Online and resume events|Test handoff during upload on handset|External|N|
|A04|High|Upload cut after posting|ERP transaction record|Repeat exact ID, verify GL and stock|Existing verified|D R|
|A05|High|Partial response or captive portal|JSON parsing|Reject non-JSON, malformed or unconfirmed replies|Hardened|L N|
|A06|High|Receipt for another event|Existing reference field|Validate optional echo and reject wrong IDs|Hardened|L N F|
|A07|High|Contradictory success and conflict|Status handling|Reject ambiguous receipt, retain work|Hardened|L K|
|A08|High|Late result from prior claimant|SQL lease|Match owner and attempt before setting last sync|Hardened|N|
|A09|Medium|DNS or TLS error|Transport fails closed|I/O simulated, real resolver and certificate failure untested|Partial|N|
|A10|Medium|HTTP 408|Timeout handling|Defer original and retry on schedule across browser restart|Hardened|S|
|A11|High|HTTP 429 across restart or manual retry|Timer retries|Persist server deadline including HTTP date|Hardened|L S B N|
|A12|Medium|Repeated 5xx or maintenance|Scheduled delivery|Back off with jitter, bound consecutive failures|Hardened|S N|
|A13|Medium|Rapid reconnect and foreground overlap|Single queue|Coalesce calls and read current state under lock|Hardened|S N B|
|A14|Medium|Online hint without service|Existing session gate|Preserve local work and respect offline authorisation|Existing verified|S T|
|A15|High|Stale tab after acknowledgement|Encrypted versioned snapshot|Wait briefly for other tab and reread under Web Lock|Hardened|B S|

## B. Device and storage

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|B01|High|Kill before local commit|Atomic local write|Recover last durable snapshot on error|Existing verified|S N|
|B02|High|Process stopped during delivery|Persisted Syncing|Reclaim expired lease, recover original receipt|Hardened|N D|
|B03|High|Device restart|WorkManager and SQLCipher|Android emulator reboot and database reopen passed|Existing verified|N|
|B04|Critical|Battery depletion mid-write|Full synchronous SQLite transaction|Power loss during write or migration needs lab handset|External|N|
|B05|Medium|Doze or OEM worker suppression|Network constraints and foreground polling|Measure delay under restricted background modes|External|N|
|B06|High|Disk exhaustion|Atomic abort|Chrome quota abort, reload and later save passed. Full handset storage pending|Partial|B U S|
|B07|Critical|Unreadable or stale encrypted browser envelope|AES-GCM owner binding|Reject altered version and preserve ciphertext|Hardened|B|
|B08|High|Malformed local allocation|Escrow and queue rows|Hold affected buyer and links, pass separate stop|Hardened|N S|
|B09|Critical|Corrupt SQLCipher page or truncated key envelope|Non-destructive open|Both faults preserved encrypted evidence. Opening the intact test copy recovered the original|Existing verified|N|
|B10|Critical|Failed migration after intermediate schema changes|Transactional versioning|Forced last DDL failure on v1 and v2, original rows and schema survived and upgraded on retry|Existing verified|N|
|B11|Critical|Upgrade with a missing official receipt|Legacy Synced flag|Keep evidence, quarantine status without granting posting|Hardened|N S K|
|B12|High|App update carrying pending work|Existing update guard|Verify replacement install with persisted outbox|Existing verified|N|
|B13|High|Clock rollback during lease or shift|Local offline permit|Bound lease lifetime and reject impossible clock order|Hardened|K N|
|B14|Medium|Browser timezone change at a business day boundary|ISO event times and Colombo business day|Cross midnight, change Colombo to New York, reopen with the same shift and counts|Existing verified|B S|
|B15|High|Logout with pending events|Per-owner persistence|Same account resumes, foreign session cannot claim|Existing verified|N T|
|B16|High|Approved replacement after loss|Encrypted escrow|Revoke original and drain authorised IDs before new work|Existing verified|R S|
|B17|Critical|Device or hardware Keystore permanently lost before backup|Local only|No automatic reconstruction. Escalate using independent evidence|Partial|R|
|B18|High|Unrecoverable or unsealed backup|Encrypted envelope|Offer only backed-up work, reject corrupt content safely|Hardened|R|
|B19|High|Missing state with non-empty outbox|Existing version field|Refuse fresh bootstrap or overwrite|Hardened|S|

## C. Idempotency and concurrency

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|C01|High|Repeated taps on sale and payment confirmation|UI busy state and synchronous action guard|Five immediate clicks each produced one pending sale and one collection after reopening|Existing verified|B S|
|C02|Critical|Same sale repeated after success|Mobile Sync Transaction|One sale, payment and stock deduction|Existing verified|D F|
|C03|Critical|Altered payload reusing posted ID|Canonical digest|Compare committed digest on checkpoint and push|Hardened|R|
|C04|High|Reordered JSON keys in recovery|Local equality test|Sort object keys for comparison, preserve array ordering|Hardened|K|
|C05|Critical|Concurrent writers with stale snapshots|Per-device lock|Use current locked reads. Retry a deadlock in a fresh transaction|Hardened|D R|
|C06|Critical|Crash after ERP commit|Server mapping|Process exit then replay and compare durable counts|Existing verified|D|
|C07|Critical|Crash before local receipt persistence|Durable original|Replay claim after failed local acknowledgement write|Hardened|S N|
|C08|High|Late checkpoint after confirmation|Backup endpoint|Return Recorded, then recover exact receipt, no new conflict|Hardened|R S|
|C09|Critical|Old and replacement devices replay same ID|Device activation|Require matched handoff, active owner and immutable payload|Hardened|R|
|C10|Critical|Manual, foreground and worker competition|Process mutex|Fence drain, live lease, stale completion and repeated backups|Hardened|N S|
|C11|High|Unconfirmed browser save racing another tab|IDB compare and swap|One commit survives and stale write fails closed|Hardened|B|

## D. Dependencies and backlog

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|D01|High|Blocked invoice A and independent B|Stop-aware holds|B continues. Approved A replays original identity|Existing verified|B S N F|
|D02|Critical|Collection or return C depends on A|Invoice references|Wait for linked invoice and review before C|Existing verified|S N|
|D03|Critical|Payment spans blocked and independent invoices|Allocation list|Propagate hold to every referenced invoice and stop|Hardened|S K|
|D04|High|Customer registration followed by sale|Local customer UUID|Hold customer-dependent work until registered|Hardened|S K N|
|D05|High|Multiple events at one visit|Stop anchor|Keep same-stop order until resolution|Existing verified|S N|
|D06|High|Approval or return-credit reference pending|Explicit references|Include approval and note links in dependency checks|Hardened|K S|
|D07|High|Forward stop anchor in restored queue|Stable stop ID|Process provider before dependent on later pass|Hardened|S N|
|D08|High|Circular or self-referencing work|Local ID lookup|Keep cycle held, label dependency, allow other stops|Hardened|S N|
|D09|High|Missing prerequisite or unknown body|Server scope and validation|Hold unknown effects and review missing history. Remote names require ERP evidence|Partial|N K|
|D10|High|Cross-shift work behind a conflict|Shift boundary|Never leapfrog checkout or new check-in|Existing verified|S N|
|D11|High|Failed checkpoint blocks unrelated stops|Escrow before send|Defer failed row and protect linked work only where scope known|Hardened|S N|
|D12|High|Rejected checkpoint treated as permission|Review status|Hold rejection and require valid resolution|Hardened|S N|
|D13|Medium|Permanent validation loops|Manual retry|Pause until correction. No automatic retry storm|Hardened|N S|
|D14|High|Large mixed offline backlog|Stable IDs and serial queue|Drain 1,001 web events and 1,000 SQLCipher records with faults|Existing verified|S N|
|D15|Medium|Long queue of repeated permanent upstream faults|Failure threshold and per-row retry|Monitor oldest pending age. Continuous outage and fairness unbounded|Partial|S N|
|D16|High|Bottle transfer sent while the sale that collected those empties is still waiting|ERP empties balance check|Hold the transfer until every earlier unsent collection or transfer in the shift posts, and let independent stops continue. Android instrumentation test compiled in CI, not executed|Hardened|S N|

## E. Inventory

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|E01|Critical|Vehicle depleted offline|Local cap and ERP recheck|Block 15 against 10 even with item negative flag enabled|Existing verified|F|
|E02|Critical|Two distinct sales compete for the last vehicle units|Inventory validation and ERP submission|One invoice, one review, zero units remaining on the assigned van|Existing verified|D F|
|E03|High|Transfer while shift open|Movement revision and cumulative changes|Apply only verified difference once|Existing verified|S T|
|E04|High|Replenishment while work pending|No blind rebase|Preserve original quantities and revalidate eligibility|Existing verified|S F|
|E05|High|Unexplained manual ERP adjustment|Expected vehicle map|Keep prior stock and report mismatched SKU|Existing verified|S B|
|E06|Critical|Damaged replacement exceeds van balance|Return validation|Check replacement against actual available pieces|Hardened|F|
|E07|Critical|Invoice cancelled during same shift|ERP stock reversal|One reversal, no additional client stock write|Existing verified|F S|
|E08|High|Earlier transfer cancelled this shift|Transfer history|Include reversal in current-shift delta|Hardened|F|
|E09|High|Prior credit note cancelled|Return history|Exclude invalid movement and correctly account reversal|Hardened|F|
|E10|Critical|Paid and free draw on same stock|Combined SKU balance|Check combined quantity at entry and posting|Existing verified|F B|
|E11|High|Product removed with remaining balance|Per-SKU comparison|Reject unexplained missing units|Existing verified|S|
|E12|Critical|Changed UOM or pack conversion|Whole unit rule|Validate original unit and case size|Hardened|K F|
|E13|Critical|Repeated movement download|Cumulative snapshot|Apply zero difference on repeat|Existing verified|S T|
|E14|High|Changed vehicle or missing warehouse|Scoped assignment|Require valid matching van before adopting stock|Existing verified|F S|
|E15|Critical|Old loading form retried after commit|Transfer ID|Return original movement without a second loading sheet|Hardened|F|
|E16|High|Cancelled invoice plus stock mismatch|Independent cancellation feed|Retire matched debt, retain discrepancy|Existing verified|S B F|

## F. Money and settlement

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|F01|Critical|Cash sale with lost response|ERP submission and payment|Verify one Payment Entry and stock posting, balanced GL|Existing verified|D F|
|F02|High|Credit sale with zero individual limit|Online policy check|Keep approved warning rules, retain offline limits|Existing verified|F B|
|F03|Critical|Mixed or partial invoice|Component amounts and evidence|Check split against total and reconcile clearance once|Existing verified|F S|
|F04|Critical|Advance without invoice|Unallocated Payment Entry|Allocate once to future debt|Existing verified|F|
|F05|High|Bank hold on externally settled invoice|Pending evidence|Cap holds to source invoice so other debt stays collectable|Hardened|F K|
|F06|High|Post-dated cheque boundary|Business day and configured limit|Respect 120-day maximum, reject day 121|Existing verified|F|
|F07|Critical|Cheque bounced after settlement|Return and clearance workflow|Restore debt once and verify handover separately|Existing verified|F|
|F08|High|Cheque rejected or reconsidered|Finance separation of duties|Reject self-authorisation and repeated reconsideration|Existing verified|F|
|F09|Critical|Cancelled clearance voucher replay|Stored clearance result|Recheck underlying Payment Entry before returning success|Hardened|F|
|F10|Critical|External collection while offline|Customer and invoice validation|Lock and recheck current outstanding before applying allocation|Hardened|F|
|F11|Critical|Another salesperson concurrently collects the same debt|Customer and invoice locking|Distinct reps, devices and shifts raced for one invoice. One payment, one review and zero due|Existing verified|D F|
|F12|High|Multi-invoice collection plus advance|Split sums and invoice linkage|Reject duplicates and inconsistent totals|Existing verified|F S|
|F13|Critical|Credit note on taxed return|Original billed quantities and taxes|Use original tax and reconcile partial items|Existing verified|F|
|F14|Critical|Repeated or rejected refund|Authorised inspection and accounts|Disburse at most once and exclude rejected cash|Existing verified|F|
|F15|High|Cancellation after partial payment|ERP reference matching|Release only matched debt and relevant holds|Hardened|K F|
|F16|Critical|Later cancellation of cash voucher|Shift cash calculation|Exclude cancelled voucher, preserve historical attribution|Hardened|F|
|F17|High|Invoice amended after download|Explicit cancellation and scoped reload|Only the amendment was collectible after reload. Retried sale retained its original reference and the stale payment was held|Existing verified|F S|
|F18|Critical|Payment failure after invoice handler|Request transaction|Verify savepoint rollback, new review and financial replay|Existing verified|F R|
|F19|High|Daily cash declaration and variance|Settlement and adjustment controls|Verify discrepancy review and handover replay|Existing verified|F|
|F20|Critical|Discount, tax and rounding differences|Integer cents and basis points|Test fixed and percentage discounts and tax reservations|Existing verified|F K|
|F21|High|Outstanding with inconsistent projection|Invoice and customer balances|Stop excess collection on contradictory data|Hardened|K|
|F22|High|Reprint cancelled local invoice|Immutable history|Block reissue as valid document|Hardened|S|
|F23|High|Cancellation and lost receipt coexist|Posted transaction and cancellation feed|Recover original ID then remove only confirmed debt|Hardened|F S|

## G. Master data

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|G01|High|RETAIL price changes before replay|Original line pricing|Reject conflicting business data without silent repricing|Existing verified|F S|
|G02|High|Customer alias replaced after recovery|Receipt mapping|Preserve official names, reject different buyer|Hardened|K|
|G03|High|Disabled item or website template|Server catalogue filter|Enforce eligibility while shared stock stays available|Existing verified|F|
|G04|High|Credit or offline limit changes|Server policy and permits|Revalidate latest limits, never relax offline caps|Existing verified|F K|
|G05|High|Discounts and promotion changes|Approved quote checks|Compare line identity and terms|Existing verified|F|
|G06|High|Tax changes while return awaits inspection|Tax snapshots|Retain original linked tax and recheck unlinked defaults|Existing verified|F|
|G07|High|Route reassigned with draft|Current route and session guards|Hold rebase while draft or unresolved work exists|Existing verified|S F|
|G08|High|Vehicle reassigned mid-shift|Assignment validation|Require matching session and warehouse|Existing verified|F S|
|G09|High|Methods or bank list changed|Versioned directory|Refresh recognised bank fields without replacing route|Existing verified|B S T|
|G10|High|Company or accounting defaults change|Scoped ERP validation|Review mismatched defaults. Full mid-replay reconfiguration untested|Partial|F|
|G11|High|Previously approved offline item invalidated by policy|Replay through normal handler|A tighter transaction ceiling required fresh review. Original digest and amount survived|Hardened|R F|
|G12|High|Stale dashboard settings write|Revision and permission checks|Refuse stale submissions and retain active policy|Existing verified|B|
|G13|Medium|Android app left open between shifts|Download at start-up and sign-in|Foreground poll requests a full pass when the settled route is older than 15 minutes, as the browser already does|Hardened|T|

## H. Access and isolation

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|H01|High|Session expires during work|Local expiry and API gate|Preserve work, sign in as original owner|Existing verified|T N|
|H02|High|Offline window expires|Signed permit and 12-hour maximum|Block new writes, preserve previously saved queue|Existing verified|S N|
|H03|High|Expired CSRF reported as validation|HTTP status mapping|Treat as authentication failure, leave row recoverable|Hardened|L N|
|H04|High|Revoked device reconnects|Server ownership|Lock UI and reject posting|Existing verified|R T N|
|H05|High|Disabled user with old session|Active device check|Recheck enabled account under lock|Hardened|R|
|H06|High|Password reset or role removed while offline|Last valid permit and server scope|Revoked role blocked posting, restoration resumed. End-to-end password reset still untested|Partial|R T|
|H07|High|401 or 403 during drain|Session expiry and denial|Stop delivery and request authentication|Existing verified|T N S|
|H08|High|Read-only mode changes with pending shift|Posting gate|Freeze local entry, resume original queue on reauthorisation|Hardened|T S|
|H09|Critical|Different owner or environment|Scoped storage, app IDs and server identity|Fence another owner and keep separate builds|Existing verified|B N R|
|H10|High|Case-variant device identity|Database device lookup|Compare exact authoritative device ID|Hardened|R|
|H11|High|Unauthorised recovery via fresh activation|Replacement decision|Require approved handoff and matching revoked predecessor|Hardened|R|
|H12|Medium|Technical error exposed to rep|Conflict reason and display mapping|Use safe hints and suppress legacy traces|Hardened|U N R|

## I. Conflict review

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|I01|High|Approval granted while offline|Register returns approved event IDs|Reconnect and replay automatically|Existing verified|S B N|
|I02|High|Supervisor rejects a transaction|Persistent review state|No automatic or manual unauthorised override|Existing verified|R S|
|I03|High|Approved attempt fails business validation|Delivery savepoint|Renew review and consume prior approval|Hardened|F R S|
|I04|High|Duplicate manager decisions|Decision idempotency|Return stored result only for matching decision|Existing verified|F|
|I05|Critical|Superseded approval presented on replay|Review key and state|Check latest decision under lock and fingerprint|Hardened|F R|
|I06|Critical|Approval belongs to another subject|Requester and grant lookup|Reject unrelated, missing or mismatched review|Hardened|R|
|I07|Critical|Approved body changed|Upload fingerprint|Check original before executing posting|Hardened|R|
|I08|High|Several conflicts in one pass|Per-event status|Separate held graphs from eligible uploads|Existing verified|S N|
|I09|High|Review arrives while lease active|Claim identity|No early takeover, retry once eligible|Hardened|N|
|I10|High|Review unavailable or timed out|Fail closed without matching record|Require management investigation. No inferred grant or invented expiration|Partial|R|

## J. Shift and usability

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|J01|High|Offline duty start and end|Ordered events and evidence|Retain offline attendance through retries|Existing verified|S N F|
|J02|High|Shift closure with held invoice|Session barrier|Keep checkout behind unresolved work|Existing verified|N S|
|J03|High|New shift behind unresolved prior work|Ownership and session checks|Prohibit cross-shift dependency bypass|Existing verified|N S|
|J04|High|Mid-tour route change|Approved switch and revision|Preserve original event route and stop|Existing verified|F S|
|J05|Medium|Multiple assigned routes|Assigned route selection|Lock route when shift or pending checkout exists|Existing verified|S F|
|J06|High|Overnight or midnight transition|Opening time and Colombo day|Browser and ERP shifts crossed midnight. Reverse-order replay retained one balanced settlement and two cash receipts|Existing verified|B S K|
|J07|High|Selfie or GPS capture and upload interruption|Evidence inside original event|Retention and synthetic denial tested. Physical camera loss pending|Partial|S N|
|J08|High|Automatic or repeated customer visit|Stop UUID and visit linkage|Do not duplicate or cross customer routes|Existing verified|F S|
|J09|High|Pre Order creation, fulfilment and cancellation|Approval and ERP order state|Respect valid transitions and selection|Existing verified|F S|
|J10|High|Direct invoice cancellation|Approval and scoped polling|Retire collectible balances on explicit proof|Existing verified|B F S|
|J11|High|Retired Special Order in upgraded queue|Legacy review rule|Retain blocked order, allow unrelated uploads|Existing verified|S N|
|J12|Low|No clear retry or attention information|Last sync and pending list|Show counters, last attempt and server-limited retry information|Hardened|U B|
|J13|Medium|No-op reported as success|Telemetry after sync call|Require timestamp change and empty queue. Mock signal confirmed without sending live telemetry|Hardened|T U|

## W. Website boundary

|ID|Severity|Failure condition|Prior control|Mitigation or remaining test|Status|Evidence|
|---|---|---|---|---|---|---|
|W01|Critical|Return replay after a differently ordered delivery|ERP receipt lookup|Check delivery and return identities and counts|Hardened|W|
|W02|Critical|Capture or refund ID reused with other provider or payment|Finance event map|Bind source evidence to posting|Hardened|W|
|W03|High|Sales Order stale after Delivery Note cancellation|ERP workflow|Reload before cancellation and verify replay|Hardened|W|
|W04|High|Finance marked cancelled after order failure|Order worker|Require successful cancellation and settlement evidence|Hardened|W|
|W05|High|Malformed settlement blocks later orders|Polling loop|Isolate invalid order and record failure|Hardened|W|
|W06|High|Missing, changed or reversed delivery or return|Audit mappings|Escalate inconsistent evidence|Hardened|W|
|W07|High|Unstable catalogue pages|Paged Medusa list|Reject duplicates, incomplete counts or wrong offsets|Hardened|W|
|W08|High|Proxy returns 200 HTML or 202 for stock hold|Private checkout bridge|Require exact empty 200 contract|Hardened|W|
|W09|High|Delayed confirmation clears new cart|Cart storage|Remove original ID only|Hardened|W|
|W10|Medium|Storage restriction after completed checkout|Receipt cache|Preserve confirmed outcome despite cleanup failure|Hardened|W|
|W11|Critical|Crash around finance commit|ERP mapping|Count one order, delivery, bill, payment and stock effect|Existing verified|W|
|W12|High|Connected Medusa, PostgreSQL, Redis and ERP outage|Separate worker and ERP recovery|Component probes passed. Full linked failover pending|Partial|W|
|W13|High|Unreadable individual order response|Order ID check|Continue other orders but invalidate stock projection and defer orphan decisions|Hardened|W|
|W14|High|ERP returns same full page repeatedly|Ordered ERP pagination|Stop on repeated full page without treating repeated parent attributes as errors|Hardened|W|
