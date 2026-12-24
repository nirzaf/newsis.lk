# Inventory management

[Release Notes](../../README.md) › [User Guide](../README.md) › Inventory management

**For Stock Users and Stock Managers.** ERPNext owns physical quantities. Have the authorised receipt, current count and precise warehouse before posting. Submit rights can be separate from data entry.

## Receive finished packs

1. Open **Inventory → Purchase Receipt** for supplier goods against an approved purchase order. For a permitted non-purchase receipt use **Inventory → Stock Entry** with **Material Receipt**. A manufacturing completion has a [different route](../14-manufacturing/README.md).
2. Verify company, posting date and time, source reference, stock Item Code, accepted whole quantity, **Pcs**, destination warehouse and valuation. Batch, serial and inspection records depend on the Item. Keep rejected units out of saleable stock.
3. Save a draft. Check the physical delivery against the lines and existing receipts. The authorised person submits once. A draft will not increase stock.
4. In Desk check **Stock Ledger** by SKU and warehouse. Verify the receipt reference and resulting balance, then check [online availability](../13-erpnext-integration/README.md).

## Transfer or correct stock

1. Use **Stock Entry → Material Transfer** for a move. Enter source, destination, SKU and positive quantity. Check both sides. For a field vehicle, use the controlled [Van stock](../15-field-sales/README.md) process.
2. For a genuine count discrepancy, freeze movements during the count. In **Inventory → Stock Reconciliation** select the company, effective date and time, item and exact warehouse. Enter the **counted balance**, valuation and required adjustment details. Obtain approval for any difference before submission.
3. Example. The ledger says 18 packs. A recount finds 16. Enter **16** as the closing quantity, never minus two. Verify the resulting movement of two packs and its accounting impact.

## Approve a manual stock change

1. Save the **Stock Entry** or **Stock Reconciliation** draft and check every warehouse. Select **Submit**. Cancelling a posted voucher needs a separate approval.
2. Give the global administrator the document number and approval reference shown on screen. The administrator receives the request by email and checks the person, company, action, products and proposed quantities. If anything looks wrong, withhold the code and investigate.
3. If approved, obtain the six-digit code privately from the administrator. Enter it in the dialog and confirm. The code lasts ten minutes. After five incorrect entries, request another code. **Resend code** is available after one minute and replaces the previous code.
4. If the draft or stock balance changes, reload the document, check the quantities again and request fresh approval. If the connection drops, check the voucher status and **Stock Ledger** before retrying.
5. After posting, the administrator receives a receipt with the actual quantities before and after, the change per item and warehouse, who posted it, the time, the ERP posting date and the approval reference.

You still need normal ERPNext posting rights. Use a saved **Stock Reconciliation** for opening counts. An item shortcut that tries to post immediately cannot complete the approval. The designated administrator and built-in Administrator can post directly and receive the same audit trail. Sales invoices, deliveries, purchase receipts and controlled Field Sales vehicle allocations keep their existing workflows.

## Why the shop can show less

Only **FINISHED GOODS STORES - NCH** supplies web stock. Similarly named warehouses, raw materials, work in progress, lorries and damaged goods are excluded. Missing stock records give zero. The bridge compares explicit reservations with adjusted sales and production commitments, subtracts the larger, rounds down and never advertises a negative quantity. It accounts for overlapping order reservations.

With 30 on hand, four committed and six explicitly reserved, the simple case gives 24 before any further commerce reservations. Check **Inventory → Reservations** in Admin before promising a quantity. Never release a hold simply to make the product available. [Checkout protection](../08-order-management/README.md) can still refuse an order.

---

[← Previous · Categories, collections and filters](../05-category-management/README.md) | [Back to User Guide](../README.md) | [Next · Pricing and promotions →](../07-pricing-and-promotions/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
