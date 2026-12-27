# Incident handling

The production website, dashboard, disk warning, disk critical, CPU, RAM and certificate rules are enabled for internal evaluation. Allow five minutes for delayed lake ingestion on probe checks and ten for CPU and RAM. Enable application rules after producer verification. Check incident destinations in the production workspace.

library.py generates 17 disabled rules. Edit threshold values there before provisioning, then review existing remote rules explicitly. Rules have no destinations by default. Align evaluation intervals to platform limits. Check each rule with staging fixtures before arming. Require an authorised channel and test recovery without external delivery first.

Critical definitions cover consecutive website or dashboard failures, checkout, repeated gateway failures, missing or stale order sync, database or worker errors and disk above 90%. Warnings cover server errors above 1%, API p95 above 1500 ms, CPU or RAM above 85%, disk above 80%, sync age over 900 seconds, backlog above 25 jobs, exceptions and TLS expiry. Server metrics use up to 50,000 observations over five minutes, minimum 100. CPU and memory use ten-minute averages. Queue depth is a sustained threshold, not a slope. The payment rule measures Medusa payment API 5xx responses. A payment decline or gateway settlement cannot be inferred from that signal. PostgreSQL and worker checks cover the bridge only.

Use one incident per rule and group, two healthy evaluations to recover and 60-minute reminders. Verify deduplication, delivery and resolution in the actual service. A missing relay can resemble a sync outage. Check last successful runs in the operational system before action.

The VPS probe journals CRITICAL after two failed HTTP checks and RECOVERED once healthy. This is independent of Loglane delivery but shares the monitored VPS. A separate external heartbeat is still needed for total host loss. No outbound notification destination is active.
