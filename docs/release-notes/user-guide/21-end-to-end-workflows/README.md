# End-to-end practice and daily close

[Release Notes](../../README.md) › [User Guide](../README.md) › End-to-end practice and daily close

Use a disposable environment and synthetic records. The sample route alone cannot test a server posting. Have one colleague operate and another compare the results. Keep a private record of references and differences.

## Onboard a packing colleague

1. Agree the permitted tasks and company with the manager. [Invite the user](../02-user-management/README.md) to Admin. Provision separate ERP access only if needed.
2. Ask the colleague to open **Guides**, find **Fulfil an order** and inspect a sample order. Verify they can see the agreed location.
3. Confirm restricted finance and settings actions remain unavailable. Correct access before assigning a real parcel.

## Launch a new size

1. Obtain an allocated SKU and approved imagery. Create the [template and Size variant](../04-product-management/README.md), upload the pack picture and confirm the [group](../05-category-management/README.md).
2. Set [RETAIL](../07-pricing-and-promotions/README.md) to an illustrative LKR 450 per Pcs. Receive 12 counted pieces through the [stock process](../06-inventory-management/README.md). Check no other warehouse was affected.
3. Publish via the stable handle. Check the [bridge](../13-erpnext-integration/README.md), shop filter, picture, size, price and availability. In a test basket two packs total LKR 900 before fees. An eligible 10% product discount gives LKR 810 before fees.
4. Confirm the normal price remains LKR 450 outside the offer. Correct the source if the pack appears under the wrong product.

## Process an online purchase and delivery collection

1. [Register and shop](../03-storefront/README.md) using a test mailbox. Place two packs in the cart, review the agreed payment and delivery, then place the order once. Retain the order number.
2. In [Orders](../08-order-management/README.md) match the customer and quantities to one ERP Sales Order. With 12 free units initially and no other activity, two committed packs should leave ten available.
3. For a verified early payment follow [the advance procedure](../09-payment-management/README.md). For agreed cash on delivery keep the payment outstanding until the courier actually hands over the money. Do not report cash merely because the customer accepted the parcel.
4. Pack the correct sizes, [fulfil and ship](../10-shipping-and-delivery/README.md) once. Verify one corresponding Delivery Note, carrier evidence and remaining stock. After full fulfilment Accounts checks for an existing invoice before creating a linked Sales Invoice.
5. On confirmed collection record the manual capture once and match the Payment Entry or earlier advance. Verify the remaining invoice balance and order timeline. With full payment the balance should be zero.

## Resolve a cancellation or return

1. For an unshipped order check authorisations and use the [cancellation process](../12-returns-and-refunds/README.md). Verify the linked ERP state, released commitment and any money due back.
2. For a delivered order request a return for one pack. Confirm no stock receipt yet. Inspect it, receive only the actual quantity and verify the linked return movement.
3. Check the paid amount net of discounts. Obtain authorisation, complete the appropriate refund and verify the actual provider or cash evidence. Accounts reviews any credit note separately.
4. For missing entries follow [failed sync recovery](../19-troubleshooting/README.md). Repeat the lookup after another scan. The same transaction should retain its original references.

## Manufacture and sell on a route

1. Follow the approved [BOM and Work Order](../14-manufacturing/README.md). Count finished packs, quarantine defects and match the submitted stock movements to the physical yield.
2. Move accepted units once from finished stock into a vehicle. Check online availability falls appropriately and the seller's refreshed allocation matches.
3. On the [training route](../15-field-sales/README.md) practise check-in, a shop visit, mixed payment and collection. Check the remaining balance after settlement. Where connected, match the original mobile and ERP references.
4. Count goods and cash, sync and close the shift. Ask a separate reviewer to check the [dashboard](../16-reports-and-analytics/README.md). Escalate unexplained differences before reloading.

## Daily opening and closing checklist

| When | Owner | Evidence to leave |
| --- | --- | --- |
| Open | Store manager | Latest healthy sync, one correct pack price, delivery availability and exception owner |
| Before departure | Warehouse and seller | Counted vehicle, completed transfer and fresh download |
| During trading | Support and dispatch | Order numbers, open commitments, carrier references and disputed lines |
| Close of shift | Seller and manager | Closed attendance, empty pending queue, cash handover and explained variance |
| End of day | Accounts | Invoices against deliveries, advances, captures, refunds, cleared receipts and outstanding balances |
| Handover | Business owner | Named reviewer and due time for each unresolved difference, including missing sync acknowledgements |

---

[← Previous · Frequently asked questions and availability](../20-frequently-asked-questions/README.md) | [Back to User Guide](../README.md) | [Next · Technical documentation →](../22-technical-documentation/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
