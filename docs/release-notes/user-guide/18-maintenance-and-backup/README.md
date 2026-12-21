# Maintenance, backup and recovery

[Release Notes](../../README.md) › [User Guide](../README.md) › Maintenance, backup and recovery

For deployment administrators with authorised access to private logs and backups. Business owners decide whether to suspend trading. Record the last successful revision and last reconciled order before maintenance.

## Check a release

1. Inspect **GitHub → Actions → NEWSIS delivery** for the repository, event, branch, commit, run and attempt. A feature push under `codex/` runs checks only. An eligible main push can release automatically.
2. Check policy, shop, commerce and Field Sales results. For main the server polls, checks ancestry and runs isolated checkout and finance tests with automatic posting off and on. Confirm the matching Field Sales artefacts.
3. Verify the recovery points below before switching. Confirm health for shop, API, Admin, ERP, both Sales hosts, stock and sync. Check one product and a read-only order lookup.
4. Match the public `/assets/newsis-release-RUN-ATTEMPT.txt` receipt to the full SHA and successful workflow attempt. A failed receipt or missing acknowledgement requires investigation. A green compilation alone does not prove deployment.

## Protect the data

1. Check the release backup for ERPNext with files, commerce PostgreSQL and the sync database. Include training ERP when Field Sales changes. Keep current and previous images, mounts and matching private configuration.
2. Verify timestamps, site, size, readability, access restrictions and available space. Preserve unsent device work separately by synchronising before downtime. A server backup cannot include an offline queue.
3. Rehearse recovery in an isolated environment with mail, payments and external integrations muted. Restore compatible application versions, databases and files together. Check counts, sample attachments, open orders, reservations, ledgers and mappings. Document elapsed time and last recoverable transaction.
4. Obtain the owner's retention and off-site copy policy. Release snapshots alone give no verified recovery interval.

## Recover from a failure

1. Pause further releases. Compare Actions with private controller logs, staging result, backup and receipt for the exact attempt. Check running images before retrying a communication failure.
2. On activation failure the controller can restore previous files and images and repeat health checks. Inspect the result. For a code defect prepare a reviewed corrective commit. Never overwrite recent transactions to reverse application code.
3. Treat schema, patch, infrastructure and mail changes separately. Database recovery needs explicit authorisation, a fresh safety copy, a write freeze and a plan for intervening orders, payments and mobile queues.
4. Verify [reconciliation](../13-erpnext-integration/README.md) and confirm each channel with its owner before reopening. Keep the incident record and recovery evidence private.

[Delivery runbook](../../../../deploy/ci/README.md) · [Technical checks](../22-technical-documentation/README.md)

---

[← Previous · System configuration](../17-system-configuration/README.md) | [Back to User Guide](../README.md) | [Next · Troubleshooting and escalation →](../19-troubleshooting/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
