# NEWSIS observability

The independent Linux probe runs on the VPS. Loglane v1.6.0, the application integrations and publishing tools are staged. No NEWSIS Cloudflare deployment, data delivery, authentication or remote alerting has been verified. Never use the Studytomy installation or its keys.

Start with [installation](installation.md), [architecture](architecture.md) and [configuration](configuration.md). Review [security](security.md) before enabling a producer. Use [dashboards](dashboards.md), [alerts](alerts.md) and [Codex](mcp.md) for diagnosis. Consult [troubleshooting](troubleshooting.md), [cost management](cost-management.md) and [rollback](rollback.md) during operations.

## Evidence from 27 December 2026

* Recovery branch `codex/pre-loglane-711821d`. The production release receipt was 711821d. The only active monitoring change is newsis-probe.timer. Its four HTTPS checks returned 200.
* Medusa 2.25.1, Node 24.13, pnpm 10.34.10, Bun 1.5.0 and Python 3.12.13. Inspected ERPNext 16.64.0, Frappe 16.67.1 and HRMS 16.61.0. No live ERP requests with customer data or financial operations were used for tests.
* Medusa backend and Admin compiled. Storefront type check, build, 35 Linux tests and Chrome checks passed. Field build, type check and 157 tests passed. Field lint reported warnings. The Windows build needed ZXing bundled for SSR and the acceptance test needed newline normalization. Linux release policy tests passed (12). Retail Python tests passed (16), plus Node finance and unit conversion checks.
* Five relay tests passed, including failure and privacy cases. Loglane's source processors decoded three synthetic logs, three spans and six points. Schema and query sanitizer checks covered one dataset spec, six dashboard definitions and 17 rules. No Cloudflare storage was exercised.
* Local mixed mock requests with no exporter, 240 per mode. Disabled median 17.396 ms, mean 35.287 ms, p95 130.915 ms. Enabled median 17.073 ms, mean 28.094 ms, p95 80.296 ms. Both used the same browser-enabled bundle. Timing noise prevents inferring a speedup. Repeat under representative load before accepting a production latency budget.
* Outstanding coverage includes actual gateway outcomes, order conversion, full queue causality, per-container lifecycle, ERP worker and database internals, native Android diagnostics, edge-level Cloudflare and proxy statistics, remote incident evaluation and production read-back.
