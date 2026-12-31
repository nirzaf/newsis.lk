# NEWSIS Field Sales

[Production](https://sales.newsis.lk) connects to the existing NEWSIS ERPNext site. Sales Manager, Field Sales Manager and Administrator can configure sales. Assigned salespeople can sign in and request device approval. Live downloads and posting are separately gated.

Open [the training site](https://saledemo.newsis.lk). **Try a sample route** works without an account. It keeps practice records on this device. Use only synthetic data. The separate ERP-backed training route needs a pilot login and manager approval. A receipt from this build has no commercial value.

- [Approved decisions](docs/requirements/CLIENT_DECISIONS.md) · [Business rules and pilot](docs/requirements/BUSINESS_RULES.md)
- [Implementation matrix](docs/requirements/IMPLEMENTATION_MATRIX.md) · [Acceptance scenarios](docs/requirements/ACCEPTANCE_TESTS.md)
- [Earlier Sales Rep brief v2](docs/BRIEF-V2.md)
- [Current status and remaining work](IMPLEMENTATION_STATUS.md)
- [Acceptance tests and workbook mapping](REQUIREMENTS_TRACEABILITY.md)
- [Architecture and recovery model](ARCHITECTURE.md)
- [Synchronisation audit](SYNC_ARCHITECTURE_AUDIT.md) · [Stale data audit](SYNC_PATH_AUDIT.md) · [Failure matrix](SYNC_EDGE_CASE_MATRIX.md) · [Recovery guide](SYNC_RECOVERY_GUIDE.md)
- [Synchronisation test evidence](SYNC_TEST_REPORT.md) · [Implementation and rollback](SYNC_IMPLEMENTATION_REPORT.md)
- [Salesperson and manager guide](docs/OPERATIONS.md)
- [Android build, hardware and test report](docs/ANDROID.md)
- [ERP installation, permissions and API](newsis_field_sales/README.md)
- [Release and rollback](docs/DEPLOYMENT.md)

## Pilot 1.1

[Download and sell offline](docs/OPERATIONS.md#download-and-sell-offline) explains the expanded catalogue, customer and invoice history, per-item discounts and free issues. Use the updated APK for these controls and complete a fresh sync before going offline. Version 1 clients retain the legacy download.

## Local web checks

Use Bun 1.5.0 and Node 24 or a compatible later release. Run from this directory.

```sh
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run test
bun run build
bunx playwright test
```

The browser suite starts the local Vite server on port 4317. It expects Chrome locally and Playwright Chromium on CI. Run `bun run dev` for manual checks. The local server does not proxy login to an ERP site. Only `dist/client` is bundled or published. Use the dedicated isolated site for real authentication tests. Check [the Android guide](docs/ANDROID.md) before installing any APK.
