# Dashboard definitions

Run `python ops/observability/library.py staging /tmp/newsis-library.json`. Inspect all queries and run verify.ts against the pinned checkout. For initial publication set NEWSIS_WORKSPACE and a short-lived NEWSIS_LIBRARY_KEY scoped to read and write datasets, dashboards and alerts. Add --publish only for the intended workspace. The tool verifies scrubbing, creates missing named objects and checks names on read-back. Compare existing definitions manually for drift. Revoke the setup key after use.

| Dashboard | Interpretation |
| --- | --- |
| Executive Overview | Probe failures, release markers, sync and payment error events |
| Storefront Performance | LCP and INP in milliseconds, unitless CLS, SSR and product latency, resource and error events |
| Commerce Operations | Medusa endpoint and subscriber outcomes |
| ERPNext Synchronisation | Catalog runs, queue, retry and reconciliation health |
| Infrastructure Health | Host readings, TLS, HTTP, sync database and worker errors |
| Field Sales | Reported backlog, failed sync, invoice, collection, return and print operations |

All queries require signal=event to avoid counting the corresponding spans and gauges. Missing data is unknown. Requests and reconciliation attempts cannot stand in for unique successful orders. Use deduplicated ERP-confirmed lifecycle records for future conversion and revenue panels. No business payload or customer identifier belongs in telemetry.

Verify each widget against a staging raw query with the same service, operation, release and time range. Check that a known failed trace links to its event and that an empty window does not imply success.
