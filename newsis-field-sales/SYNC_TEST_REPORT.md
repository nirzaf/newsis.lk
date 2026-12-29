# Synchronisation verification record

**Partially Verified** · 30 December 2026 · Local development candidate on `hardening/field-sales-sync`. Baseline `1cc31d64883ecc1909a7d923efa054b6530e07c1`. See the [implementation record](SYNC_IMPLEMENTATION_REPORT.md) for revisions and the [matrix](SYNC_EDGE_CASE_MATRIX.md) for the scope of each assertion.

All records were synthetic. No production data, messages, production telemetry, deployment or financial replay was used. Production-mode client builds were tested with isolated services. No one test spans a physical Android phone, a live network and ERPNext.

## Required fault simulations

|Scenario|Fault and evidence|Outcome in the tested environment|
|---|---|---|
|1. Lost invoice acknowledgement|`test_financial_sync.py`, `verify_sync_race.py`, `sync.test.ts`, `FieldSalesTest.kt`. Fail before local acknowledgement and replay against the original ID|One submitted ERP invoice, one cash payment, one sync record and one stock entry for −2 pieces. Balanced GL by voucher, payment ledger present, original reference returned, pending backup consumed. Lost receipt cannot grant a second posting|
|2. Independent invoices|Browser, native and Frappe suites hold invoice A, permit B at an independent stop and hold C through invoice, allocation or return links|C is released after the prerequisite succeeds. Approval retries the original event. A new business conflict requires another review. A rejected or mismatched decision never releases work|
|3. Crash|Roll back a successful ERP handler before request commit. On a separate sale exit a child process immediately after commit with no receipt. Abort a local acknowledgement write. Restart clients|Before commit, unchanged document counts and intact backup. After commit, same reference and stable counts on replay. A stranded attempt can be recovered. Rebooted the Android emulator and reopened a pending fixture|
|4. Concurrent delivery|Three independent database connections read the same absent receipt before the race. Two browser tabs share real IndexedDB. Native foreground and worker drains contend|One effect. Two stale readers required a fresh database transaction. A late lease completion could not replace the current receipt. Competing local writes produced one winner. Native drain concurrency used the worker code with a synthetic service|
|5. Changed vehicle stock|Compete two distinct sale IDs for all remaining units. Exercise combined paid/free quantities and approved damaged replacements|One invoice, one payment, one stock movement, one competing review and final stock zero. Independent stops can proceed. Non-reconciled changes remain visible for review|
|6. Prior-shift cancellation|Cancel the linked payment and invoice in the disposable ERP site after a subsequent check-in. Repeat movement reads. Cancel an earlier unload. Simulate a separate stock failure in Collections|Verified reversal evidence and absence of active original GL effects, repeatable stock reconciliation and separate shift attribution. Cancelled debt disappeared even during a stock discrepancy|
|7. Large backlog|Drain two separate 1,000+ event workloads under injected faults and reopen the queue repeatedly|All eligible events completed with the expected original identities and no duplicate simulated effects. Timings below|
|8. Replacement|`test_server_replay.py`, recovery tests and native restore tests. Approved handoff, reconnect predecessor, late checkpoint, posted receipt, different owner and malformed backup|Only eligible evidence was recoverable. A revoked predecessor, replacement activation alone or changed body could not authorise re-posting. No physical two-handset exchange was performed|

Additional training-site tests confirmed that a cancelled invoice and its amendment retained separate references, the queued payment did not follow the amendment, a lower offline ceiling forced fresh review, and withdrawal and restoration of the rep role protected the backup. Two sales on opposite sides of Colombo midnight settled once to their original shift after reverse-order replay.

Two further real ERP races targeted a single receivable. Two different payment IDs from one rep and then two distinct authorised reps on different devices and shifts each produced one payment and one pending review. Both invoices ended at zero due. Replaying the two contenders changed no document counts. Tests also exercise incomplete receipts, a payment fault inside invoice creation, changed fingerprints, late decisions, circular links, forward visit anchors, stale approval records, invalid CSRF, isolation, mixed allocations, advances, bank and cheque evidence, returns, discounts, free issues and prior cancellations.

## Field Sales checks

Run from `newsis-field-sales/` unless indicated. Versions observed include React 19.3.1, TanStack Start 1.170.1, Vitest 5.1.2, Playwright 1.66.1, Capacitor 9.2.0, JDK 21, Android SDK 37 and Gradle 9.8.2.

|Command or operation|Observed result|
|---|---|
|`bun run typecheck` and `bun run lint`|Both passed. Lint reported 31 warnings and 118 informational diagnostics. Baseline had 32 warnings|
|`bun run test`|289 passed in 27 files, 3.84 s. Baseline 235 passed|
|`bunx playwright test`|29 passed, 13 skipped by environment, 18.6 s. Baseline 26 passed and 12 skipped|
|`VITE_FIELD_ENV=production bunx playwright test tests/setup.spec.ts`|15 passed, 20.1 s, with simulated authentication and RPCs. Includes the Live-only cases. Do not add the overlapping tests as distinct coverage|
|Same setup suite with `-g "encrypted browser" --repeat-each=10 --workers=2`|10/10 passed after correcting a race observed in the full run. An unavailable lock could leave a tab showing stale pending status until another poll. The waiting tab now waits briefly and rereads the committed snapshot|
|`bun run build`, then `cd apps/mobile && bun run sync` separately in training and production configurations|Both web builds and Capacitor syncs passed. The two client indexes differed|
|Android directory, `./gradlew --max-workers=4 :app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest :app:lintDebug :app:assembleRelease`|Training build passed, 42 s. Lint had 0 errors and 13 warnings. JVM unit task had no sources. Instrumentation was run separately|
|Production configuration, `./gradlew --max-workers=4 :app:assembleRelease` then `python3 ../deploy/ci/android_release.py verify apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk` from Field Sales|Build passed in 27 s and unsigned artifact checks passed. No release key, signing, distribution or version change|
|`adb shell am instrument -w lk.newsis.sales.test/androidx.test.runner.AndroidJUnitRunner` on the isolated API 35 arm64 Android 15 emulator|49 passed in 43.245 s, up from 26 baseline. Includes `ConflictMessageTest`, `FieldSalesTest` and launch, recovery and pricing checks. Debug and test APKs were installed with `adb install -r`|
|Instrumentation with `-e newsisRecovery read -e class lk.newsis.sales.RecoveryTest` after upgrade and emulator reboot|Pending fixture survived. Separate SQLCipher v1 and v2 fixtures preserved row, attempts, backup status, owner, ledger version and body on v3. Injecting a final schema statement failure rolled back intermediate columns and version, then a clean retry passed. A damaged first encrypted page and truncated key envelope both failed closed and preserved evidence|

Playwright CLI session `synccheck` used local Chrome at 360 × 760 against `VITE_FIELD_ENV=production bun run dev --port 4331`. Collections started at LKR 350 and three allocatable invoices. Automatic cancellation left LKR 150 and two invoices, still correct after 16 simulated minutes. Another cancellation during a failing stock check left LKR 50 and one invoice. Correcting the movement revision left LKR 50. No sales were uploaded. No console errors or warnings were observed. In a second offline browser scenario, five rapid taps each on sale and payment confirmation produced exactly one of each. Check-in remained open after crossing midnight in Colombo, changing the timezone to New York and reloading, with one stock deduction and three total pending rows including check-in. Separate storage tests rejected altered version and mismatched owner ciphertext without overwriting it. A 1 MiB Chrome storage quota forced a 4 MiB evidence write to abort. The original pending row and version survived, and another write succeeded after restoring quota and reloading. A mocked telemetry sink observed completion only on confirmed progress without remaining work. No production telemetry was sent.

## Load and interruption measurements

- `bunx vitest run tests/live.test.ts tests/sync.test.ts --reporter=verbose` passed 82 tests. The web workload used one shift start and 250 each of sales, allocated payments, damaged returns and visits, with seeded buyer order. Eight 503s and ten dropped acknowledgements yielded 1,019 deliveries, 1,001 unique effects and 11 simulated restarts. Final units matched the local projection of 50 from 300. No dependent delivery preceded its invoice. One run measured 805 ms to queue and 1,906 ms to drain in a serialised in-memory fixture. It excludes physical disk, network and server latency.
- The Android backlog used real SQLCipher, 500 anchors and 500 dependent visits, a synthetic worker transport, periodic 503s and lost responses, and repeated ledger reopen. One measured emulator run took about 23.2 s. It checked identities, order and terminal queue state. The two timings are different workloads and do not measure a relative speedup.
- Browser storage still serialises the encrypted snapshot per write. Work grows with queue size. Test larger queues and low-free-space phones before specifying a service level.

## ERPNext and commerce checks

Frappe 16.68.0, ERPNext 16.64.0, Field Sales 0.4.0, Python 3.14.11, MariaDB 11.8 and Redis 8.6 ran on internal test networks. `bench --site sales-test.local migrate` completed successfully. The image lacked the optional flow-server process check and queued a search rebuild. Neither dependency was part of these posting tests. `bench --site sales-test.local run-tests --app newsis_field_sales` passed 173 + 20 tests in 30.062 + 0.013 s, up from 139 + 20. Includes 17 server replay tests, 12 financial sync tests and extended sales rules, payments and returns cases. The initial replay suite exposed failures on stale snapshots, mismatched identity, approval and backup handling before correction.

The separate commit-boundary test requires a fresh, no-egress, test-enabled training bench seeded with the pilot company, no prior devices, sync transactions, sales invoices or payments and muted email. It commits synthetic records and leaves the disposable site populated. Never reuse a business site. From the Field Sales directory the invocation was

```sh
docker exec -i -e NEWSIS_DISPOSABLE_RACE=isolated-synthetic-only nis-race-bench env/bin/python - < scripts/verify_sync_race.py
```

All five checks passed, including the distinct-rep payment race. The driver uses independent Frappe sessions and a transaction rollback or process exit at controlled boundaries. It does not edit ledgers.

|Adjacent scope|Commands and evidence|
|---|---|
|Medusa 2.25.1, Node 26.13.1|Isolated backend `node_modules/.bin/tsc` and `node_modules/.bin/medusa build` passed for server and Admin. Ran `order-owner.cjs`, `order-sms.cjs` and `stock-hold.cjs` against the built server. Three new stock hold assertions passed|
|Storefront|`node --test 'tests/unit/*.test.mjs'` passed 46/46, up from 41. `tsc --noEmit`, targeted ESLint on `src/lib/utils/cart.ts`, `vite build` and `node scripts/verify-css.mjs` passed. Local two-tab Playwright CLI checked late completion, replacement cart, duplicate completion, guest isolation and reload|
|ERP commerce fixture|Isolated `env/bin/python /fixtures/test_replay.py -v` passed 8/8 and `test_p0.py` passed. Repeated `bench --site preview.local execute newsis_sidebar.retail_setup.install` was stable. A disposable commit-interruption probe checked one submitted order, delivery, invoice and payment, stock 12 → 10, four GL rows with 400 debits and 400 credits, zero due. This additional probe was temporary|
|Worker and sidebar|From repository root, `python3 -B -m unittest discover -s qts-sync -p 'test_retail*.py'` passed 19/19. Sidebar pack unit, stock approval and order SMS tests passed 14/14. `node --test qts-sync/test-catalogue-pages.mjs qts-sync/test_retail_finance.cjs newsis_sidebar/tests/customer-sms.test.mjs newsis_sidebar/tests/raw-material.test.mjs` passed 7/7. UOM and made-to-order checks passed with synthetic configuration|

Ruff checks passed on the targeted Python files. The Frappe Semgrep rule set reported no findings in the changed Field Sales application and its Python test modules. The separate opt-in race driver flagged six intentional commits and eight actor switches required by the isolated fixture. The commerce scan flagged two existing document constructors, two setup commits and the standalone worker's failure-record commit moved to a helper. The latter records a review after rollback. These were reviewed, not suppressed to obtain a clean scan.

## Qualification boundary

See [open matrix entries](SYNC_EDGE_CASE_MATRIX.md). Physical power interruption, OEM battery limits, radio changes, permanent key loss, real slow links and a connected Medusa/PostgreSQL/Redis/ERP failover remain unqualified. A real Android scheduler interleaving with the live ERP endpoint was not tested. The controlled race results demonstrate the tested database effects only. This is neither GitHub Actions evidence nor production acceptance.
