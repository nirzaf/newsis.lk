# Troubleshooting and escalation

[Release Notes](../../README.md) › [User Guide](../README.md) › Troubleshooting and escalation

Record the time in Sri Lanka, workspace, last successful step, exact error and a non-sensitive reference in the private support system. For an interrupted submission always look for the original result before trying again.

## Resolve common problems

| Symptom | Check in order | Escalate to |
| --- | --- | --- |
| Cannot sign in | Verify host and account type. Check spelling and newest invite or reset. Stop after repeated failures. | [Access administrator](../02-user-management/README.md) |
| Can sign in but no menu | Check role, company, installed app and read rights. Refresh after changes. | [Portal administrator](../23-staff-portal/README.md) |
| Item absent | Clear filters, check SKU, template, Size, handle, image and active RETAIL price. Review last bridge run. | [Catalogue owner](../04-product-management/README.md) |
| Product visible but no stock | Count packs in the precise warehouse. Compare commitments, active holds, projection time and blocked SKUs. | [Stock manager](../06-inventory-management/README.md) |
| Wrong amount | Compare chosen pack, effective LKR price, discount conditions, delivery and final cart. Stop before payment. | [Pricing owner](../07-pricing-and-promotions/README.md) |
| Checkout stalled | Check confirmation and order history. Ask support to look up the order before resubmitting. | [Order desk](../08-order-management/README.md) |
| Missing shipping option | Check country, postcode, region, profile and fulfilment location. Never invent a charge. | [Delivery lead](../10-shipping-and-delivery/README.md) |
| Customer has paid but balance remains | Check provider, captures, advances, allocations, refunds and ERP references. Never capture again on sight. | [Accounts](../09-payment-management/README.md) |
| New phone awaiting approval | Match operator and pending ID. Check for an active registration on the old browser. | [Field manager](../15-field-sales/README.md) |
| GPS unavailable | Allow precise location for this app, move outdoors, retry the capture and check the map. Never substitute an old pin. | Field manager |
| Printer failed | Check pairing, battery, paper width and permissions. Reprint the saved receipt. | Device support |
| Message absent | Check verified destination, spam, mail queue and delivery events. Request a fresh reset only if necessary. | [Mail operator](../22-technical-documentation/README.md) |

## Recover a failed synchronisation

1. Identify the direction. For web orders record the original order and line. For route sales preserve the phone, local reference and unique event ID.
2. Check ERPNext for an existing document and compare quantities, amount and status. For web orders open [QTS Sync Record](../13-erpnext-integration/README.md). For mobile sales check pending work and the last acknowledgement.
3. Correct the actual cause with the owner. Reconnect the device and retry the original event or allow the order worker to rescan. Avoid clearing storage, deleting keys or recreating invoices.
4. Verify one final record and an unchanged balance on the next scan. If multiple orders fail, pause the affected operation and alert [deployment support](../18-maintenance-and-backup/README.md). Keep customer and location evidence in approved systems only.

---

[← Previous · Maintenance, backup and recovery](../18-maintenance-and-backup/README.md) | [Back to User Guide](../README.md) | [Next · Frequently asked questions and availability →](../20-frequently-asked-questions/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
