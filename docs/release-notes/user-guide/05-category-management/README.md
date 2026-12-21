# Categories, collections and filters

[Release Notes](../../README.md) › [User Guide](../README.md) › Categories, collections and filters

**For catalogue and merchandising staff.** Use ERPNext for a permanent product department. A commerce collection is a separate way of grouping products. Confirm the intended audience and permissions first.

1. In **Catalogue → Item Group** find the correct group. Confirm its name and parent. Ask the authorised master-data owner to add a missing group before moving a template.
2. In **Catalogue → Item** open the template, check **Item Group**, choose the approved group and save. The bridge derives a category handle from the name, creates a missing public category and assigns the linked product to that category.
3. In **QTS Commerce → Categories** inspect membership. On NEWSIS.lk select the department and check the item. Hair can be displayed as **Hair care**, Shave as **Shaving** and Skin as **Skin & body**.
4. For a campaign collection, where permitted open **Collections**, check the title and unique handle and review included products. Test the collection link before sharing it. Changing a title or removing a collection can affect existing links. Leave ERP-owned product changes to the bridge.

![Active Hair tonics chip and matching products](../../assets/shop/filter.png)

**Filter check.** Type is inferred from wording such as tonic or hair wax. Pack sizes come from recognised variant titles such as 100 ml. A correct department can still have a missing filter. Check product wording and size syntax before changing the group. Clearing all filters should restore the full list. See [product fields](../04-product-management/README.md) and [merchandising tools](../admin-reference.md).

---

[← Previous · Products, variants and images](../04-product-management/README.md) | [Back to User Guide](../README.md) | [Next · Inventory management →](../06-inventory-management/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
