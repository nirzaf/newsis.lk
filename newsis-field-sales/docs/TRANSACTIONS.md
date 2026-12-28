# Field Sales 2.6 · Transaction and upgrade guide

See the [illustrated steps](../../docs/release-notes/user-guide/15-field-sales/README.md). Use the training sample route for practice.

## Business settings

From Android 2.6.2 and the matching web release, online credit sales and Pre Orders are enabled by default without an individual credit limit or overdue approval. Overdue invoices show a warning. A bounced cheque still requires finance clearance. Existing offline limits, stock checks and explicit policy switches still apply. Previously queued grants remain tied to their original transaction.

- **Orders & credit** retains the existing `orders` and `submitOrders` flags. With automatic submission off, synchronisation saves a draft Sales Order. With it on, ERPNext validates and submits that same order. Enable Pre Orders before selecting them as the default. The default applies when selecting a customer for a new basket. Existing installations start on Sales Invoice.
- **Payments & cheques → Allow Credit Sales** defaults to on. Turning it off requires invoice coverage to the cent by permitted payments and applied return credit. A transfer or cheque still requires evidence, eligibility checks and finance clearance. Collections, prior debt and Pre Order eligibility do not change.
- A permitted manager must review and publish with a reason. Keep the revision and refresh devices. The server enforces current policy even on earlier clients. Resolve rejected offline work by its original reference before entering anything again.

## Posting and recovery

The existing order event with `special: false` goes to ERPNext Sales Order. The requested date must still be valid at sync. Shortages block ordering even if direct invoicing allows negative inventory. A submitted order can reserve stock. It never automatically invoices, delivers, deducts physical stock or records revenue or payment. Complete fulfilment in ERPNext. Only invoiced transactions count towards sales. Submitted document cancellations require approval.

Pending Sync means the device retained a local reference. Synced means ERPNext acknowledged the event. Refresh route data to retrieve document status and separate delivery and invoicing percentages. Retry the original record after a network failure. Do not create a replacement to resolve a lost acknowledgement.

No schema migration or record rewrite is needed. Policy responses force `specialOrders` off. Historical documents and review history remain intact. A manager can reject pending legacy requests with a reason. Legacy drafts cannot be submitted as new work. Retain the original for supervisor review. Verify the ERPNext number and sync history before explicitly discarding a stale draft or starting a separate transaction. Old clients must upgrade before creating new work.

Failed or conflicted legacy special uploads stay in the queue with their original UUID. Other uploads can proceed. Network or access failures and financial conflicts still stop the queue. Review **Sync issues** and **Approval centre**. A retry can recover an existing receipt but cannot authorise a new Special Order. Keep unresolved work on the device and preserve encrypted backups. Never clear app storage to resolve a conflict.

## Rollback

Pause posting, retain all device queues and reconcile ERP receipts by UUID. Revert the policy default to Sales Invoice before disabling Pre Orders. For UI rollback, redeploy the previously verified web client and rebuild the prior signed Android client with a higher version code and the same certificate. Retain the server restrictions on new Special Orders and unpaid invoices. Do not downgrade the database, replay posted sales or remove historical approvals. Test on an isolated route before resuming.
