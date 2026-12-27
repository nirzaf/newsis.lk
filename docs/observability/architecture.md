# Signal flow

```mermaid
flowchart LR
  Browser -->|same origin, fixed labels| Shop
  Shop -->|traceparent| Medusa
  Medusa -->|traceparent| Stock
  Medusa -->|wake| Bridge
  Bridge -->|traceparent| ERP
  Shop & Medusa & Stock & Bridge & ERP & Orders -->|private UDP 4319| Relay
  Sales -->|optional nginx, production only| Relay
  Probe --> Journal
  Probe -. opt in .-> Relay
  Relay -->|gzip OTLP HTTPS| Ingest
  Ingest --> Lake
  Lake --> Dashboard
  Codex -->|read only| Dashboard
```

The collector reconstructs OTLP records from a seven-element tuple of service, operation, status, duration, numeric reading, W3C context and parent ID. The relay owns receipt time, release metadata and credentials. It rejects unknown names. Producers never wait for a collector response. UDP can drop or reorder packets. This is diagnostic data, never an accounting or audit ledger.

The proxy passes traceparent to Medusa, which uses asynchronous request context for inventory workflow calls. The bridge propagates to its ERP and commerce HTTP requests. The subscriber wake carries context to the bridge. Periodic reconciliation and coalesced jobs begin separate traces. No changes to job identities, transactional retries or payment handling.

Static successes are filtered at the shop. Browser reports cover observed vitals, resource timing, cache signals and classified errors after mounting. The Admin label covers admin API traffic. ERP monitoring uses custom request hooks. Health checks observe Cloudflare and the origin together. No privileged host monitoring container or Docker socket is used.
