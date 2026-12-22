# Cancellations, returns and refunds

[Release Notes](../../README.md) › [User Guide](../README.md) › Cancellations, returns and refunds

**For customer support, returns staff and finance.** Obtain the original order, affected lines, reason, quantities, previous refunds, payment evidence and approval. A customer starts by contacting NEWSIS.lk with the order number and product details. There is no verified self-service return submission in this shop.

## Choose the right action

1. **Before dispatch.** Open **Orders → order → Cancel order** where eligible. Check fulfilments and payments, review the effect and notification, then confirm once. Verify the ERP Sales Order state and released reservations. Dependent documents may prevent cancellation.
2. **Goods coming back.** Choose **Create return**. Select the correct line, positive quantity within the returnable balance, reason and return location. Check shipping and expected credit. Save the request. Do not count a requested pack as received.
3. **At receipt.** Inspect the physical package. In **Receive return** distinguish accepted, damaged and missing quantities. Quarantine damage for inspection. Check the linked return Delivery Note and availability before resale.
4. **Money due back.** In the order's payment section select **Refund** only with authority. Enter the approved reason and amount up to the remaining captured balance. Confirm the actual money movement or provider reference and compare earlier refunds. Manual payments require a separate real-world repayment and accounts check.
5. **Replacement or dispute.** Where enabled use **Create exchange** or **Create claim**. Check the incoming and outgoing products, evidence, value difference and shipment separately. Review ERP effects before closing.

**Example.** LKR 3,250 received less LKR 500 already refunded leaves at most LKR 2,750 available for further review. A return of one pack need not refund the entire order. The bridge does not issue refunds or credit notes. Accounts must review discounted returns, tax, credits and unresolved stock movements.

```mermaid
flowchart TD
    A[Buyer contacts support] --> B{Dispatched?}
    B -->|No| C[Check cancellation eligibility]
    B -->|Yes| D[Request return]
    D --> E[Inspect goods on receipt]
    E --> F{Saleable?}
    F -->|Yes| G[Verify return Delivery Note]
    F -->|No| H[Separate for inspection]
    C --> I[Review financial balance]
    G --> I
    H --> I
    I --> J[Match repayment and credit records]
```

[Payment matching](../09-payment-management/README.md) · [Field returns](../15-field-sales/README.md) · [Sync exceptions](../13-erpnext-integration/README.md)

---

[← Previous · Customer management and support](../11-customer-management/README.md) | [Back to User Guide](../README.md) | [Next · ERPNext integration and reconciliation →](../13-erpnext-integration/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
