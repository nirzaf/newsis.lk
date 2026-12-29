# NEWSIS sidebar

Frappe 16 Desk styling and login-host enforcement. See [ERPNext access](../ERPNext.md#access-and-service-status) before deploying. The stylesheet uses native SVGs and the existing
buttons, labels and permissions. Setup icons use named colors. Other workspace
rows inherit a six-color palette. Check the desktop dock, Home dashboard and mobile sheet after
Frappe upgrades because their markup can change.

## Workspace tiles

The NEWSIS launcher appears above the native editor on public ERPNext Desk workspaces.
Home opens on **Modules**. Other workspaces show their own sidebar links first.
Select the module name for shortcuts, open a group to see its links, or use the
chevron to hide the tiles. The original sidebar and dashboard remain available.
The launcher uses the current user's dock order and rendered sidebar links.
Private workspaces, edit mode, lists, forms and the separate staff portal stay unchanged.

For a browser regression check, open an isolated Desk Home with Setup, the
Organization group and Stock available. From the repository root run
`playwright-cli -s=newsistiles run-code --filename=newsis_sidebar/tests/workspace-tiles.js`.
Also check hidden modules and long labels on mobile after Frappe upgrades.

## Manual stock approval

The Stock Entry and Stock Reconciliation hooks cover submission and cancellation, including imports and API calls. Role checks still apply. Only the enabled Desk System Manager designated by the private site setting `newsis_erp_admin_user` and the built-in Administrator can post directly. The designated mailbox receives the receipts for both. No role, document flag or request parameter selects the recipient.

Before activation, confirm the designation points to the intended enabled user, the site has an encryption key, the default outgoing SMTP account works and the email queue is running. Never copy these settings to a test site. A live site without a valid approver blocks ordinary users. Isolated Field Sales pilot sites without a designation retain their existing fixture behaviour.

* Deploy the custom app on all ERP workers, then run `bench --site SITE clear-cache` in the ERP backend. Check both form scripts and the document hooks before reopening stock entry. Refresh open Desk tabs. No schema changes or new services are needed.
* On a disposable site, confirm that submitting a saved draft triggers the administrator email. Check the document reference, proposed quantities and recipient. Confirm the final receipt against the Stock Ledger and check Email Queue for delivery failures. Withhold approval if the request is unexpected.
* Desk requests an emailed code, verifies it and then runs the normal ERPNext action. API clients use POST on `newsis_sidebar.stock_approval.request_code` and `newsis_sidebar.stock_approval.verify_code` with `document_type`, `document_name` and `operation` (`submit` or `cancel`). Pass the code only as the verification request's `password` field over HTTPS. Keep it out of URLs, logs, document fields and support tickets. Use the same signed-in session for the native action within 45 seconds. Large reconciliations queued by ERPNext must start before the original code expires.
* The approval expires in ten minutes, allows five attempts, limits resends to once a minute and caps each requester at 20 emails per clock hour. SMTP carries the code directly. Redis stores a keyed verifier. A failed post consumes the approval. The audit email is queued inside the voucher transaction and sent after commit. If delivery later fails, retry the queued message and leave the posted stock intact.
* Only the exact server-created Material Transfer in the existing Field Sales allocation flow is excluded. A manual transfer in Desk still needs approval. Ordinary sales, delivery and purchase documents do not use these hooks.

Run `bash deploy/ci/check.sh` from the repository root. For the ERP integration test, use the disposable `sales-test.local` NEWSIS pilot with both custom apps installed and email muted. From the bench's `sites` directory, run `../env/bin/python ../apps/newsis_sidebar/tests/stock_approval_integration.py`. It captures OTP mail, exercises ERPNext submission, cancellation and the audit queue, then rolls back its fixtures.

## Docker deployment

The source lives in /opt/erpnext/newsis_sidebar on the VPS. From /opt/erpnext,
build a fresh image tag for each revision with the same ERPNext version as the
stack. The current build uses:

    docker build --build-arg ERP_VERSION=v16.64.0 -t newsis/erpnext:v16.64.0-hrms3-tiles1 newsis_sidebar

Set CUSTOM_IMAGE=newsis/erpnext and CUSTOM_TAG=v16.64.0-hrms3-tiles1 in the
Compose .env file. Keep the local image available on the server. Run
docker compose up -d --pull never with all required images present.
The configurator regenerates sites/apps.txt. Install newsis_sidebar once per
site with bench --site SITE install-app newsis_sidebar inside the backend.
The image also includes Frappe HR v16.61.0. Back up the database and files before installation. In maintenance mode with workers paused and the new app list in place, run the following from the repository root against the updated backend, replacing SITE with the site name.

    docker compose exec -T backend bench --site SITE install-app hrms
    docker compose exec -T backend env/bin/python - SITE < deploy/erpnext/configure_hrms.py

Verify the installed apps, restart all web and background services on the same image, clear the site cache and exit maintenance mode. The defaults script checks the company and currency and can be run again. Rolling back to an image without HRMS requires restoring the compatible pre-install site backup.

For a rollback of the launcher, use the previous custom image tag
`v16.64.0-hrms3`, recreate the application services and clear the site cache. Keep the app importable as
long as it remains installed. Do not switch directly to a stock ERPNext image.

### Product editing from Medusa

Use **Products → Create** or the product's **Edit** action in Medusa Admin.
For the original operator-provisioned Storefront administrator, Medusa loads
the current ERPNext details and queues **Save product** automatically. Once
the editor shows the background sync message, it is safe to leave. Refreshing
the editor with its request ID checks the same save. An ERPNext confirmation
is separate from completion of the public storefront update.

Other staff can still connect with their own ERPNext account and keep that window open.
For this connected path, System Manager, Item Manager or Stock Manager is required alongside ERPNext
document permissions. Only the NEWSIS Admin origin can communicate with
the connected window. ERPNext keeps its own session and CSRF token.

Use a new lowercase handle and unused N/T plus three-digit SKUs. Add missing
Size values in ERPNext first. Saving creates or edits the ERPNext template,
stock variants and LKR RETAIL prices in one transaction. The existing bridge
publishes eligible sizes on its next reconciliation. Check the ERPNext item
and bridge status before retrying any unconfirmed save. Reload to resolve a
stale revision. Existing handles and SKU identities stay fixed.

Only website templates with a handle and Size variants participate. Continue
to manage stock, purchasing, specialised metadata, variant-specific photos,
retirement and bulk imports in ERPNext. Native direct writes remain blocked.

### Raw material IDs

For new ERPNext Items, select **Raw Material** in the full form. Quick Entry and imports can use `RM-AUTO` as the required Item Code. ERPNext assigns the next code from `RM-0001` through `RM-9999` at insert. Leave Item Name blank or use `RM-AUTO` for the generic name, such as **Raw Material 0001**. A separately supplied item name or description stays visible. Keep confidential ingredient names out of those fields. Use the assigned ID for later transactions. Existing items keep their IDs.

Run `tests/raw_material_integration.py` from the bench sites directory on a fresh mail-muted pilot. It rolls back all fixtures.
