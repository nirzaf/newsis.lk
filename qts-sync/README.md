# QTS Commerce and ERPNext sync

ERPNext owns the catalog. The running service in /opt/qts-sync reads ERPNext via a dedicated role and writes QTS Commerce through the internal Admin API. No Docker socket is mounted. The one-time import is complete. Never run bootstrap.py on an existing catalog.

## Working in ERPNext

1. Edit the Item template for the product title, description, public image, group, audience, benefits, ingredients and marketing details. Keep the Online Product Handle and item codes stable. A template needs a unique lowercase hyphenated handle and the Size attribute to enter the sync. An empty handle removes the template from online management and drafts an existing linked product. An empty source catalog stops the sync for investigation.
2. For each size, create a stock Item variant with one Size value, a unique Item Code (the SKU), stock and sales UOM Pcs, a public image and Sales Item enabled. Each represents one saleable unit. Enter Contents per PC and Content UOM (Ml or Kg) on individual SKUs only when the pack size is known. For example, enter 100 Ml for a 100 ml bottle and 0.14 Kg for a 140 g jar. Leave both fields blank for unlabelled items. The bridge also accepts legacy Nos during migration. New sizes must be present in ERPNext's Size attribute first. Disable discontinued items instead of deleting or renaming their codes.
3. Set the general selling Item Price in RETAIL, LKR, per PC with UOM Pcs. The latest active valid-from date wins. Customer, batch and bulk prices are excluded. Missing, nonpositive or conflicting current prices stop availability and flag the run. A product with no active priced variants becomes a draft. No WHOLESALE prices are copied.
4. Enter verified physical counts through approved ERPNext Stock Reconciliation or stock receipts in FINISHED GOODS STORES - NCH. No opening quantities were assumed. Finished Goods - NCH, lorries, transit, work in progress and raw materials are excluded.
5. Check the health and audit below. The public QTS proxy blocks writes to products, variants, options, categories, inventory items and stock locations. Use the [Medusa product editor](../newsis_sidebar/README.md#product-editing-from-medusa) for ERPNext-backed creation and edits, or work in ERPNext directly.

## Background product editing

Medusa Admin checks the original operator-provisioned Storefront administrator
and the current admin role at submission and again when work is claimed.
Other accounts keep their existing ERPNext sign-in and document permissions.
The browser only submits website product fields, a public image and RETAIL
prices. Existing template links come from Medusa product metadata. Inventory,
cost, wholesale prices, disabling and deletion are outside this editor.

The private orders process leases one request during idle time using its
existing Medusa sync key. Order wake-ups take priority. Catalogue wake-ups
contain no product data and leave the order projection intact. A missed hint
is recovered on the next worker cycle. Medusa Redis holds the requests.
Transient failures retry with backoff. A crashed lease expires after 90 seconds.
The worker discards requests older than 24 hours and checks the current ERP
revision before editing. Each committed save records its Medusa actor,
fingerprint, result and request ID in QTS Sync Record in the same transaction.
Replays return that receipt. The worker then requests early publication through
the normal bridge, with five-minute reconciliation as a fallback.

For a delayed result, check the private worker and bridge health. Look up the
request ID from the editor URL in QTS Sync Record before resubmitting. A
confirmed ERP save can still be waiting for an eligible price, stock or a
successful bridge run. Never log job payloads, image data or credentials.

## Product codes

Use `N` and four digits for a NEWSIS SKU and `T` and four digits for a Trade SKU. For example, N028 becomes N0028 and T011 becomes T0011. Reserve 0000. Keep the original workbook number, including leading zeroes. The NEWSIS workbook reserves N001–N060. The 19 other existing variants use N061–N079 in order of their previous SKU. The Trade workbook reserves T001–T072. Held and duplicate rows keep their numbers unused. Parent template IDs and public handles stay unchanged.

The reviewed workbook import is in [catalog_plan.py](../deploy/erpnext/catalog_plan.py). Run `python3 -B deploy/erpnext/test_catalog_plan.py WORKBOOK_FOLDER` to check the original inputs. The planner's `--existing` mode produces a rename-only plan for the long codes. The default plan is for the earlier bootstrap catalogue.

For the 119-item conversion, check the rename-only plan with `apply_catalog.py SITE PLAN --check` in the bench environment and `node --import tsx rename.ts PLAN check` in the bridge environment. Confirm the 27 linked variants, original product and inventory IDs, and the absence of outstanding order or stock dependencies. Back up all three databases and pause both workers before applying. Run the ERPNext plan first, then the bridge plan in `apply` mode. Verify unchanged prices, stock and IDs. Repeat both checks and expect no pending changes. Restart orders before the bridge and verify a clean reconciliation.

The two systems commit separately. If a remote update fails, keep workers paused, inspect both states and rerun against the same IDs. The bridge's `reverse` mode and the ERPNext CLI's `--reverse` flag support a coordinated reversal of this rename-only plan before new transactions are accepted.

## Inventory boundary

A missing Bin is zero. The bridge sends a non-negative whole-unit balance after subtracting the larger of ERPNext reserved_stock and the sum of sales, production, production-plan and subcontract reservations. This treats explicit reservations as overlapping ERP commitments. Validate this policy if independent reservation types are introduced. It does not include projected purchases. QTS maintains its own reservation quantity. A balance below existing QTS reservations raises an issue for manual investigation.

### Sell before the stock exists

Tick **Allow Negative Stock** on a size's Item in ERPNext to keep selling it at zero. The bridge then allows backorders for that size and checkout skips the balance check. Every other check stays: the item must be enabled, have one valid RETAIL price and have no unresolved order. The bridge reads the field on the size, not on the template, and ignores the global option in Stock Settings.

ERPNext applies the setting to every sales channel and warehouse. Set a Valuation Rate on items that have never been received. Without one, ERPNext can refuse the Delivery Note, and the size stays blocked online until the order is resolved. Clear the box to return to the normal limit.

The order worker matches Medusa reservations by source order line, inventory ID and location. Only overlapping sales commitments are deducted once. ERPNext reopens the returned quantity on a linked Sales Order. The online calculation excludes these returned units from outstanding demand. Never dispatch or reserve a synced order a second time by hand. A missing or expired order snapshot suspends reconciliation. An unresolved order blocks its affected SKUs.

The Medusa complete-cart validation hook calls the private `newsis-checkout-stock` service. It rejects stale projections, blocked SKUs and insufficient current ERPNext Bin balances. It combines duplicate lines and serializes competing online carts with Redis holds for up to 15 minutes. Compensation releases only the matching attempt. After the ERP order commits, its reservation replaces the hold. A hold does not reserve inventory for other ERPNext channels. Watch for physical sales during the short handoff and review failed projections before accepting more orders. The service has no published port. Its internal `GET /health` checks the projection and ERP warehouse.

## Order processing

The Medusa subscriber signals the private bridge. Only a wake-up is queued in Redis. The worker reads the Medusa Admin API, reconciles on startup and every minute, and retries exceptions with increasing delays. A database lock serializes consumers. Each settlement group and order is transactional. QTS Sync Record keys retain source IDs across retries. A full scan recovers missed signals. Monitor scan duration as order volume grows. The snapshot expires after three minutes.

- Registration and profile changes stay in Medusa. New Sales Orders use **NEWSIS Website Retail** and the original order reference. The ERP projection stores no new buyer profile, contact or address. Linked historical orders continue against their original party. Use the order reference for fulfilment, payment matching, cancellation and returns. Never infer buyer identity from the shared account.
- Order IDs are visible in ERPNext. Store details require the authenticated owner or, for a guest, the original checkout cart proof. The storefront retains that proof for the most recent guest checkout in the checkout tab for up to one hour. The order worker supplies the phone in memory for SMS dispatch after commit. ERPNext stores an order-specific keyed check instead of the number. A changed recipient requires review. Never perform live sends in tests.
- Fulfilments create Delivery Notes. Confirmed return quantities create linked return Delivery Notes. A return request alone does not restock goods. Cancellation uses native ERPNext document cancellation. Dependent documents, damaged items, unsupported taxes, credits and inconsistent amendments can require manual review.
- Open **QTS Sync Record** in ERPNext as System Manager, Accounts Manager or Sales Manager. Filter by **Pending review** for outstanding captures, refunds and invoicing. Check **Needs review** for missing orders, inconsistent payments and failed projections. Correct the source and confirm **Resolved** on the next run. Never delete keys to force a retry. The worker checks captures and refunds independently against the Medusa payment list. Refunds, returns, conflicting records and non-staff captures require manual review. The bridge never issues refunds or credit notes.
- Production uses `QTS_AUTO_POST=0`. This leaves Sales Invoices and Payment Entries for manual processing. Confirm cash received and check existing vouchers before posting. Sales Orders and Delivery Notes continue to sync. Orders first seen in review mode are marked manual-only so a later activation cannot backfill them.
- Automated posting requires separate approval. In that mode only staff captures of the manual provider in LKR can generate cash receipts to **Cash - NCH**. A capture before full fulfilment becomes an advance against the Sales Order. After all Medusa quantities agree with the ERP deliveries, the bridge invoices the fully delivered order, applies matching advances and leaves stock unchanged. Later receipts settle that invoice. A payment authorization alone never generates a receipt. The worker checks balances and references on replay and rolls back the finance transaction on any discrepancy.
- New standalone workbook items remain internal. Confirm the template, size, handle, media, RETAIL price and stock before enabling commerce. Use the reviewed plan and `rename.ts` only during coordinated maintenance, with the bridge paused and recoverable backups. Update the mapping by the original variant and inventory IDs before resuming.

## Deployment and tests

Use the matching ERPNext image and site volume in compose.yaml. Deploy the custom application's commerce.py under /opt/erpnext/newsis_sidebar/newsis_sidebar and orders.py under /opt/qts-sync. Before starting the worker, call newsis_sidebar.commerce.install() once in a connected bench Python context for the intended site. This creates the custom audit DocType. The private orders service runs trusted server-side ERP code and has access to the site volume and QTS admin key. Keep these mounts private. Install `checkout.py` alongside `orders.py`. Start the orders and checkout stock services first. Verify a fresh projection and the internal health endpoint from the Medusa network before deploying the backend with the workflow hook. For rollback, restore the previous Medusa application image first, then the previous worker files and compose configuration. Preserve the audit records and do not restore databases over newer business transactions.

For the checkout suite, use an isolated, mail-muted `preview.local` site with an empty order history, Redis and a disposable Medusa database on internal host `pg`. Use only disposable keys. Run `test_p0.py` in the ERP bench Python environment first. It rolls back simulated interruptions, partial deliveries, cash and replay cases. Run `medusa exec` on a copy of `p0-fixture.cjs` as `tools/seed.js` with `P0_FIXTURE=isolated` and copy the private generated context to the test ERP container at `/tmp/fixture.json`. Run `test_checkout_e2e.py checkout`, run the fixture again with `P0_CAPTURE` set to the generated payment ID, then run the Python stages `capture`, `fulfilled`, `shipped`, `delivered`, `completed` and `discrepancies`. The delivery stages check the customer-facing Store API, replay each projection twice and ensure the original Delivery Note and stock count stay unchanged. Run `test_holds.py` while the projection is fresh. Repeat on independent fixtures with posting off and on. Never use production for these tests.

Run `test_order_projection.py` only on the isolated preview.local fixture with mail muted. The test expects ten units of N037, an order for two units with one fulfilled and returned, a 200 LKR capture and 100 LKR refund, a second canceled order and a third order for two units at 175 LKR. The first two share a customer. It checks duplicate replay and rollback on an unknown SKU. For the stock follow-up, receive two more units in ERPNext and check that QTS shows twelve stocked, three reserved and nine available. Repeating the run must produce zero writes.

## Operations

Run on the VPS in /opt/qts-sync. Signed internal ERPNext events enqueue work after a short delay. The scheduled sweep runs every five minutes, including for changes that do not emit document events. The queue retries failed jobs with exponential backoff. PostgreSQL serializes runs and keeps 90 days of run history. The latest mapping per SKU remains for troubleshooting.

```sh
cd /opt/qts-sync
docker compose ps
docker compose logs --tail 25 bridge
docker compose exec -T sync-db psql -U sync -c 'select id,started,finished,reason,ok,report from runs order by id desc limit 10'
docker compose exec -T sync-db psql -U sync -c 'select template,sku,qty,price,last_seen from mappings order by sku'
docker compose exec -T sync-db psql -U sync -c 'select * from changes order by id desc limit 30'
docker compose exec -T bridge node -e "fetch('http://127.0.0.1:3100/health').then(r=>r.text()).then(console.log)"
```

This command queues an immediate reconciliation without editing either catalog.

```sh
docker compose exec -T bridge node --input-type=module -e "import {Queue} from 'bullmq';const q=new Queue('catalog',{connection:{host:'queue'}});await q.add('manual',{});await q.close()"
```

If a discrepancy is detected, pause with `docker compose stop bridge`. Review the last report, correct the ERPNext record, then use `docker compose start bridge`. To deploy source changes use `docker compose up -d --build bridge`. Keep the existing .env, secrets directory, external networks, named volumes and nginx ownership rule. The internal QTS API secret has admin privileges. The ERPNext account has read-only catalog permissions. Keep both credentials on the VPS. The images.json mapping reuses the original byte-verified QTS URLs. For replacements, upload a new public ERPNext file with a new URL.

The first-import report is a baseline and expects 27 variants and zero stock. test-isolated.mjs is for the disposable test network only, never the live network. The backup directory contains the pre-sync database snapshot and original proxy configuration. Restoring a database can discard subsequent business changes, so restore only under a separate approved recovery plan.

### Four-digit conversion

Deploy compatibility before the operator cutover. Run `renumber.py SITE plan PLAN` from the bench, preserve the resulting code-only file privately, then run `renumber.py SITE check PLAN` and `node --import tsx rename.ts PLAN check` in their respective environments. Only the reviewed 60 N and 42 T stock items, including 27 website variants, are eligible. Never run the historical workbook import as a conversion.

Pause writes, checkout and both synchronisation workers. Verify no holds or jobs in flight and back up ERPNext, Medusa and the bridge. Apply the ERP plan with `renumber.py SITE apply PLAN` before the bridge with `node --import tsx rename.ts PLAN apply`. Recheck both for zero pending, identical variant and inventory links, stock, order and price values. Restart orders before the bridge. Verify a clean reconciliation before reopening. On failure keep writes paused, inspect progress, then complete the same plan or use reverse in both tools before reopening. Never merge items or change past order payloads. A device with legacy opening counts retains its old view through shift closure. New downloads outside that shift use the new IDs.
