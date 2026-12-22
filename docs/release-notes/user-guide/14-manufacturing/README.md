# Manufacturing and finished goods

[Release Notes](../../README.md) › [User Guide](../README.md) › Manufacturing and finished goods

**External ERPNext workflow.** The portal exposes **Manufacturing** for Manufacturing User or Manufacturing Manager, subject to document rights. Stock submission, quality approval and costing may require other people. This repository supplies navigation and the online stock boundary. Confirm the factory's actual process and compulsory fields before submitting anything.

1. In **Manufacturing → BOM** find the approved active bill of materials for the exact finished SKU. Check output quantity and UOM, components, quantities and any operations. Never substitute an unapproved recipe. **Production Plan** and **Workstation** are available when configured.
2. Open **Manufacturing → Work Order**. Select the company, finished Item, BOM and planned quantity. Verify planned dates, source stores, work in progress and finished target. Submit only after material and capacity approval.
3. Use the Work Order's stock actions for the authorised material transfer. Check source, destination, component quantities and batch references. Record actual operations on **Job Card** where required.
4. Record actual completed packs with the linked manufacture **Stock Entry**. Check component consumption, scrap, output quantity, valuation and batch details. Follow the site's quality release process. Keep rejects and unapproved goods separate.
5. Verify submitted movements in **Stock Ledger**. Only release approved units into **FINISHED GOODS STORES - NCH**. If completion already posted there, do not receive them again. Check [online stock](../06-inventory-management/README.md) after sync.

**Example.** A planned 100 bottles yields 96 accepted bottles. Account for all materials and the four exceptions under the approved process. Release only the accepted 96 Pcs. The 100 ml content field describes one bottle and does not multiply the stock count.

**Stop if** the BOM is inactive, component stock is short, a batch is unknown or the resulting valuation is unexpected. Escalate to the factory manager. [Quality and purchasing](../23-staff-portal/README.md) · [End-to-end practice](../21-end-to-end-workflows/README.md)

---

[← Previous · ERPNext integration and reconciliation](../13-erpnext-integration/README.md) | [Back to User Guide](../README.md) | [Next · Field Sales from check-in to settlement →](../15-field-sales/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
