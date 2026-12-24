# NEWSIS Field Sales implementation status

## Client decision candidate · 24 December 2026

**Partially Verified** for release. All 130 client decisions have individual entries in the [matrix](docs/requirements/IMPLEMENTATION_MATRIX.md). Review the [business rules and pilot](docs/requirements/BUSINESS_RULES.md) before enabling a new installation. The feature branch has no production release or APK authorisation.

- Web and Android share the React and Capacitor client. The integrated local checks passed 137 unit and component tests, 17 training browser scenarios and eight production-mode scenarios with mocked ERP responses. The seven training skips are covered by the separate production-mode suite. Browser builds are distinct. TypeScript passed. Biome completed with 22 warnings.
- The guarded disposable site ran 104 tests in 12 modules after migration on Frappe 16.67.1, ERPNext 16.64.0, Python 3.14.7 and MariaDB 11.8.10. The run left tests disabled, mail muted and the guarded record counts at baseline. The Frappe rule scan reported zero findings. Actual HRMS submission and email delivery still require external acceptance.
- Training Android 1.6 built for debug and unsigned release. Android 15 passed 17 instrumentation tests. An in-place upgrade from 1.5 preserved a synthetic pending invoice. A saved transaction without the newly required GPS remains protected for supervisor review. Keep older devices and reconcile their queues before rollout.
- Physical GPS, cameras, replacement devices, printers, share destinations and the four-person pilot remain open. Confirm channel names, product and offline allowances, recipient accounts, mail, HRMS and the site retention policy. Use separate operator review for schema and proxy changes.

## Earlier Developer Brief v2 · 24 December 2026

**Partially Verified** in local training and disposable ERP environments. The [implementation guide](docs/BRIEF-V2.md) covers optional settings, the 16 acceptance scenarios and outstanding field checks. Check the [delivery workflow](../deploy/ci/README.md) and matching production receipt for deployment status.

The shared client passed 78 tests, 14 training browser scenarios and 7 production-mode browser scenarios with mocked data. The disposable Frappe 16.67.1 and ERPNext 16.64.0 site passed 36 tests across six modules. Android 1.5 passed 14 Android 15 emulator tests and an in-place upgrade check with a synthetic pending invoice written by version 1.4. The release APK is unsigned and targets training. Physical printer and handset acceptance, business configuration and Android distribution remain open.

## Earlier deployment observations · 22 December 2026

**Partially verified · 22 December 2026**. [Live browser workspace](https://sales.newsis.lk) connects to the company ERP. [Training](https://saledemo.newsis.lk) and Android Demo 1.3 are isolated. Use synthetic data only in training.

The browser now supports manager setup, assigned seller login, device registration, required live attendance photos, a visit plot, filtered ODS exports and a seven-day server validation incident view. See the [setup sequence](docs/OPERATIONS.md#production-setup). At rollout inspection there were no eligible linked sellers or active assignments. Company posting is gated separately.

The expanded disposable sales-test.local suite passed 18 tests on Frappe 16.67.1, ERPNext 16.64.0 and field app 0.3.0. The client passed 36 unit tests, 11 training browser scenarios and four production-mode management scenarios with synthetic RPC responses. This does not certify the hardware or a real route.

## Browser refresh and offline data

The browser keeps a separate copy of the last ERP response per session. Products, customers and invoices have independent revision hashes. An unchanged section may be omitted on refresh. A route change or inconsistent revision cannot reuse missing records. Android 1.5 also requests these revisions and uses a full download for the first request of a session. Supported public ERP image attachments are converted to JPEG thumbnails up to 160 pixels and included in the encrypted snapshot with a combined data URL limit of 2 MB. Remote URLs, private attachments, oversize files and invalid images are omitted.

An isolated HTTP exercise using the live proxy rules and synthetic logins tested Sales Manager setup, field seller restrictions, registration, approval, revocation, selfie enforcement, incident recovery and replay. Three cash sales produced three submitted invoices and three receipts. No live books were used. The active salesperson role needs Item read and Account select, in addition to the existing customer and invoice visibility hooks.

## Historical 1.1 evidence

[22 of 30 acceptance checks](REQUIREMENTS_TRACEABILITY.md) passed at their documented layers. Six were partial and two require printer hardware. The 73.3% figure covers the original acceptance checks. Hardware validation and production sign-off remain separate.

## Version 1.1 changes

Version 1.1 is deployed only on the training site. The pilot includes five synthetic sales items, three with stock, one priced item without stock and one unpriced item. No company data was imported. The separate local sample route includes Rose Studio with a paid historical invoice and an example giveaway.

The new client requests pricing version 2. Older clients keep their existing download shape and zero default discount. Upgraded users should sync the existing queue, finish or clear drafts, then request a fresh download. Optional contact fields, sale history, separate paid and free units, independent percentage or fixed LKR discounts, discounted returns, cash and credit totals now flow through the client and the ERP extension. The training setting allows a discount up to 99.99% subject to a positive net unit price, or an explicit free issue. The two modes cannot stack.

## Release record

| Scope | Observed result |
|---|---|
| ERP | Frappe 16.67.1, ERPNext 16.64.0 and newsis_field_sales 0.2.0. Eleven isolated integration tests passed with rollback. Custom app wheel built. Ruff and framework review completed. |
| Accounting and inventory | Created and replayed training transactions, checked Sales Invoice quantities, credit notes, Payment Entry allocations, Stock Entry and approved Stock Reconciliation. No business vouchers posted to the live ERP. |
| Web | Bun 1.5.0 frozen install, strict TypeScript, production build, clean archive rebuild and Capacitor sync passed. Biome completed without errors and reported 14 warnings, including CSS specificity and generated code. |
| Client checks | 29 Vitest/RTL tests passed. Five Chrome scenarios passed locally and at the deployed URL, including offline registration, attendance gating, mixed billing, payment, damaged returns, close and draft recovery with sample data. |
| Android | Thirteen tests passed on an API 35 emulator. Airplane-mode demo, SQLCipher reopen, process recovery, reboot and version code 1 to 2 upgrade verified. Android lint reported zero errors and four warnings. See [hardware report](docs/ANDROID.md). |
| Public access | Default DNS resolved, HTTPS returned 200, and the final CLI session opened the sample route with no console errors. The pilot HTTPS checks confirmed authentication, dashboard restrictions, legacy and v2 catalogue sizes, contact fields, discounts, pending device denial and revocation. The sample invoice showed LKR 810 for two paid pieces at 10% off and one free issue. The browser logged no console errors in this scenario. No Cloudflare access rule was relaxed. |
| Hosting | Six pilot services running. Bench reported a worker and an enabled scheduler. Test mode off, email muted and SMS disabled. No active devices, sales invoices, field shifts, payment entries or mobile sync transactions at handover. Revoked test registrations and opening stock fixtures remain. |
| Online store | Existing unit and warehouse projection checks passed. ERP ping and shop health returned 200. Read-only Chrome checked categories, variant prices, search, store, account and cart, including 390px layouts. The old smoke script stopped at a navigation selector. The separate read-only run observed a query-stream console error and automatic cart retries with writes blocked. Checkout and order creation were excluded. |
| Automation | Compose configuration, nginx configuration, tunnel ingress and actionlint passed. GitHub Actions was authored locally. No remote run, push, merge or production deployment was performed. |

**Android artifact** — NEWSIS-Sales-Pilot-1.1.apk, 31,179,577 bytes, SHA-256 `f20400ab9be9c3fc2ca9473059db40e853314dd1372792ce736d369cff053285`. Signature scheme v2 verified. All 18 bundled files matched the built web client. The training build is debug signed. Organization signing remains required for a managed release.

## What remains before real field use

- Test one managed Android handset on the authenticated route with actual GPS, selfie, camera, barcode and biometric hardware. Validate WorkManager delivery to ERPNext after network and process interruption. Test a future schema upgrade with an unsent sale. Pair the intended 58 or 80 mm printer, check all scripts and QR codes on paper and rehearse a failed print.
- Supply the actual user, employee, salesperson, customer list, assignments, van counts and targets. Approve warehouse and account mappings, damaged stock process, bank, advance, refund and cheque policies. Reconcile physical stock and handover against finance before opening the next route. The pilot uses one LKR list, whole packs, no tax and manager-configured item discount limits. Multiple simultaneous tiers, advanced pricing, batch/serial items, general UOM conversion and full offline product-image sync remain incomplete.
- Complete cross-device conflict resolution, per-record incremental updates, durable cross-device failure history and supervised exceptions. Device retries preserve original IDs. The current portal covers scoped reports, CSV, print, location links, device controls, transfer and correction actions. Use restricted Desk for assignments and native correction workflows. A street basemap, full audit and full language packs remain open.
- Approve data retention, GPS/photo consent, encrypted backup restoration, device replacement and secure disposal procedures. Confirm infrastructure capacity, monitoring, access reviews and recovery before scaling. Test customer-facing PDF access and approved message templates with a real provider. Both external integrations stay disabled.
- Complete a controlled authenticated end-to-end run and parallel financial close with staff. Obtain specific rollout approval before touching the company deployment. Do not distribute the debug build to production users.

See [operations](docs/OPERATIONS.md), [release and rollback](docs/DEPLOYMENT.md) and the [ERP RPC reference](newsis_field_sales/README.md#rpc-reference).
