# NEWSIS Field Sales implementation status

**Partially Verified · 21 December 2026**. [The public training site](https://sales.newsis.lk) and debug-signed Android pilot were built for isolated evaluation. The site is separate from company ERPNext and has no live commerce or financial integration. Only synthetic data belongs here.

[22 of 30 acceptance checks](REQUIREMENTS_TRACEABILITY.md) passed at their documented layers. Six were partial and two require printer hardware. The 73.3% figure measures the supplied checks, not production readiness.

## Release record

| Scope | Observed result |
|---|---|
| ERP | Frappe 16.67.1, ERPNext 16.64.0 and newsis_field_sales 0.1.0. Six isolated integration tests passed with rollback. Custom app wheel built. Ruff and framework review completed. |
| Accounting and inventory | Created and replayed training transactions, checked Sales Invoice quantities, credit notes, Payment Entry allocations, Stock Entry and approved Stock Reconciliation. No business vouchers posted to the live ERP. |
| Web | Bun 1.5.0 frozen install, strict TypeScript, production build, clean archive rebuild and Capacitor sync passed. Biome completed without errors and reported 14 warnings, including CSS specificity and generated code. |
| Client checks | 17 Vitest/RTL tests passed. Three Chrome scenarios passed locally and at the deployed URL, including offline registration, attendance gating, mixed billing, payment, damaged returns, close and draft recovery with sample data. |
| Android | Eight tests passed on an API 35 emulator. Airplane-mode demo, SQLCipher reopen, process recovery, reboot and same-version in-place reinstall verified. Android lint reported zero errors and four warnings. See [hardware report](docs/ANDROID.md). |
| Public access | Default DNS resolved, HTTPS returned 200, and the final CLI session opened the sample route with no console errors. A Python HTTP client was rejected by Cloudflare. A separate HTTPS API test used normal synthetic account logins and verified the dashboard and device controls. No Cloudflare access rule was relaxed. |
| Hosting | Six pilot services running. Bench reported a worker and an enabled scheduler. Test mode off, email muted and SMS disabled. No active devices, sales invoices, field shifts, payment entries or mobile sync transactions at handover. A revoked test device and opening stock fixtures remain. |
| Online store | Existing unit and warehouse projection checks passed. ERP ping and shop health returned 200. Read-only Chrome checked categories, variant prices, search, store, account and cart, including 390px layouts. The old smoke script stopped at a navigation selector. The separate read-only run observed a query-stream console error and automatic cart retries with writes blocked. Checkout and order creation were excluded. |
| Automation | Compose configuration, nginx configuration, tunnel ingress and actionlint passed. GitHub Actions was authored locally. No remote run, push, merge or production deployment was performed. |

**Android artifact** — NEWSIS-Sales-Pilot.apk, 31,266,623 bytes, SHA-256 `572fb946b1b59a7026e1791d1f63a8d8201770c0eebfcbc6b08935d4c33440a1`. Signature scheme v2 verified. The application and unsigned release had the same 18 bundled files as the published build. The release candidate still needs approved organization signing.

## What remains before real field use

- Test one managed Android handset on the authenticated route with actual GPS, selfie, camera, barcode and biometric hardware. Validate WorkManager delivery to ERPNext after network and process interruption. Test a true version and schema upgrade with an unsent sale. Pair the intended 58 or 80 mm printer, check all scripts and QR codes on paper and rehearse a failed print.
- Supply the actual user, employee, salesperson, customer list, assignments, van counts and targets. Approve warehouse and account mappings, damaged stock process, bank, advance, refund and cheque policies. Reconcile physical stock and handover against finance before opening the next route. The pilot uses one LKR list, whole packs, no tax and no discount. Multiple simultaneous tiers, advanced pricing, batch/serial items, general UOM conversion and full offline product-image sync remain incomplete.
- Complete cross-device conflict resolution, incremental master updates, centralized failure review and supervised exceptions. Device retries preserve original IDs. The current portal covers scoped reports, CSV, print, location links, device controls, transfer and correction actions. Use restricted Desk for assignments and native correction workflows. A combined map, full audit and failed-sync dashboard, native spreadsheet export and full language packs remain open.
- Approve data retention, GPS/photo consent, encrypted backup restoration, device replacement and secure disposal procedures. Confirm infrastructure capacity, monitoring, access reviews and recovery before scaling. Test customer-facing PDF access and approved message templates with a real provider. Both external integrations stay disabled.
- Complete a controlled authenticated end-to-end run and parallel financial close with staff. Obtain specific rollout approval before touching the company deployment. Do not distribute the debug build to production users.

See [operations](docs/OPERATIONS.md), [release and rollback](docs/DEPLOYMENT.md) and the [ERP RPC reference](newsis_field_sales/README.md#rpc-reference).
