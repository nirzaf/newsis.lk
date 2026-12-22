# ERPNext integration and reconciliation

[Release Notes](../../README.md) › [User Guide](../README.md) › ERPNext integration and reconciliation

**For Sales Manager, Accounts Manager or System Manager reviewers.** Search ERPNext Desk for **QTS Sync Record**. Use the original order, customer or payment identifier to locate its history. If the list is hidden, request the appropriate read permission.

```mermaid
flowchart LR
    A[ERPNext Item and Item Price] --> B[Catalogue queue]
    C[Finished goods balance] --> B
    B --> D[Commerce products and stock]
    D --> E[NEWSIS.lk]
    E --> F[Commerce order]
    F --> G[Order worker]
    G --> H[Customer and Sales Order]
    G --> I[Delivery and return notes]
    G --> J[Finance review]
    H --> K[Reservation projection]
    K --> B
```

## Check a missing or inconsistent record

1. Identify direction. For a product start with ERPNext. For a web order start in Admin. Record SKU, source ID, time, quantity and expected result. Use internal IDs for reconciliation and the display number for customer queries.
2. For catalogue changes allow the event queue and scheduled five-minute sweep. Check [handle, Size and pack](../04-product-management/README.md), public image, eligible price and warehouse. If many items disappear, stop bulk edits and ask operations to inspect the run.
3. For orders allow the queued wake-up or next minute scan. Search the linked Sales Order using the original commerce ID in the customer order reference. Check customer, shipping address, lines, discounts, freight and LKR total.
4. Compare fulfilments with submitted Delivery Notes, confirmed returns with return documents, and staff captures with [vouchers](../09-payment-management/README.md). **Pending review** identifies finance work. **Needs review** can indicate missing records, failed projection or inconsistent payments.
5. Correct the authorised source record. Let the worker retry. Verify the original identity, expected quantities and absence of duplicate effects. A resolved discrepancy should show **Resolved** where applicable. A manual finance item can remain pending until handled.
6. If still blocked, provide the identifiers and redacted error to the deployment administrator. Do not delete sync records, replay money by hand, create a replacement order or force a blocked SKU through checkout.

**Example.** One pack delivered out of three should have one delivered pack in ERPNext. Two remain outstanding. A second scan should leave the same references. Tax or credit allocations, unmapped SKUs and amended submitted documents require review.

**Timing.** The order projection expires after three minutes. A stale projection can suspend reconciliation. The temporary online checkout hold can last up to 15 minutes. These are separate safeguards. [Technical operation](../22-technical-documentation/README.md) · [Daily close](../21-end-to-end-workflows/README.md)

---

[← Previous · Cancellations, returns and refunds](../12-returns-and-refunds/README.md) | [Back to User Guide](../README.md) | [Next · Manufacturing and finished goods →](../14-manufacturing/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
