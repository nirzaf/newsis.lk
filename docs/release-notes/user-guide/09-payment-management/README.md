# Payments, cash and invoices

[Release Notes](../../README.md) › [User Guide](../README.md) › Payments, cash and invoices

**For accounts staff and authorised capture operators.** Obtain evidence of money received, the commerce order, and the linked ERP documents. Production is configured for **manual financial review**. A payment authorisation alone never proves receipt.

## Record a manual collection

1. Open **Orders → order → Payment**. Compare currency, authorised, captured, refunded and outstanding amounts with the timeline and collection evidence.
2. If the business agreed cash on delivery, keep collection outstanding until the courier or cashier hands over verified cash. The repository does not establish a separate enabled COD or card gateway. Never promise one from a button or an installed SDK.
3. Only an authorised member of staff uses **Capture payment** for confirmed money. Review the manual provider and amount, confirm once, then check the capture in the timeline. If the result is uncertain, reconcile before retrying.
4. In ERPNext find **QTS Sync Record** for the order. Check **Pending review**, the customer, source payment ID and any existing Payment Entries. Do not create a duplicate to clear an alert.

## Match an early receipt to the Sales Order

1. In **Sales → Sales Order** verify the submitted order, customer and unbilled balance. Check for an existing payment reference and unallocated credit before entering a receipt.
2. With Accounts approval use **Accounts → Payment Entry** for a confirmed advance. Select **Receive**, **Customer**, the matching party, actual amount, posting date and payment mode. For cash verify **Cash - NCH** as the receiving account.
3. In the references section use the correct Sales Order and allocated amount. Review the outstanding order value, submit once if authorised and keep the voucher number. If the source order is missing or in conflict, stop for reconciliation.
4. When preparing the final Sales Invoice, review available advances and allocate this existing voucher only once. For a LKR 1,000 order with LKR 300 already received, the unpaid amount should be LKR 700 before further receipts.

## Invoice delivered goods and match the payment

1. In **Sales → Delivery Note** confirm all required quantities are delivered for the order. Compare to the Sales Order and any linked invoice. Escalate partial or conflicting documents.
2. With invoice rights use the ERPNext source document's invoice creation action or **Accounts → Sales Invoice** and pull the approved source lines. Check customer, company, dates, LKR, receivable account, quantities, rates, discounts, freight and total. Leave stock updating off for goods already moved by Delivery Notes.
3. Save, obtain approval and submit once. Verify the invoice reference and outstanding amount. If cash was received earlier, check for a submitted customer advance against the Sales Order and allocate it under the approved accounts process.
4. For an actual receipt without a prior voucher use **Accounts → Payment Entry**. Choose **Receive**, party type **Customer**, customer, posting date, currency, amount, payment mode, correct receivable and destination account. Use **Cash - NCH** for confirmed cash. Include required references and allocate the amount against the correct invoice or advance.
5. Confirm the payment reference, allocation, balance and any unallocated amount. Submit only with authority. Reopen the invoice and verify the new outstanding amount. Record the voucher references in the approved reconciliation record.

**Example.** LKR 3,250 authorised and LKR 1,000 received leaves LKR 2,250 to collect. If the LKR 1,000 is already an advance, apply it once. A refund requires [separate checks](../12-returns-and-refunds/README.md).

**Isolated test mode.** Automatic financial posting can record qualifying staff-confirmed manual captures as advances, invoice after full fulfilment, apply advances and settle later receipts. It is disabled in the production configuration. Orders first recorded for manual handling retain that status. [Reconcile discrepancies](../13-erpnext-integration/README.md).

---

[← Previous · Online order management](../08-order-management/README.md) | [Back to User Guide](../README.md) | [Next · Shipping and delivery →](../10-shipping-and-delivery/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
