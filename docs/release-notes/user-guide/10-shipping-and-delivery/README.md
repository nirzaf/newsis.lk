# Shipping and delivery

[Release Notes](../../README.md) › [User Guide](../README.md) › Shipping and delivery

**For packing and dispatch staff.** Start with an approved order, a verified address, available stock and an agreed service. Shipping setup requires separate settings access.

1. In **Orders → order** check recipient, address, delivery method, location and the outstanding quantity of each size. Compare the pick list with the physical pack.
2. Choose **Create fulfilment** for packed items. Enter the dispatch location and the quantities actually ready. Review any notification choice. Confirm once and retain the fulfilment reference.
3. Check the matching ERPNext **Delivery Note**. If it is missing, follow [sync checks](../13-erpnext-integration/README.md). Creating another note by hand can remove stock twice.
4. Select **Create shipment** on the correct fulfilment at handover. Enter the carrier tracking number and link when supplied. Verify the link and the shipped quantities. Split parcels need separate checks.
5. Use **Mark as delivered** only after checking carrier evidence. Arrange collection handover with [accounts](../09-payment-management/README.md) when agreed. Delivery status alone cannot settle a debt.

**Example.** For two parcels, record tracking for the dispatched one and keep the second pending. Correct a wrong address before printing a label. If the carrier already has the parcel, contact dispatch instead of changing only the order screen.

Use [Print parcel documents](../admin-reference.md#print-parcel-documents) to prepare the shipping label, delivery challan and website invoice. Keep the item list and prices inside the parcel.

## No delivery option

In **Settings → Locations and delivery** inspect the stock location, service zone and option price. Check the region, destination, sales channel and **Shipping profiles**. The service must cover both the address and products. Ask a settings administrator to test an eligible address and an excluded address. Do not invent a fee or promise an arrival date.

---

[← Previous · Payments, cash and invoices](../09-payment-management/README.md) | [Back to User Guide](../README.md) | [Next · Customer management and support →](../11-customer-management/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
