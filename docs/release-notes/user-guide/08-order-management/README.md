# Online order management

[Release Notes](../../README.md) › [User Guide](../README.md) › Online order management

**For authorised order staff.** Have the order number and a verified customer enquiry or picking instruction. Payment, fulfilment and delivery are independent states.

![Synthetic Admin orders with order 103 highlighted](../../assets/admin/orders.png)

1. Open **QTS Commerce → Orders**. Search or filter by order number, date or email. Match the customer and total before opening a result. **Draft Orders** are a separate queue.
2. Check the timeline, status, item code and size, quantity, discounts, delivery charge, recipient, shipping method and payment balance. Look for the linked [Sales Order](../13-erpnext-integration/README.md) before escalating a missing transaction.
3. Check any reservation against the approved location. If a line is unallocated, confirm available stock and permission before **Allocate items**. Avoid a duplicate ERP reservation.
4. For a correction use the relevant edit action while permitted. Confirm contact changes directly with the buyer. Check whether the label or ERP document already exists. A transfer to another customer requires identity checks and review of the linked account.
5. Pass ready lines to [fulfilment](../10-shipping-and-delivery/README.md). Compare the remaining quantity after each part shipment. Match the [payment](../09-payment-management/README.md) separately. Complete only when balances and required actions agree.
6. For a cancelled line, claim or returned pack use [the exception procedure](../12-returns-and-refunds/README.md). Preserve the original order number and all new references.

**Example.** Order 103 has three packs. Two packed and one outstanding means a partial fulfilment. A captured payment for three packs does not justify dispatching the third. If a save times out, reload the timeline and check ERP records before resubmitting.

## Order confirmation SMS

When SMS is configured, look above **Customer** on the order page. **Accepted** means the gateway received the message. **Delivered** means the gateway confirmed delivery. Refresh checks the latest saved status.

For **Failed**, select **Resend SMS**, check the order number and last four mobile digits, then confirm. For an older order marked **Not sent**, check previous records before choosing **Send confirmation**. Both actions require SMS permission. If you see **Needs review**, ask the administrator to check the provider log first. Sending a confirmation leaves payments and fulfilment unchanged.

## What checkout protects

A private stock check groups repeated SKUs, rejects blocked or stale stock and checks the ERP balance. A short hold protects competing web carts. A failed attempt releases its matching hold. A committed ERP order takes over the reservation. Another sales channel can still move physical stock during handover.

```mermaid
sequenceDiagram
    participant C as Customer
    participant W as NEWSIS.lk
    participant M as Commerce
    participant S as Stock service
    participant E as ERPNext
    C->>W: Review and place order
    W->>M: Complete cart
    M->>S: Check SKU quantities
    S->>E: Read finished goods
    alt Available and current
        S-->>M: Temporary hold
        M-->>W: Order reference
        M-->>E: Worker reconciles Sales Order
    else Stale or insufficient
        S-->>M: Reject checkout
        M-->>W: Review cart or try later
    end
```

---

[← Previous · Pricing and promotions](../07-pricing-and-promotions/README.md) | [Back to User Guide](../README.md) | [Next · Payments, cash and invoices →](../09-payment-management/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
