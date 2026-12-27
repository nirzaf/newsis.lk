# Configuration

The files under ops/observability are additional operator-controlled Compose files. Keep them separate from the automated base release. Use a separate deployment network, relay, workspace and credentials per stage. The example uses 172.30.109.0/24 for one environment on one host. Check route conflicts and change all matching addresses before co-location.

Create /etc/newsis-observability/control and a root-only relay.env from relay.env.example. Fill service.version with the deployment tag and git.commit.sha with the exact revision. Set NEWSIS_ENV to development, staging, training or production and use the corresponding newsis-ENV dataset. Set NEWSIS_TELEMETRY=1 only after review. Use OTEL_EXPORTER_OTLP_HEADERS with the write-only x-loglane-token and x-loglane-dataset pair. OTEL_EXPORTER_OTLP_ENDPOINT must equal https://otel.newsis.lk with protocol http/protobuf. The relay generates service.name per producer, overriding any generic OTEL_SERVICE_NAME.

```sh
docker compose -f ops/observability/compose.yaml config -q
docker compose -f ops/observability/compose.yaml up -d --build
docker compose -f apps/storefront/compose.yaml -f ops/observability/storefront.yaml config -q
docker compose -f apps/backend/compose.yaml -f ops/observability/backend.yaml config -q
docker compose -f qts-sync/compose.yaml -f ops/observability/sync.yaml config -q
```

Supply normal service environment values securely. Rebuild each selected service with the same project name and paths as its base deployment. Enable only after the relay has passed staging. For separately installed QTS jobs set NEWSIS_FRAPPE_SIGNAL to the reviewed absolute observability.py path. Install the custom newsis_sidebar package, join the ERP web service to newsis-signals and set NEWSIS_TELEMETRY=1 and NEWSIS_RELAY_IP=172.30.109.2. A normal automated rollout can omit these overlays. Verify network membership and refresh the release metadata on every rollout.

Field Sales needs a production web build with VITE_NEWSIS_TELEMETRY=1, NEWSIS_FIELD_INPUT=1 on the production relay, and the operator-installed field.nginx location and separate rate zone. Attach its proxy to newsis-signals. No training, demo or native WebView data is forwarded. The host probe reads only probe.env. Set NEWSIS_CHECK_LOGLANE=1 after dashboard activation and NEWSIS_TELEMETRY=1 to forward its signals.

For GitHub Actions enable NEWSIS_OBSERVABILITY=1 and set NEWSIS_LOG_WORKSPACE, NEWSIS_RELEASE_OTLP_HEADERS and NEWSIS_TELEMETRY_READ_KEY. The release marker is an OTLP event. The separate nonblocking job checks two URLs, queries the marker and compares two one-minute windows of Medusa event errors with at least 100 events each. The first window ends five minutes before the check. This is an early warning, not attribution. No source maps are uploaded.
