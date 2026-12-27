# Codex diagnostics

On the deployment workstation newsis_loglane uses a local Python stdio adapter at `$HOME/newsis-observability/newsis_mcp.py` and the Windows user-bound DPAPI production reader key. It connects to https://logs.newsis.lk/mcp without redirects. Initialization, tool discovery and dashboard and telemetry reads passed. The following environment-based alternative is for other machines. See ops/observability/mcp.toml.example. Official loglane, loglane-cli and loglane-instrument skills were installed from the pinned checkout.

After verifying TLS and authentication, create a dedicated read-only key in the NEWSIS workspace with telemetry read and only necessary diagnostic read scopes. Set NEWSIS_LOGLANE_READ_KEY through the user's secret manager in the Codex process environment. Never include its value in a shell argument. Change enabled to true for this entry only, restart Codex and check `codex mcp get newsis_loglane`.

List tools and verify workspace isolation. Query the last 15 minutes of staging for the synthetic deployment marker, then retrieve one failed trace by correlation ID. Compare the result to the dashboard. Confirm that management and deletion scopes are absent. Stop on a wrong workspace or missing authentication. Never grant write access to make a query succeed.

For checkout failures filter newsis-medusa and newsis-checkout-stock by checkout, inventory or stock_conflict. For sync failures compare newsis-sync-orders sync with newsis-sync-bridge catalog and erp_api. Compare matching release windows, report traffic and missing evidence, and never output raw payloads.
