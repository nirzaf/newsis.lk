# Products, variants and images

[Release Notes](../../README.md) › [User Guide](../README.md) › Products, variants and images

**For catalogue maintainers with ERPNext Item write access.** A template groups sizes. Each sellable pack has a separate stock code. Before starting, agree the group, stable handle, workbook allocation, approved public artwork and Size values.

## Create the template and packs

1. In the staff portal open **Catalogue → Item**. Search existing codes, product names and handles. Check **Item Attribute → Size** in Desk for the required values before creating a new size.
2. Create a template with **Has Variants**, the approved **Item Name**, **Item Group** and the **Size** attribute. Save it. Leave the online handle unset on a brand-new template while preparing it. Never clear a published handle as a temporary edit.
3. Use the template's variant creation action. Select one Size value per variant. Assign its approved SKU. Enable stock and sales for a saleable variant. Save and repeat for each distinct pack.
4. In the Item image control choose or upload an approved public image. Confirm the public file path begins with `/files/`. Check the template picture and each pack's image separately. Never attach private customer evidence. A configured image alias may override the source URL.
5. Add [RETAIL prices](../07-pricing-and-promotions/README.md) and verify [physical stock](../06-inventory-management/README.md). Set the unique **Online Product Handle** when approved. Save, allow the bridge to run, then verify the Admin product, size links and public page.
6. For retirement disable the relevant Item after checking outstanding orders. Confirm the SKU is unavailable and review the template if no priced sizes remain. Preserve links to past orders.

| Field | Rule and example |
| --- | --- |
| Template code and handle | Stable identifiers. Use lowercase words or digits separated by single hyphens, for example `sample-hair-oil`. Spaces and duplicate handles fail. |
| Item Group | Required source of the category. Use an approved existing group. |
| Variant Item Code | Required and unique. NEWSIS uses N plus three digits and Trade uses T plus three. Keep workbook gaps. N001–N060 are reserved for workbook rows and N061–N079 are already allocated to additional variants. |
| Size | One existing value. A 100 ml bottle and a 200 ml bottle need separate variants. |
| Stock and sales unit | Use **Pcs**. A 100 ml pack reduces quantity by one. Legacy Nos can still occur. |
| Contents per PC and Content UOM | Optional pair for known quantities. Enter 100 and Ml, or 0.14 and Kg for 140 g. Leave both blank if unknown. |
| Description, benefits, ingredients, usage, marketing and marketplace link | Optional approved public information. Check the selected size after saving. |

**Expected result.** An eligible template with a valid priced variant can publish even with zero stock. Standalone workbook items remain internal. If an existing product is unrelated or already mapped, stop and request a [mapping review](../13-erpnext-integration/README.md). Public Admin writes to ERP-owned records are blocked even if buttons appear.

---

[← Previous · Shopping and checkout on NEWSIS.lk](../03-storefront/README.md) | [Back to User Guide](../README.md) | [Next · Categories, collections and filters →](../05-category-management/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
