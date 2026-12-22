# Requirements and evidence

The primary matrix uses the 30 acceptance checks from section 20 of the supplied production specification. **Pass** requires an observed result at the named test layer. **Partial** and **Open** contribute zero to the percentage. No result counts as physical hardware certification or permission to post to the company's books.

| ID | Test | Result | Evidence and boundary |
|---|---|---|---|
| 01 | ERPNext login | Pass | Both synthetic users authenticated through the public HTTPS API. Manager dashboard returned 200 and seller dashboard returned 403. |
| 02 | Billing lock | Pass | Phone Playwright, RTL and airplane-mode emulator blocked Sell before check-in. |
| 03 | Customer isolation | Pass | Frappe access tests rejected unassigned records and checked native document reads. |
| 04 | Offline registration | Pass | Browser exercise and engine checks for detail, GPS, photograph and duplicate validation. Server test covered registration and replay separately. |
| 05 | Offline GPS and photo | Partial | Simulated evidence in browser, private JPEG records in Frappe. Physical sensors and denial recovery need a phone. |
| 06 | Airplane-mode invoice | Pass | Bundled APK recorded a provisional LKR 450 demo sale in airplane mode. Instrumentation separately verified a native atomic sale. |
| 07 | Offline paper invoice | Open | Raster commands tested. No paired printer was available. |
| 08 | Sinhala and Tamil on paper | Open | Raster test strings exist. Verify shaping, clipping and legibility on actual rolls. |
| 09 | No overselling | Pass | TypeScript engine, Android ledger and Frappe tests rejected excessive quantities. |
| 10 | Restart recovery | Pass | SQLCipher reopen recovered queued data including a large payload. Draft reload also passed in Chrome. |
| 11 | Reboot recovery | Pass | A two-phase emulator reboot restored and claimed the same pending UUID. |
| 12 | Reconnect | Partial | RTL fired the online event against a simulated Capacitor bridge and observed the queue drain. Native retry was tested separately. A real closed-WebView delivery to ERP is outstanding. |
| 13 | One invoice on replay | Pass | Frappe integration replayed the same sale and checked native invoice counts and references. |
| 14 | One stock movement | Pass | Same integration verified the vehicle balance under replay. |
| 15 | Partial balance | Pass | Engine, mixed sale and browser collection tests verified remaining debt. |
| 16 | Multi-invoice allocation | Pass | A single Payment Entry covered multiple training invoices. |
| 17 | Cheques held | Pass | Integration and client tests kept unverified instruments outside settled receipts. |
| 18 | Bounce policy | Partial | Tested a bounce before clearance. An approved post-clearance reversal policy is missing. |
| 19 | Good return | Pass | ERP credit note and vehicle stock assertions passed. |
| 20 | Damaged return | Pass | Browser and ERP tests verified damage segregation. |
| 21 | Failed print | Pass | Simulated print failure and duplicate-copy test retained one invoice. Physical retries remain under 07. |
| 22 | Recover conflicts | Partial | Failed dependency stops FIFO. A corrected server condition permits retry of the same event. Arbitrary permanent conflicts still require operator investigation. |
| 23 | Vehicle close | Pass | Counted closing stock and a variance were exercised in Frappe and the client. |
| 24 | Adjustment authorization | Pass | Integration denied unauthorized requests and verified a single authorized Stock Reconciliation on replay. |
| 25 | App upgrade | Partial | The 1.0 to 1.1 in-place APK upgrade retained the pending transaction and body with the same signing identity and schema. Cross-schema migration and physical-device upgrade remain open. |
| 26 | Settlement | Pass | A declared cash mismatch and a stock variance triggered review. |
| 27 | Device revocation | Pass | HTTPS bootstrap returned 403 pending, 200 after manager approval, then 403 after revocation. The UI lock was tested with a simulated reconnect. |
| 28 | Expired links | Pass | Frappe tests denied expired and revoked token redemption and rejected a 91-day lifetime. External delivery remains disabled. |
| 29 | E-commerce stock | Pass | Existing projection rejected both vehicle warehouses and damaged stock. The existing Pcs and price tests passed. |
| 30 | Store continuity | Partial | Live anonymous category, 20-product store, search, three variant prices, account, cart view and mobile widths passed. The repository smoke script uses an outdated navigation selector. No checkout write was made. |

**22 of 30 checks passed at the stated layers (73.3%).** Six partial checks and two open checks remain. A pass on one layer cannot establish a production-ready system.

## Workbook cross-reference

The attached developer workbook has 40 functional rows, 13 acceptance scenarios and 10 decisions. These numbers are separate from the 30 checks above. This mapping includes incomplete capabilities.

| Workbook references | Implementation and evidence |
|---|---|
| FR-001–008, AT-001–003, AT-011 | Login, assigned vehicle and route, opening and closing evidence, cash and stock. See 01–03, 05, 23 and 26. |
| FR-009–015, AT-004–005 | Route snapshot, local cart, outbox and receipt printing. See 06–14, 21, 22 and 25. |
| FR-016, AT-012 | Authenticated, disabled-by-default handoff and link checks in 28. Customer delivery is pending. |
| FR-017–021, AT-006–007 | Cash, bank, cheque evidence, credit and allocations. See 15–18. Hardware capture is outstanding. |
| FR-022, AT-013 | Opt-in hourly SMS queue, duplicate prevention and mocked gateway. Provider receipts and approved templates remain open. |
| FR-023–029, AT-009 | Customer registration, search, route stops, visit status, map links and distance exceptions. Simulated captures in 04–05. |
| FR-030–034, AT-010 | Good and damaged returns, Stock Entry and stock deduction. See 14, 19–20 and 23–24. |
| FR-035–038, AT-008 | Management reports and role boundaries in 01–03, 24 and 27. The manager sees recent server validation failures. Errors that never reach ERP remain device-only. |
| FR-039–040 | Attachments follow the original outbox entry. Mobile Sync Transaction and native ERP documents provide audit history. See 10–14, 21–22 and 26. |

OD-001 is verified on the recorded versions. OD-005 uses visited without purchase for yellow. OD-009 blocks overselling. OD-010 supports multiple allocations per the newer specification. Printer choice, financial rules, customer messaging, link access, privacy and retention decisions in OD-002–004 and OD-006–008 remain rollout gates.

## Offline pricing and download regression checks

- The server tests cover both bootstrap versions, unallocated and unpriced products, original contact fields, authorized sales history, restricted return eligibility and unassigned customer isolation.
- An ERP sale of two LKR 450 pieces discounted 3.33% and one free piece produced LKR 870.02. The free return credited zero. Returning one paid piece left LKR 435.01 due. The suite also covers per-piece fixed discounts, a zero-value invoice, approved limits and replay.
- Browser checks include offline contact registration, quantity limits across free and paid rows, switching modes, a draft reload, returns and searching a paid historical invoice. The emulator independently checks the versioned URL and shared ledger.
- See `tests/pricing.test.ts`, `tests/sync.test.ts`, `tests/mobile.spec.ts`, Android `PricingTest.kt` and Frappe `test_route.py`.

## Evidence in the repository

- `tests/engine.test.ts`, `tests/sync.test.ts`, `tests/reconnect.test.tsx`, `tests/management.test.tsx` and `apps/mobile/src/Mobile.test.tsx` cover client behavior.
- `tests/mobile.spec.ts` exercises 320, 393 and 1024 pixel layouts and checks isolation from real APIs.
- `newsis_field_sales/newsis_field_sales/tests/test_route.py` includes isolated tests including live policy simulation and manager setup. The production UI scenario uses mocked ERP requests in tests/setup.spec.ts. Additional coverage includes incomplete setup, section revisions and public thumbnail boundaries.
- `apps/mobile/android/app/src/androidTest` and `apps/mobile/android/verify-reboot.sh` cover Android recovery and raster output.
