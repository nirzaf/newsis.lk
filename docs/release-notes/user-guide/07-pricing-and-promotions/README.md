# Pricing and promotions

[Release Notes](../../README.md) › [User Guide](../README.md) › Pricing and promotions

**For authorised pricing and merchandising staff.** ERPNext supplies the normal selling price. Commerce promotions adjust an eligible basket. Field discounts are [separate](../15-field-sales/README.md).

## Set a pack price

1. Open **Catalogue → Item Price** in ERPNext. Search by the variant code and **RETAIL**. Check active rows before adding a price.
2. Enter **Item Code** for the saleable size, selling **Price List** RETAIL, **Currency** LKR, matching **UOM** Pcs and a positive **Rate**. Use general per-piece pricing. Leave Customer and Batch empty and keep packing unit at one.
3. Set **Valid From** and optional **Valid Upto** to match the approved window. Save. Among eligible rows the most recent start date wins. Two rows tied for the latest start are ambiguous.
4. Verify the specific size in Admin and on the shop after the next run. A missing, zero, expired or conflicting price can disable that size. WHOLESALE and customer-specific prices do not feed the public price.

## Offer a discount

1. In **QTS Commerce → Promotions → Create promotion**, confirm the approved offer and whether it uses a code or applies automatically.
2. Choose the offered type, value and target. Enter an approved code for a code-based offer. Review product, customer group, currency, minimum spend and usage conditions where applicable. Link a **Campaign** only if the offer needs its schedule or budget.
3. Test a qualifying basket and one that fails a rule in a test environment. For example, 10% off eligible goods worth LKR 1,000 should deduct LKR 100 before delivery if no other rule applies. Review before activation.
4. The shopper enters the code in the cart and selects **Apply**. Verify the summary and final review amount. If it fails, check eligibility, date, spelling and remaining budget. Avoid a second manual discount.
5. At close, check usage, stop expired offers and reconcile net line amounts. Escalate a returned discounted order for review.

Admin **Price lists** may expose overrides. Do not use them to correct an ERP base price. See [campaign and price list controls](../admin-reference.md).

---

[← Previous · Inventory management](../06-inventory-management/README.md) | [Back to User Guide](../README.md) | [Next · Online order management →](../08-order-management/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
