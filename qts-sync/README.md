# QTS Commerce catalog sync

ERPNext owns the catalog. The running service in /opt/qts-sync reads ERPNext via a dedicated role and writes QTS Commerce through the internal Admin API. No Docker socket is mounted. The one-time import is complete. Never run bootstrap.py on an existing catalog.

## Working in ERPNext

1. Edit the Item template for the product title, description, public image, group, audience, benefits, ingredients and marketing details. Keep the Online Product Handle and item codes stable. A template needs a unique lowercase hyphenated handle and the Size attribute to enter the sync. An empty handle removes the template from online management and drafts an existing linked product. An empty source catalog stops the sync for investigation.
2. For each size, create a stock Item variant with one Size value, a unique Item Code (the SKU), stock UOM Nos, a public image and Sales Item enabled. Each represents one saleable unit. New sizes must be present in ERPNext's Size attribute first. Disable discontinued items instead of deleting or renaming their codes.
3. Set the general selling Item Price in RETAIL, LKR, per Nos. The latest active valid-from date wins. Customer, batch and bulk prices are excluded. Missing, nonpositive or conflicting current prices stop availability and flag the run. A product with no active priced variants becomes a draft. No WHOLESALE prices are copied.
4. Enter verified physical counts through approved ERPNext Stock Reconciliation or stock receipts in FINISHED GOODS STORES - NCH. No opening quantities were assumed. Finished Goods - NCH, lorries, transit, work in progress and raw materials are excluded.
5. Check the health and audit below. The public QTS proxy blocks writes to products, variants, options, categories, inventory items and stock locations. QTS edit controls may still display. Make changes in ERPNext.

## Inventory boundary

A missing Bin is zero. The bridge sends a non-negative whole-unit balance after subtracting the larger of ERPNext reserved_stock and the sum of sales, production, production-plan and subcontract reservations. This treats explicit reservations as overlapping ERP commitments. Validate this policy if independent reservation types are introduced. It does not include projected purchases. QTS maintains its own reservation quantity. A balance below existing QTS reservations raises an issue for manual investigation.

Order, fulfillment, return and payment synchronization are outside this phase. Do not rely on this phase alone for automatic stock deductions across both systems. QTS fulfillment can be overwritten by the next ERP snapshot unless the dispatch is recorded in ERPNext. Avoid manually reserving one order in both systems. Review outstanding reservations before enabling online sales.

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
