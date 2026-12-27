# Security and maintenance

Restrict logs.newsis.lk to approved owners with Cloudflare Access where compatible. Validate auth callbacks. For management APIs and MCP require scoped application keys and compatible Access policies. Do not expose an anonymous registration window or bypass protection across the zone. Keep ingestion separately authenticated. Cloudflare's runtime key is an infrastructure secret with potentially broad account access. Review especially carefully on this shared account.

Keep separate per-workspace write-only ingestion, setup, CI read and diagnostic keys. Never store these in the repo, client bundles, screenshots, traces or history. Protect environment files with mode 0600. Rotate by provisioning a replacement, updating the secret store, restarting only its consumer, verifying staging read-back, then revoking the old key and inspecting audit events.

Browser events are untrusted. The shop restricts same-origin POSTs to 96 bytes and 120 events per second per process. Add edge rate limiting before exposure. Restrict the private UDP network to approved workloads. UDP is unauthenticated. Do not expose its ports or allow tenant traffic. Loglane scrubbing, removal rules and AI content suppression are included in the dataset specification. Validate on synthetic attributes before activation. Credentials and raw exception text must never enter a producer.

Trace IDs are diagnostic references, never identity or authorisation. Do not capture query strings, cookies, addresses, personal data, GPS, bank fields, payment content, SQL or stack traces. Keep source maps private. Review role grants, rate limit usage and audit logs monthly. Check upstream security releases before upgrading.
