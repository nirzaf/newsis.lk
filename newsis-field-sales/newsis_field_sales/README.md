# NEWSIS Field Sales for ERPNext

This Frappe application is a pilot for whole-pack van sales in Sri Lankan rupees. The tested versions are Frappe 16.67.1, ERPNext 16.64.0 and Python 3.14. It runs inside an ERPNext site, with no separate operational database and no changes to core or Medusa. An isolated training site holds synthetic records. A production connection requires separate review, a backup, tested recovery, approved accounts and warehouse mappings, and authorization.

## Installation

Use a private bench with ERPNext installed. Package this directory as the application root. Deploy the same revision to web, worker and scheduler processes. For a container build, copy this directory under `apps/newsis_field_sales`, install it in the bench environment and ensure the package is listed exactly once in `sites/apps.txt`. For a read-only bind, add the parent of the Python package to the bench processes' Python import path and avoid writing build output into the mount.

```sh
bench --site sales-pilot.local install-app newsis_field_sales
bench --site sales-pilot.local migrate
bench --site sales-pilot.local list-apps
```

The install and migration hooks create four roles. No user receives a role automatically. New sites start with Field Sales Settings disabled. Rebuild or restart the site processes after publishing changes to Python code. Restrict public routing to the mobile and management RPCs required for that release, normal Frappe session login and logout. Disable response caching and request-body logging. Do not expose generic Frappe resources, private files or the bench console through the app proxy.

### Disposable fixture and tests

Run these commands only on a fresh, isolated training site with an empty company list, no real addresses or integrations and no existing mobile sessions. The fixture creates a training company with an April fiscal year, a seller, a manager with accounts and warehouse roles, three shops (two assigned), two vehicles, a depot, a damaged warehouse, prices and one submitted opening material receipt with 50 packs of each training SKU. It sets no password and sends no invitations. Set pilot credentials separately through a secure provisioning mechanism.

```sh
bench --site sales-pilot.local set-config -p field_sales_pilot True
bench --site sales-pilot.local set-config -p mute_emails True
bench --site sales-pilot.local execute newsis_field_sales.pilot.seed
bench --site sales-pilot.local set-config -p allow_tests True
trap 'bench --site sales-pilot.local set-config -p allow_tests False' EXIT
bench --site sales-pilot.local run-tests --module newsis_field_sales.tests.test_route
```

After a test run, verify that `allow_tests` is false. The fixture remains. Tests use transaction rollback. Confirm zero test sessions, evidence attachments, devices, sales invoices, payment entries, settlements, transfers, reconciliations, links and SMS queue rows before opening pilot access. Recreate an isolated fixture for subsequent testing once users begin working.

Six cases exercise real controllers and ledgers. They cover the full route through settlement, revocation and direct-read permissions, UUID replay and conflicts, invalid prices and stock, registration and cash-only credit policy, multi-invoice cash allocation, bank and cheque review, damaged and good returns, transfers and manager adjustments, token expiry and revocation, and a mocked SMS provider. They do not establish Android or browser behavior, PDF rendering or delivery to a real phone.

## Configuration and permissions

Use dedicated accounts. Configure Field Sales Settings in Desk as System Manager. Select an LKR company, a single active LKR selling price list, cash and bank ledger accounts, customer group, territory, finished and damaged stores, distinct vehicle warehouses and GPS tolerance in metres. Verify the standard debtor account, mode of payment records, valuation, perpetual accounting, cost centre and stock adjustment account before enabling. Keep vehicles and returns outside e-commerce availability. The application makes no changes to Medusa's stock source.

1. Link a field user to an active Employee and a matching leaf Sales Person for that company. Assign the Field Salesperson role.
2. Create the Field Sales Route, Field Route Stops for enabled Customers, one enabled Route Assignment and one Vehicle Assignment. Reassign only between completed shifts after reconciling the old device queue.
3. Grant the appropriate Field Sales Manager, Field Accounts Officer and Field Warehouse Officer roles to separate reviewers. Only the training manager combines these roles.
4. Review native permissions for ERPNext's link and payment validators. The isolated fixture gives field roles Select on Account, Warehouse, Company, Item and Price List, and the seller and accounts roles Read on Customer and Sales Invoice. The query and document hooks restrict those reads to assigned customers for the seller with an active device, and to field-route customers for accounts. These hooks also restrict people who combine these roles with other business roles. System Managers retain their normal access. The application does not grant these native permissions during install. The fixture's permission helper is restricted to the training site.
5. Approve the registered device. One device per seller may be active. A revoked device cannot register again with the same ID. Restrict administrative approval to verified operators and review unsent records before replacing a device.

Commands validate roles and business scope, construct each native document from allowed values and then submit through its controller. The field roles have no direct write access to financial or stock vouchers. Mobile events, invoice numbers, load IDs, active agents and active vehicles have database uniqueness constraints. New customers receive no delegated credit limit. A request failure rolls back its audit row and vouchers together. The client must retain the original UUID and original payload until acknowledgement. Investigate rejected events from the device queue. Compare their UUID with Mobile Sync Transaction before any manual action.

## RPC reference

Use Frappe session authentication. POST login to `/api/method/login`, then GET `/api/method/newsis_field_sales.api.v1.session`. Send the session cookie and the returned CSRF token in `X-Frappe-CSRF-Token` on mutations. Do not log credentials, cookies, CSRF tokens, photos or digital handoff tokens. Frappe wraps JSON results in `message`. Other methods share the prefix `/api/method/newsis_field_sales.api.v1.`. The application proxy may expose a smaller set.

| Method | Inputs | Scope |
| --- | --- | --- |
| GET session | none | Field roles, user and roles and CSRF |
| POST register | deviceId | Seller, pending by default |
| POST device_status | deviceId, status Active or Revoked | Manager |
| GET bootstrap | deviceId | Approved seller, assigned route, stock and invoices |
| POST push | event per ../packages/contracts.ts | Seller, one transaction, returns reference |
| GET dashboard | none | Role-specific management data |
| POST verify_collection | id, status | Accounts reviewer other than the submitting agent |
| POST transfer | transferId (UUID), warehouse, direction Load or Unload, quantities keyed by SKU | Warehouse officer between shifts |
| POST approve_adjustment | sessionId, reason | Manager other than the seller, latest closed count |
| POST issue_invoice | invoiceId (ERPNext name), days (1–90) | Manager or accounts with invoice print permission |
| POST revoke_invoice | linkId | Manager or accounts |
| POST invoice_pdf | token in POST body | Authenticated manager or accounts with invoice print permission |

Amounts on the wire are integer cents. Dates use ISO 8601 with a timezone for events, Asia/Colombo for site reporting and ERP posting day on sync. Journal date exceptions need finance review. Provisioned stock uses Pcs. Existing Nos rows are accepted as whole packs. Images must be JPEG data URLs under 2.8 million characters and 16 megapixels. Validated images are re-encoded and stored as private File attachments.

Cash attached to a sale creates a Payment Entry against the submitted stock-updating Sales Invoice. A credit-only sale leaves the balance open. Cash collections can be split across invoices with excess treated as an unallocated advance. Cheques progress from Received through Pending deposit and Deposited to Cleared or Bounced. Bank transfers go from Received to Cleared or Cancelled. Only clearance posts noncash receipts. Failed clearance leaves the evidence and prior status intact for review. Use standard ERPNext workflows for subsequent cancellations, refunds and exceptions. Returns require a synced original invoice on the same vehicle and issue a credit note with stock update. Damaged goods require evidence and post to a separate warehouse.

For a variance, investigate the physical count before approving. Approval requires an unchanged current stock snapshot with no later shift. The correction creates a Stock Reconciliation and records the reviewer and reason. Cash discrepancies remain for manual finance review. Never edit a ledger, delete the original mobile event or create a replacement document to clear a queue error.

## Optional integrations and limits

SMS needs an approved HTTPS gateway that honors Idempotency-Key, a server-only site configuration named `field_sales_sms` with url, token and templates keyed by invoice and payment, plus the SMS checkbox, scheduler and workers. Templates can include {reference} and {amount}. The hourly worker retries with exponential delays and flags Review after six failed attempts. Accepted means HTTP acceptance by the provider. No delivery receipt, customer consent workflow or multilingual template selection is wired to the pilot. Leave this disabled until verified.

Digital handoff is internal, authenticated and disabled unless `field_sales_invoice_downloads` is enabled in site configuration. Store only the SHA-256 digest. Pass the original token once through a secure channel. Revocation and time limits are enforced at redemption. Customer-facing delivery, PDF rendering in the deployed container, and access by external recipients need separate verification.

The pilot uses full snapshots, one assigned route, one selling price list, whole-pack items, and zero tax and discount. Advanced pricing, batch and serial handling, conversions, automated cancellation and cash refund, lost-device queue recovery, live media retention, route planning and incremental deltas require additional work. Seller pricing is rechecked on submission. Resolve mismatches manually before retrying. Disable the integration if the configured company relies on unsupported accounting or pricing behavior.

Before upgrading, stop writes, drain queues, take and restore-test a database and private-files backup, and record the deployed revisions. On failure, disable Field Sales Settings and public access, retain outstanding device data and roll back the app image only if the schema is compatible. Reconcile posted documents before resuming. Do not uninstall the app or overwrite a live database with a stale backup.
