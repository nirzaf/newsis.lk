# Cost and retention

The deployment shares the existing paid account. No plan change was made. The probe uses the existing VPS. Workers Paid starts at USD 5 per account per month. An existing subscription may cover the base fee. A second deployment consumes shared usage allowances. Budget separately for pipeline ingestion, Analytics Engine, D1, Durable Objects, queues, container execution, object operations, storage and queries. No monthly total is verified.

Measure compressed input and stored bytes for at least a week in staging. For example, 100,000 events per day at 1 KB stored per event is about 3 GB for 30 days before metrics, spans, indexes and snapshots. Multiply actual service usage by [Cloudflare prices](https://developers.cloudflare.com/workers/platform/pricing/) and [R2 rates](https://developers.cloudflare.com/r2/pricing/). Set account alerts before increasing traffic.

Default NEWSIS_SAMPLE is 0.1. Successful spans use deterministic trace-ID sampling. Errors and deployment spans bypass it. Logs and metrics are unsampled, subject to bounded loss. This does not reconstruct already dropped parents. The collector batches up to 128 events or one second, compresses with gzip, queues 2048 events and attempts export three times with a three-second socket timeout and exponential backoff. The application socket limit is 128 outstanding sends per Node process.

Retention targets are production 30 days, staging 14 and development 7. v1.6.0's retention setting is deployment-wide. Separate datasets alone cannot enforce shorter lifetimes. Use a verified independent lifecycle or separate deployments before accepting shorter-lived data. Confirm training retention with the owner. Verify deletion in the lake, snapshots and backups.
