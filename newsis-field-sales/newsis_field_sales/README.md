# NEWSIS Field Sales for ERPNext

Version 0.3.0 of this Frappe application is a pilot for whole-pack van sales in Sri Lankan rupees. The tested versions are Frappe 16.67.1, ERPNext 16.64.0 and Python 3.14. It runs inside an ERPNext site, with no separate operational database and no changes to core or Medusa. An isolated training site holds synthetic records. A production connection requires separate review, a backup, tested recovery, approved accounts and warehouse mappings, and authorization.

## Installation

Use a private bench with ERPNext installed. Package this directory as the application root. Deploy the same revision to web, worker and scheduler processes. For a container build, copy this directory under `apps/newsis_field_sales`, install it in the bench environment and ensure the package is listed exactly once in `sites/apps.txt`. For a read-only bind, add the parent of the Python package to the bench processes' Python import path and avoid writing build output into the mount.

```sh
bench --site sales-test.local install-app newsis_field_sales
bench --site sales-test.local migrate
bench --site sales-test.local list-apps
```

The install and migration hooks create four roles. No user receives a role automatically. New sites start with Field Sales Settings disabled. Rebuild or restart the site processes after publishing changes to Python code. Restrict public routing to the mobile and management RPCs required for that release, normal Frappe session login and logout. Disable response caching and request-body logging. Do not expose generic Frappe resources, private files or the bench console through the app proxy.

### Production permission and setup checks

Use a dedicated Field Salesperson account linked to the Employee and Sales Person. Give the role read on Customer, Sales Invoice and Item, and select on Account. Check the effective permissions explicitly. Frappe may default permissions such as read and export when creating a custom permission row. Disable export, edit, creation, deletion, sharing and ledger posting grants. Confirm the visibility hooks are installed before granting access. They restrict customers and invoices to assigned stops and require an approved device. Item read is not route-scoped. Do not combine seller, accounts or manager roles.

Use Sales Manager for configuration. The manager can retrieve eligible mappings with GET setup_options. POST save_setup takes the settings revision, mapping values, maximum discount in basis points and free-issue flag. POST assign_route takes seller, vehicle, route, customer IDs and a create flag. The server verifies linked identities, checks the vehicle and rejects duplicate or conflicting assignments. Both commands require an authenticated session and CSRF. Use the manager guide for the UI.

### Disposable fixture and tests

Run these commands only on a fresh, isolated training site with an empty company list, no real addresses or integrations and no existing mobile sessions. The fixture creates a training company with an April fiscal year, a seller, a manager with accounts and warehouse roles, three shops (two assigned), two vehicles, a depot, a damaged warehouse, prices and one submitted opening material receipt with 50 packs of each of three training SKUs. Two additional products have no vehicle bin. TRAIN-004 has a price and TRAIN-005 has none. It sets no password and sends no invitations. Set pilot credentials separately through a secure provisioning mechanism.

```sh
bench --site sales-test.local set-config -p field_sales_pilot True
bench --site sales-test.local set-config -p mute_emails True
bench --site sales-test.local execute newsis_field_sales.pilot.seed
bench --site sales-test.local set-config -p allow_tests True
trap 'bench --site sales-test.local set-config -p allow_tests False' EXIT
bench --site sales-test.local run-tests --module newsis_field_sales.tests.test_route
```

After a test run, verify that `allow_tests` is false. The fixture remains. Tests use transaction rollback. Confirm zero test sessions, evidence attachments, devices, sales invoices, payment entries, settlements, transfers, reconciliations, links and SMS queue rows before opening pilot access. Recreate an isolated fixture for subsequent testing once users begin working.

Eleven cases exercise real controllers and ledgers. They also check legacy and versioned downloads, contact persistence, zero-stock and unpriced products, a service item, per-unit fixed and percentage discounts, free-only and mixed invoices, approved caps, replay and returns by original mobile UUID and ERPNext number. They cover the full route through settlement, revocation and direct-read permissions, UUID replay and conflicts, invalid prices and stock, registration and cash-only credit policy, multi-invoice cash allocation, bank and cheque review, damaged and good returns, transfers and manager adjustments, token expiry and revocation, and a mocked SMS provider. They do not establish Android or browser behavior, PDF rendering or delivery to a real phone.

## Upgrade from 0.1.0

Before starting, follow the recovery guidance below. Ship 0.2.0 to all app processes. Migrate the site to add two settings and the free-issue marker on Sales Return Inspection. Historical inspections are treated as paid rows. The settings default to no discounts and no free items. The following commands are for an existing synthetic pilot only. Leave out the optional fixture command if the two extra catalogue examples are unnecessary.

```sh
bench --site sales-pilot.local migrate
bench --site sales-pilot.local execute newsis_field_sales.pilot.enable_training_prices
# Optional catalogue examples with no vehicle allocation
bench --site sales-pilot.local execute newsis_field_sales.pilot.training_catalogue
bench --site sales-pilot.local clear-cache
bench --site sales-pilot.local list-apps
```

Restart the pilot web processes, worker and scheduler. Never run the test suite on a hosted pilot. The test suite requires a separate site named `sales-test.local`. The opt-in training settings require the synthetic NEWSIS Training company, Administrator, muted emails and pilot flags. They set the discount cap to 10,000 basis points and allow free issues. Set the actual approved cap and free issue policy explicitly on any operating site.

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
| GET bootstrap | deviceId and optional pricingVersion=2 | Approved seller, assigned route, stock and invoices |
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

## Catalogue, customer records and pricing

Append `pricingVersion=2` to the authenticated bootstrap request for the full enabled sales catalogue. Products without vehicle bins have stock zero. Unsupported, expired, non-stock, ambiguous or unpriced products remain visible with `catalogOnly` set. Missing prices become zero. Only sellable products with sufficient available vehicle quantity can be invoiced. Opening and closing counts tolerate extra zeros for unallocated items. Unassigned customers and their invoices remain outside the download.

For backward compatibility the default bootstrap returns only supported products with vehicle bins, zero default discount and effective-rate history. Its older schema cannot express zero-price or fractional lines, so those history lines are omitted. Invoice totals and identifiers are preserved. Use version 2 to review history and process free returns.

Version 2 keeps `discountBps` on products at zero. `maxDiscountBps` is the authorization limit. Each paid line can have either `discountBps` (0 through 9,999) or `discountAmount` in cents per unit. A fixed discount times 10,000 cannot exceed list price times the approved cap. Percentage discount rounds half up to cents per unit before multiplication. The resulting paid rate must be positive. `freeIssueAllowed` authorizes a separate `freeIssue` row with no client discount, retaining list price for audit. ERPNext requires a server-generated 100% discount and its native free-item flag to retain a zero rate. Both the free and paid rows draw from one combined stock allocation. A free-only invoice accepts no cash and generates no payment.

Version 2 includes primary Contact name, phone, mobile, email and primary Address with fallback to the route stop. Optional contact details on customer registration create a linked ERP Contact within the event transaction. The snapshot includes all submitted original LKR invoices for enabled customers on the route, including paid invoices. It uses ERPNext invoice numbers and customer IDs. Numeric line quantity, unit, item name and ERP line amount preserve historical data outside the whole-pack billing model. Use the posted line amount, invoice total and `outstanding` from ERPNext for display. An invoice may include adjustments that cannot be reconstructed from percentages or unit prices alone.

A version 2 invoice is eligible for returns only when `returnEligible` is true. The invoice must have a synced field sale in the assigned warehouse, a matching price list and stock-updating items from that vehicle. Other invoices remain available for history and collections. The returned quantity map uses the SKU for paid units and `free:` followed by the SKU for free units. Report `freeIssue: true` on a free return. Free credit notes have no financial value. Paid returns use the original net rate. A credit note against an invoice with a balance reduces the corresponding receivable. Fully settled originals generate a separate credit for finance review. The app never issues a cash refund automatically.

## Optional integrations and limits

SMS needs an approved HTTPS gateway that honors Idempotency-Key, a server-only site configuration named `field_sales_sms` with url, token and templates keyed by invoice and payment, plus the SMS checkbox, scheduler and workers. Templates can include {reference} and {amount}. The hourly worker retries with exponential delays and flags Review after six failed attempts. Accepted means HTTP acceptance by the provider. No delivery receipt, customer consent workflow or multilingual template selection is wired to the pilot. Leave this disabled until verified.

Digital handoff is internal, authenticated and disabled unless `field_sales_invoice_downloads` is enabled in site configuration. Store only the SHA-256 digest. Pass the original token once through a secure channel. Revocation and time limits are enforced at redemption. Customer-facing delivery, PDF rendering in the deployed container, and access by external recipients need separate verification.

The pilot uses full snapshots, one assigned route, one selling price list, whole-pack items, configurable discount limits and zero tax. Advanced pricing, batch and serial handling, conversions, automated cancellation and cash refund, lost-device queue recovery, live media retention, route planning and incremental deltas require additional work. Seller pricing is rechecked on submission. Resolve mismatches manually before retrying. Disable the integration if the configured company relies on unsupported accounting or pricing behavior.

Before upgrading, stop writes, drain queues, take and restore-test a database and private-files backup, and record the deployed revisions. On failure, disable Field Sales Settings and public access, retain outstanding device data and roll back the app image only if the schema is compatible. Reconcile posted documents before resuming. Do not uninstall the app or overwrite a live database with a stale backup.
