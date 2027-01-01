# NEWSIS.lk changelog

[Release Notes](README.md) › [User Guide](user-guide/README.md) › NEWSIS.lk changelog

[User Guide](user-guide/README.md) · [Coverage and limitations](coverage.md)

The entries below use Git author dates and abbreviated commit IDs. The audited main history has no release tags or published GitHub Releases. Component numbers are recorded only where the repository names them. Dates do not certify a production cutover.

## Cost-confidential customer sales & receivables workspace (isolated candidate)

A dedicated, opt-in workspace permits a scoped user to submit ordinary customer invoices and incoming receipts without exposing manufacturing costs, raw valuations, purchase rates, profits or general ledger records. It replaces unrestricted standard ERP screens for that account, not for all staff. A private journal records approved input, current draft version, authenticated requester, redacted preview and posted voucher. Native ERP validations, stock, credit and accounting checks remain in force. Duplicate or racing submissions are handled with stable request IDs, locks and the same-request retry protocol.

**Operator safeguards:** New role/profile and schema are not applied to any existing user. Native cost-bearing routes and generic report/export/print/file/Insights/realtime authentication fail closed for the dedicated identity, including role drift or expired scope. Existing Auto Email Report delivery omits restricted recipients without editing the report schedule or affecting ordinary recipients. Customer receivables snapshots are prepared, reopened and printed in the safe workspace; no arbitrary native report is enabled. Standard ERP staff retain their existing interfaces. Only ordinary LKR invoices and allocated incoming receipts are in scope; no advances/refunds/cancellations, nonstandard stock/unit pricing or supplier and journal operations.

**How to review:** In a synthetic isolated test environment, sign in with the new role, choose an assigned customer, preview and submit an ordinary sales invoice, allocate and submit an incoming receipt, prepare the resulting receivables report. Repeated submission must return the original voucher; stale or over-allocated receipts cannot post; another customer's documents, raw ERP endpoints, cost reports, prepared attachments and linked file routes must not be exposed. Confirm safe outputs contain selling amounts only and ordinary staff workflows remain unchanged. Browser summary print is not statutory invoice certification.

**Invoice accuracy review fixes:** ERPNext now populates native tax rows before the preview calculation, including taxes supplied only by an item tax template. Customer previews, submitted records and safe print summaries use the effective rounded receivable and explain nonzero rounding adjustments. Synthetic regression coverage checks both rounding directions and collecting the exact payable balance. No changes to tax configuration, role assignment or financial data in production.

**Release status:** Isolated source/testing candidate only; no production user, permission, posting configuration or records changed. [Detailed handoff, acceptance and rollback](../../deploy/ci/confidential-sales-handoff.md). Separate explicit approval is required before merge or production adoption.

## Engineering · validation time and release checks

Pull requests report affected applications and the checks they need. A final check verifies the results against the tested revision. Field Sales browser checks can run alongside Android verification. Main releases and the nightly schedule run the full suite. Only a main push can enter the deployment workflow. See the [delivery guide](../../deploy/ci/README.md).

## Field Sales: Bottle returns desk and reports (read-only release candidate)

**Symptom:** The management page said “Could not load bottle returns. Check access and retry.” The Live gateway returned 404 without sending the read request to ERPNext; changing the user's roles or reinstalling the app would not repair this.

**Scope:** Forward the two existing read endpoints for the desk and reports in Live and training. Existing sign-in, workspace and Field Sales role checks still apply. No stock, credit, approval, value-changing, expense, Android or permissions changes. Bottle transaction buttons are **not** restored by this read-only correction.

**How to verify after operator rollout:** Sign in as an existing authorized manager, warehouse or accounts user and open **Field Sales → Bottle returns**. Confirm the desk loads (it may legitimately be empty), or the expected “not enabled” notice appears if disabled. If enabled, open one appropriate report; do not create a return or credit for testing. No mobile update required. A generic load error after rollout warrants checking the new request's status rather than granting broader access.

**Release safety:** Real nginx with a synthetic upstream tests both gateways, workspace and upstream denial, all five excluded transaction routes, and unknown routes. The operator must check the live mounted gateway, not just the source template. This exact read-only release (including receipt-verified retries) skips optional source checkout retirement to preserve rollback points without running a needless site backup; unrelated release behavior remains unchanged. See the [operator handoff, checksums and rollback](../../deploy/ci/bottle-read-gateway.md). No live publication is implied by this entry.

## 1 January 2027

### Android autonomous expense synchronization (release candidate)

**What changed:** Expense uploads in the Android client use a separate, persistent WorkManager job and the same native drain for manual/foreground requests. Saving a receipt commits to the existing encrypted journal before scheduling work; a pending original can now be delivered while the app is normally backgrounded or its process has been reclaimed and connectivity is available. The existing sales outbox, invoice/stock/return/payment flows, authentication, backend schema, receipt policy, spending limits, approval and accounting behavior are not changed. Browser sync still needs an active page. This candidate targets Live 2.11.0/versionCode 30 and Training 2.5/versionCode 16; it is not a signed public release.

**Reliability and safety:** Network and battery constraints, bounded batches, exponential jittered retries, persisted server backoff and exact mutation replay. Strict acknowledgement validation checks the full response, UUID, revision and owner before removing the original receipt. One native drain prevents foreground/background overlap; short atomic journal updates preserve newly recorded expenses and don't touch the sales ledger version. Compare-and-swap form saves rebase only explicit version conflicts. A lost acknowledgement or process interruption preserves the immutable original. Permission/device/session changes stop delivery; no work crosses owners. A 423 pause retains the confirmed-unaccepted original without repeated uploads, permits independent corrections to proceed and checks for authorized reopening; validation/revision conflicts remain for review. An explicit manual refresh cannot bypass server Retry-After. No credentials/images in WorkManager payloads or logs.

**Verification steps (training only):** Install the separately verified higher-version training APK on an isolated emulator/handset. Use an approved training representative and synthetic receipt. With network unavailable record an expense once and verify its local pending state. Leave the app normally (Home/recents, not force-stop); restore connectivity and allow Android to schedule the worker. Confirm the original UUID/receipt reaches the training ERP exactly once, then reopen and verify the accepted status/history and unchanged sales queue. Repeat with dropped response, process restart, concurrent form save, session/account change, paused new entries, a validation rejection and server Retry-After. Keep manual Refresh expense status as a fallback. A physical handset test is still required: WorkManager execution depends on Android/OEM battery and background restrictions; explicit force-stop normally requires the app to reopen. Don't test finance with fictitious production data.

**Recovery:** Preserve the encrypted journal and original IDs; never clear app storage, recreate an expense, or undo a financial record to resolve a retry. The existing setting to pause only new expense entries remains available to authorized operators. Use standard signed APK release gates, two verified rollback points plus the live release, and the existing operator-approved acceptance process. No production configuration or data changed in this candidate. See [expense management guide](../../newsis-field-sales/EXPENSE_MANAGEMENT.md) and the pull request for actual verified tests.

## 31 December 2026

### Commerce dependency security fixes (release candidate)

**What changed:** Both commerce components retain Medusa 2.25.1 and their existing first-party application code. The targeted pnpm overrides and regenerated frozen lockfiles replace the seven distinct published vulnerabilities behind the nine open Dependabot alerts in the December 31 review. Backend: `glob` 14.0.6/14.0.9 → 15.0.14, `minimatch` 11.0.20 → 11.0.26, `@isaacs/nonrecursive-glob-match` 1.1.9 → 1.1.13, and `tar` 8.1.12 → 8.2.2. Storefront development: `minimatch` 11.0.21 → 11.0.26 and its matcher → 1.1.13. The additional Windows tar extraction advisory discovered by candidate auditing (CVE-2026-161966) is also covered rather than installing the affected 8.2.1 release.

**Risk reduction:** Prevent excessive CPU or memory consumption by crafted matching inputs (CVE-2026-162207 and CVE-2026-162208), incorrect exclusion/filtering in filesystem enumeration (CVE-2026-162268, CVE-2026-162270, CVE-2026-162274 and CVE-2026-162277), and Windows archive path handling (CVE-2026-161970 and CVE-2026-161966). These third-party advisories do not establish a compromise in NEWSIS.

**Compatibility:** All patched packages are published by their original npm maintainers and support the existing production Node 24 runtime. Glob 15 changes its internal path-scurry dependency and no longer exposes the old streaming API; the actual Medusa CLI, framework, Admin bundler and Vercel file tracing consumers use the supported synchronous/asynchronous interfaces. Pnpm's valid peer re-resolution for BullMQ and Medusa's Redis modules selects pg 8.23.1 rather than 8.20.0; both versions were already present in the previous lockfile. No new or updated PostgreSQL driver package is introduced. A compatibility pin that made peer resolution invalid was not retained. ERPNext, sales/invoice/stock/collection/expense rules, promotions, mail configuration, routes, schema, secrets and Android version are unchanged.

**Verification:** pnpm 10.34.10 regenerated the locks; both full npm audits returned zero findings. On clean Linux Node 24.24.0 images the frozen installs, both production builds and TypeScript checks passed. Actual consumer resolution, stable version floors, bundled/raw matcher behavior, glob exclusion and tar archive round-trip are now checked in delivery CI. Local storefront unit/SEO tests 73/73; backend unit/commerce tests 61/61, printing 6/6, scheduler, 22 mail-event and privacy checks, SMS permission checks and order account-isolation checks passed. On disposable loopback-only PostgreSQL 17 and Redis 8.6, the compiled application completed migrations, established Redis connections and returned HTTP 200; authenticated Centre permissions, concurrent revision conflicts, preview, scheduled publication, history and rollback, native discounts/coupons/caps/expiry/repricing and restoration all passed. The normal full hosted delivery regression suite and its exact-head status remain the release gate; see the pull request.

**Rollout and rollback:** Use the normal reviewed NEWSIS delivery pipeline, not a manual package upgrade on the VPS. Recheck deployed public and admin/commerce health and Dependabot's rescanned default branch; notify only after success. These changes require no new Android APK, migration or data conversion. Standard rollback retains the live source and two verified recovery points; an older image would reintroduce the prior dependency findings, so use rollback only if needed and fix forward promptly. No alerts were dismissed or suppressed.

### Field Sales expense management (release candidate; disabled until operator setup)

**Scope:** A separate expense ledger and revision history in the NEWSIS ERPNext v16 custom application, independent of invoicing, stock transfer, sales collections, settlements and accounting. Add a new expense from More, select a backend-managed category, enter amount/date/description, capture or upload private receipt, retain own history/status, and automatically sync on save/reconnect/resume/foreground. Approvals do not mean reimbursement or payment.

**Administration and policy:** System Managers manage enabled/disabled categories, optional limits, receipt requirements, pending-edit and rejected-resubmission permissions, ordinary approval and conditional autoapproval thresholds. An exceeded limit always goes to review irrespective of ordinary autoapproval. Separate manager/Accounts approval switches, server roles and revision locks govern decisions; self-approval is prohibited, rejection reasons are required, approved expenses are immutable. User/company/device scope derived server-side; request mutation UUID and payload digest prevent duplicate expense actions. Private photos are attached to immutable revision records and retrieved only through scoped authorization.

**Reports:** Per-day, monthly, representative, category and status totals, with filtered entries and XLSX sheets. Colombo dates, exact integer cents, no formula execution, no silent truncation. Approval never writes a payment, invoice, stock or GL document.

**Compatibility and recovery:** New feature is disabled by default; management navigation is gated on schema availability. Separate encrypted browser/Android journal, foreground expiry/reconnect/interval sync with bounded retries and manual refresh. Existing outbox ordering, shift, sales invoice/payment and stock workflow remain unchanged. The Android expense journal is additive; separate stopped-app WorkManager delivery is not included. The four DocTypes and proxy allowlists require operator schema adoption on training and live separately. Do not merge until the schema/proxy release handoff is verified. A new signed higher-version APK is required for installed Android clients; no version bump in this PR. Retain the original expense, receipts and audit evidence on rollback; no data deletion or financial reversal.

**Testing and rollout:** Local Bun 1.5.0: 338/338 tests across 31 files, TypeScript, lint (0 errors, 31 warnings / 129 infos), training and production-configured builds, and two real Chromium mock-ERP journeys passed. Six pure Python policy tests and Python compileall passed. The guarded ERPNext integration and Android encrypted journal instrumentation tests are authored but not executed locally; hosted CI and isolated ERPNext/physical device acceptance remain release gates. See the [technical, configuration and rollout guide](../../newsis-field-sales/EXPENSE_MANAGEMENT.md) for acceptance criteria, test commands, limits and the required isolated ERPNext and physical Android validation. The PR body records actual checks and exact head. No production changes or live financial records are included.

### Optional homepage promotional pop-up (release candidate)

**What is new:** QTS Commerce Admin → Storefront → Promotional Offers (or Flash Sales) → **Homepage pop-up → Show as pop-up**. Promotion artwork, copy, terms, existing product/catalogue destination, device visibility, campaign schedule and applicable deal appear in a responsive dismissible dialog. The original inline display locations remain separate. No existing offer is opted in and no campaign is enabled, created or published by this release.

**Rules and safeguards:** Only active eligible public snapshot entries may be selected. Existing linked promotion enrichment, schedule/seasonal selection, strict URL/media validation, role and stale revision guards are unchanged. Higher priority wins; Featured offer and stored order break ties. A single pop-up appears after one second on the homepage only, not over an active dialog or after shopper interaction. Close button, Escape, outside-click dismissal and Shop now are available; keyboard focus is trapped and restored by accessible dialog primitives. Whole artwork uses `contain` with bounded mobile height and no animation. The browser stores only a Colombo-day number for the global once/day limit. Session or in-memory fallback tolerates denied storage; the usual exact-origin admin preview bridge never consumes the live cap. Untrusted preview URLs cannot force the pop-up. No new tracking, network requests, dependencies, database migrations, product price or promotion rule changes.

**Compatibility:** An optional boolean in the two matching storefront contracts; strict backend schema validation disallows malformed values and publication requires alternative text for popup artwork. Legacy records with the field absent behave unchanged. Turning the toggle off omits the field on the next save.

**Verification:** 48/48 storefront unit tests, storefront TypeScript, focused ESLint, and the serial production client/SSR bundle plus compiled CSS verification passed locally (Node 24.24.0, pnpm 10.34.10). Chromium 158 isolated actual homepage tests passed competing priority, close/Escape/focus/Tab, once/day and a prior-day cap, CTA, mobile containment, blocked storage, legacy/expired/inactive/unpublished, safe paths, unsigned preview URL and shopper interaction. Screenshots used synthetic campaign artwork. The backend schema/admin and hosted production delivery are release gates; see the PR and exact-head workflow for final status. No real production promotion was created or activated in testing.

**Rollout and rollback:** Release the feature through the normal delivery workflow without activating any live offer; use the [operator guide](../storefront-centre.md). Before rollback to an older backend whose strict schema does not recognise the new optional field, switch off saved pop-ups, save and publish the reviewed draft (and review any scheduled revision). This removes the optional property from the current draft and avoids older-schema write rejection. Do not delete historical revisions or change promotion codes or financial data. Retain the normal two verified rollback points plus live release.

### Promotional artwork remains fully visible (release candidate)

**Previous behaviour:** The homepage Special offers, Offers page and other shared promotional cards forced uploaded artwork into a 3:2 cover frame. Portrait and square campaign designs could lose embedded prices, headings or terms at the top/bottom (and wide artwork could lose its sides).

**Change:** The shared promotional-card image reserves a responsive 4:3 frame, centres the full source using `object-fit: contain`, and uses the card’s existing background where aspect ratios differ. A 440px desktop cap and responsive mobile cap keep layouts bounded; compact desktop placements retain their 180px cap. The entire asset is shown without distortion or editing, preserving admin artwork, alt text, copy, placement, links, eligibility and existing promotion data. Admin previews use the same shared card. The independently released homepage pop-up retains its own uncropped artwork rules. Hero videos, product thumbnails and checkout calculations are unchanged. No dependency, migration, configuration change or data mutation.

**Verification:** Chromium 158 synthetic portrait/square/wide fixtures with edge labels and all four corners visible: 24 image-fit/box containment checks passed across 320, 390, 768 and 1366px viewports and regular/compact placements; no horizontal overflow. Before/after screenshots show the former cropping and the corrected frame. Two CSS regression tests passed. The shared homepage rendering test checks artwork source, alternative text and reserved dimensions; the entire storefront unit suite passed 48/48. Node 24.24.0 and the pinned pnpm 10.34.10 were used. The client bundle compiled, but the SSR build and typecheck were terminated by the local host (exit 137); full lint reported three errors and 12 warnings in unchanged TS/TSX files. The original PR #81 hosted validation passed; the integrated branch requires fresh checks against the released popup code. The supplied production screenshot is the defect report; the original live asset was not retrieved for pixel comparison. See the PR for final test/build results and hosted checks.

**Rollout and rollback:** After required PR validation and the normal storefront deployment, open the published homepage Special offers and Offers page on desktop and mobile and confirm the client’s styling-powder artwork shows its full top/bottom text and sides. Review any compact cart/checkout placement using the same configured promotion. No image re-upload or promotion re-publication is required. If needed, revert this isolated stylesheet change via standard release recovery; retain the live release and two verified rollback points. Do not restore or rewrite promotion data.

### Field Sales synchronization reliability follow-up (release candidate)

The follow-up review of [the sync architecture and earlier 160-condition matrix](../../newsis-field-sales/SYNC_RELIABILITY_FOLLOWUP.md) identifies four residual client-side defects. The applied fixes are additive to PR #78 and preserve the existing one-minute settled-shift refresh, exponential error backoff, manual sync and ERPNext permissions.

| Change | Previous issue | Intended effect |
| --- | --- | --- |
| Coalesced committed-event wake | A new transaction saved during an active outbox batch could lose its immediate sync trigger. | A distinct durable event gets a follow-up automatically when the current pass completes, without overlapping drain or turning status changes into retry loops. |
| Validated route snapshot cache | Malformed or duplicate revision-bearing master data could remain cached and reused on unchanged-collection responses; standalone data did not invalidate earlier revisions. | Validate the complete hydrated snapshot before caching, reject explicit invalid collection/scope/revision data, and request the full route on the next eligible automatic retry. The last accepted route and balances remain intact. |
| Browser financial acknowledgement parity | Wrong-event or contradictory checkpoint evidence and falsey error envelopes could be mistaken for confirmed backup/receipt. | Reject ambiguous acknowledgements while retaining the original queued UUID, existing review/Retry-After rules and independent eligible stops. |
| Device registration validation | Malformed shift/revision/approval hints or offline work-window fields could poison local state. | Reject incomplete device information before applying a new access grant or local work window; preserve pending records and retry through the normal authoritative gateway. |

This is a client-only change; no new dependency, API, database/DocType migration, native scheduling policy, financial posting behaviour or Android release version is included. The new cache validation may require a full download after malformed responses; monitor response time and resource use during training. Automatic sync must never invent an approval, force stock, discard pending transactions or duplicate accounting entries. See [recovery](../../newsis-field-sales/SYNC_RECOVERY_GUIDE.md).

**Local verification:** Verified on the isolated branch based on merged main `a7a655c` using Bun 1.5.0: 328/328 tests across 30 files, TypeScript, lint (exit 0, existing 31 warnings and 121 informational diagnostics), separate training and production-configuration bundles, and six targeted synthetic Chromium journeys passed. The browser tests cover a second collection saved during a busy upload, malformed incremental snapshot/full automatic recovery, market-return approval and outstanding refresh, cancelled debt with stock mismatch, independent approval retry, and encrypted outbox/Retry-After/two-tab idempotency. No live ERP/customer data, signed Android build or physical handset test. Final hosted CI is required before release.

**Integration with PR #79:** After merge `4c062c9`, the follow-up was recombined with the bottle-transfer dependency and Android idle refresh changes. During review, the 15-minute idle download claim was guarded against an already-running foreground pass and an active server retry deadline, so the next eligible check can still refresh. A damaged bottle collection payload now fails closed without throwing while evaluating its dependency; no held transfer is sent. Three new regression tests cover these conditions. On the integrated source: 333/333 tests in 30 files, six targeted Chromium journeys, TypeScript, lint (unchanged 31 warnings/121 infos) and both local builds passed. The combined handbook checker passed. These are synthetic/native-bridge tests and do not replace physical Android instrumentation or isolated ERP acceptance.

**Rollout/rollback:** Wait for required validation on the exact PR head. Verify the synthetic browser workflows in training and then the next normal signed client release before inviting real users. Published Android Live 2.8.0 does not include this follow-up; a signed update with increasing versionCode is required. If a regression is found, retain the two verified rollback points plus the live release; use the reviewed client recovery process, preserving all queue and accounting evidence. Do not clear device storage or reverse accounting entries to fix a client refresh. Physical native scheduler, real ERP contention and live load validation remain separate from synthetic tests.

### Autonomous ERP updates in Field Sales (release candidate, PR #78)

**Status:** Source change only; [pull request #78](https://github.com/nirzaf/newsis.lk/pull/78) is proposed for release. The installed client version and deployment must be verified separately. This does not enable or change the separate empty-bottle configuration or return rules.

**Why:** A representative could upload a market return, see zero pending transactions, and still see an older invoice/customer balance or inspection decision after management approved the return in ERPNext. Manual refresh retrieved the new data. The existing outgoing queue was already automatic; the problem was that routine route downloads during an active shift were declined unless the salesperson manually requested refresh or ERPNext advertised a material transfer revision.

| Area | Previous behaviour | Release-candidate behaviour |
| --- | --- | --- |
| Outgoing sales, returns and payments | Durable events upload on save, app launch/resume, reconnect, 15-second foreground checks and Android network-constrained background work; retries preserve the original ID. | Unchanged. Manual **Sync & retry** remains available and no additional financial operation is created by an inbound refresh. |
| Incoming market-return decisions and invoice/customer outstanding | Could remain stale during an active shift when the queue was already settled and there was no changed vehicle-transfer revision. | When the app is online and the shift's work is settled, the accepted route snapshot becomes due for refresh after 60 seconds. The existing foreground poll discovers the due snapshot (normally on its next 15-second check), without requiring a button press. ERPNext's actual decision, balances and authorised route data update together. |
| Stock transfers and cancellation | Explicit transfer hints could trigger an immediate eligible route refresh; cancellation checks could independently adjust confirmed balances. | Unchanged. The periodic snapshot complements rather than replaces these mechanisms. |
| Errors and conflicts | A routine successful poll could clear the message from an unsuccessful route refresh even though the snapshot remained stale. | A refresh failure is shown until a new route download succeeds; repeated failed timer-driven retries wait 2, 4, 8, then 15 minutes, return to one minute after a successful download, and server retry deadlines take priority. Vehicle discrepancies still require genuine warehouse reconciliation. |
| User interface | A submitted local market-return row could say **Synced · refresh for decision**. | It says **Synced · awaiting decision update** until ERPNext reports the decision. Sync activity explains automatic route refresh; check **Last download** and the balance **As of** time as well as the pending count. |

**Operational safeguards:** The application uses the existing authenticated, assigned-route download and accepted snapshot time, never an outgoing acknowledgement timestamp as proof of fresh balances. No new API, DocType, database migration, storage schema, approval rule, valuation policy, transaction ID, or signed APK version is included. A draft, unresolved local work, account/route/vehicle changes, a new commit arriving during the request, access problems, server rate limits or unverified stock movement can defer or reject replacement of the snapshot. An approved return is not treated as credit until ERPNext actually reports the result. An automatic refresh does not grant approval, perform a refund, bypass stock validation, duplicate an invoice or discard queued data. See [Sync recovery](../../newsis-field-sales/SYNC_RECOVERY_GUIDE.md) and [operations](../../newsis-field-sales/docs/OPERATIONS.md).

**Expected timing and known limitations:** Approximately 60–75 seconds during a normal connected, eligible foreground shift, plus request time; this is not a real-time delivery guarantee. A closed browser does not poll. Android background delivery remains subject to OS/network constraints; the new route-data pull is a foreground feature. A settled queue does not eliminate the need to verify the balance before collecting. The ordinary idle-between-shifts interval remains 15 minutes. One extra full route snapshot per minute per eligible active salesperson can increase download load; monitor response time, rate limits and route-data freshness during rollout.

**Verification recorded for implementation commit `1d902de2`:** Bun 1.5.0; 304/304 tests across 29 files, TypeScript passed, lint completed with existing 31 warnings/121 infos, separate training and production-configuration web builds passed. Three synthetic Chromium journeys passed: authorised market return approval/inspection and both invoice and collection outstanding update without manual sync or pushes; cancellation under stock mismatch; and encrypted outbox recovery under Retry-After with two tabs and no duplicate receipt. Native React/store tests covered automatic state-only refresh, concurrent requests, offline/draft guards, draft saved during an outstanding pull, mismatch notice and bounded retry. Tests used synthetic ERP responses, not a live customer's invoice; no production post, signed Android build or physical handset verification was performed. [Hosted validation for the implementation commit](https://github.com/nirzaf/newsis.lk/actions/runs/52939835483) was in progress when these notes were prepared; the final PR head's required checks are authoritative.

**Rollout and acceptance:** Merge only after required validation. Follow the normal [delivery and recovery process](user-guide/18-maintenance-and-backup/README.md). Confirm the exact web release and refresh the client; the published Android Live 2.8.0 (versionCode 27) does not contain this change. Publish the next normal signed version with an increased versionCode and approved release, then update the existing installation without clearing its data. On training with synthetic transactions, confirm a market-return decision and corresponding balance appear automatically on an open invoice and collection screen, a duplicate post is not created, the manual button still works, and pending work survives reconnect. Only then release to real users.

**Rollback:** Retain the live release and two most recent verified rollback points. If the change causes increased load, stale data or unexpected refresh errors, preserve the original local queue and audit receipts, stop the rollout and use normal reviewed release recovery or revert this client-only change. Do not roll back ERP data or cancel/recreate invoices. Android rollback must use a compatible signed corrective release with a valid increasing versionCode; do not uninstall or clear a handset with pending work. Reconcile the queue and ERP references before any replacement.

### Fewer manual retries in Field Sales sync (release candidate)

**Status:** Source change only, built on pull request #78. Not merged or deployed. Android users receive it in the next signed APK with an increased versionCode.

| Area | Previous behaviour | Release-candidate behaviour |
| --- | --- | --- |
| Empty bottle transfer after a bottle collection | If the sale that collected the empties was still waiting (one server error, a retry delay or a supervisor review), the transfer was sent first, ERPNext rejected it for missing empties, and every later record in the shift waited for a manual **Sync & retry**. | The transfer waits until earlier collections and transfers in the shift post, then sends automatically. Other visits keep syncing meanwhile. A shift close still waits for all held work. |
| Android route data between shifts | With no open shift, an Android app left open refreshed only bank choices, so stock, prices and balances stayed at the last start-up or sign-in. | The app downloads settled route data every 15 minutes between shifts, as the browser already does. |

**Operational safeguards:** No change to event IDs, duplicate prevention, approvals, posting controls, stock or credit ledgers, server code, DocTypes or migrations. See the [stale data audit](../../newsis-field-sales/SYNC_PATH_AUDIT.md) for every path reviewed and the items left as suspected.

### Empty bottle returns in Field Sales

`03e805f`, `53ae0c4`, merged as `1afd290` in pull request #74. Merged in source; the [production schema handoff](../../deploy/ci/bottle-schema-handoff.md) is required before installation is confirmed. Once installed, it remains off until a System Manager completes the [switch-on steps](user-guide/15-field-sales/README.md#switch-on-bottle-returns).

| Change | Operational effect |
| --- | --- |
| Representatives [record empty bottles at checkout](user-guide/15-field-sales/README.md#record-bottles-at-checkout) by size, with a base value they can change for one invoice. The invoice shows gross total, bottle credit and net amount payable. | Collect only the net amount. Offline entries sync with the invoice and never post twice. The base value changes only when a manager edits it. |
| Bottles join the vehicle's own empty bottle stock, separate from saleable stock. Representatives [send them to the Bottle Store](user-guide/15-field-sales/README.md#send-bottles-to-the-bottle-store) from **More → Empty bottles**. | Shift stock counts and sales availability are unchanged. Transfers wait for the storekeeper and show their status on the device. |
| Storekeepers [count and inspect bottles](user-guide/15-field-sales/README.md#receive-and-inspect-bottles) on the new **Bottle returns** management page. | Only counted bottles are received. Shortage and excess are recorded. Only approved bottles can be issued to production. |
| Managers [reverse a bottle return](user-guide/15-field-sales/README.md#reverse-a-bottle-return) once, and cancelling the invoice does the same. Six [bottle reports](user-guide/15-field-sales/README.md#bottle-reports) cover vehicles, customers, transfers, the Bottle Store, value overrides and manufacturing issues. | Posted bottle records cannot be edited or cancelled outside the reversal. |

Before go-live, NEWSIS must confirm bottle item codes, valuation and accounts, the tax treatment of the credit, who inspects, shortage handling and base values. See the [decisions list](user-guide/15-field-sales/README.md#decisions-before-go-live) and the [design notes](../../newsis-field-sales/docs/BOTTLE_RETURNS.md). The new bottle records need a database migration that the automatic delivery does not apply.

## 28 December 2026

### Field Sales 2.6

[Choose a transaction](user-guide/15-field-sales/README.md) covers direct invoicing, Pre Order confirmation printing and the credit switch. Special Orders are retired for new work. Previous records remain available for review. Thermal invoices retain the centered 2.5 format without the QR or extra local reference.

## 27 December 2026

### Storefront management in QTS Commerce

Open **Storefront** to edit banners, offers, flash sales, announcements, seasonal themes, media and the homepage. Review the current draft at three sizes, schedule it in Colombo time or publish immediately. The [illustrated guide](../storefront-centre.md) covers access, previews, publishing and restoring an earlier version.

The shop keeps the original Rose and Earth campaigns until an administrator publishes a change. Medusa applies eligible discounts at checkout. ERPNext remains responsible for retail prices and inventory. The [operator runbook](../../deploy/ci/README.md) describes the two additive migrations, verification and initial access.

### ERPNext Desk startup incident

The launcher opened, but selecting ERPNext left Home showing loading placeholders. Login and API health checks still passed. Chrome traced the failure to the balance SMS script reading the first route segment during `app_ready`, before Frappe had resolved the initial route. The exception interrupted Desk startup and caused a second error when the sidebar opened.

The script now waits for a route and checks again on `page-change`. Its asset version changed so browsers fetch the fix. The [startup regression test](../../newsis_sidebar/tests/customer-sms.test.mjs) runs in the policy checks. It covers a missing route, unrelated pages, permissions, duplicate buttons and leaving the report.

For future Desk script changes, check a fresh signed-in launch and a direct Home reload in Chrome. Open Stock, then Accounts Receivable. Verify that the sidebar works, the console has no startup errors and only authorised users get one **Send balance SMS** button. No customer message is needed for this check.

## 24 December 2026

| Record | Change | Operational effect |
| --- | --- | --- |
| Made-to-order sales | A size with **Allow Negative Stock** ticked in ERPNext stays on sale at zero stock. Other sizes keep the stock limit. | Tick the size, not the template, and set its valuation rate first. Watch negative balances and plan production from them. See the [sync guide](../../qts-sync/README.md). |
| `72f0d5f`, `93cae5a`, `b5ad707` | Shop, category and collection pages send their products in the first response. Longer lists have numbered pages. Page titles, link previews, structured data, sitemap, `llms.txt` and Markdown product pages use one catalogue record. | Product cards now show stock. A sold-out catalogue says "Out of stock" in every list. A catalogue outage shows an error page. See [Search and AI discovery](../seo/README.md). |
| `0068637` | Tests for the content that search engines and assistants receive, and a weekly read-only audit of the live shop | Delivery stops when a list loses its products or an address loses its canonical. See [production verification](../seo/production-verification.md). |

## 21 December 2026

| Record | Change | Operational effect |
| --- | --- | --- |
| `6fcf455`, `eb74baa`, `306e543`, `6ba393a` | Delivery checks, readiness fixes, same-run Field Sales builds and server acknowledgement | [Deployment administrators](user-guide/18-maintenance-and-backup/README.md) must match commit, run and attempt. Schema and infrastructure changes need separate handling. |
| `80e15ce`, `2901aec` | Checkout holds, inventory validation, payment and delivery checks, discrepancy detection | Review [stock conflicts](user-guide/06-inventory-management/README.md) and [unposted finance](user-guide/09-payment-management/README.md). Stale stock can now block checkout. Existing review-only orders stay manual. |
| `faf60ec` | Store design, pack units, short codes, workspace tiles, Field Sales 1.2 and app 0.3.0 | [Product codes](user-guide/04-product-management/README.md) affect labels and integrations. Coordinate both systems and mappings before any rename. [Field Sales](user-guide/15-field-sales/README.md) separates production from training. |
| `7985d88` through `eed5cdf` | Field Sales 1.1 added offline history, paid and free lines and discount checks. Fixes preserve earlier credits and prevent double use of vehicle stock. | Newer clients request pricing version 2. [Check the queue](user-guide/15-field-sales/README.md) before upgrading. Test app migrations on a disposable site. |
| `30576a5`, `a70ef17`, `ce7c4e4`, `3660f85` | Original Field Sales pilot, device registration, receipt printing and local storage | The original pilot notes are historical. Use the [current workspace list](user-guide/01-getting-started/README.md). Printer and Android hardware acceptance remain separate. |
| `45aa790`, `103c2c7`, `23694c8` | Searchable [Admin guides](user-guide/admin-reference.md), contextual help and order reconciliation | Check existing records before manual posting. |
| `be5b405`, `089ea13`, `19aa5d1` | Separate login hosts, role-aware portal and people functions | Use the [correct sign-in](user-guide/01-getting-started/README.md). HR functions require installed HRMS and assigned rights. |
| `fd7eb65`, `f35bea5`, `fe9e448`, `c583ad5` | Integrated shop, product search, campaigns, category photos, transactional mail and recovery | Use [account recovery](user-guide/03-storefront/README.md) and verify delivery independently of mail acceptance. |

## Earlier storefront history

- 15 July 2026 · `7dbad85` added Charcoal Shampoo to the earlier catalogue. [Current products](user-guide/04-product-management/README.md) come from ERPNext.
- 10 July 2026 · `7587068` and `8629da0` added structured data and canonical links. [Current discovery routes](user-guide/22-technical-documentation/README.md) belong to the integrated shop.
- 2–7 July 2026 · `3a81fb6`, `f3c754c`, `5644f0a` and `ef46c8f` record the original site, basket and product pages. Earlier receipt screens are historical. Follow [current checkout](user-guide/03-storefront/README.md).

## Documentation update on this branch

**Guides → Release Notes** adds the handbook, index and history. No database migration, changes to roles or posting rules. The Admin links target main and become available there when published. The separate performance branch is outside this history.

---

[← Previous · NEWSIS.lk Release Notes](README.md) | [Back to User Guide](user-guide/README.md) | [Next · NEWSIS.lk User Guide →](user-guide/README.md)

[Back to Release Notes](README.md) · [Feature index](user-guide/feature-index.md) · [Glossary](user-guide/glossary.md)
