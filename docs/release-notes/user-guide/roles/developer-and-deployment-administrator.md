# Developer and Deployment Administrator quick start

[Release Notes](../../README.md) › [User Guide](../README.md) › [Roles](README.md) › Developer and Deployment Administrator quick start

Maintain compatible builds, trace failed jobs and prove recovery.

**Access needed.** Authorised repository, CI and restricted operational access appropriate to the change.

## Daily routine

1. Read [the architecture](../22-technical-documentation/README.md), reproduce the issue on synthetic records and check framework versions.
2. Update the relevant task and [release record](../../CHANGELOG.md). Validate [documentation coverage](../../coverage.md) and run affected tests.
3. Check [release evidence](../18-maintenance-and-backup/README.md) and [reconciliation](../13-erpnext-integration/README.md) for the same revision. Preserve private evidence.

## Practice case

An Actions job is green but the receipt is missing. Inspect the exact attempt and current images before retrying.

[All roles](README.md) · [Sign-in addresses](../01-getting-started/README.md) · [Troubleshooting](../19-troubleshooting/README.md)

---

[← Previous · Customer quick start](customer.md) | [Back to User Guide](../README.md) | [Next · Getting started →](../01-getting-started/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
