# QTS Commerce task reference

[Release Notes](../README.md) › [User Guide](README.md) › QTS Commerce task reference

Use **QTS Commerce → Guides** to search for the exact task below. Select a topic or **All guides**, filter by **Unread** or **Read**, and follow **Find it**, **What to do** and **Check**. Read progress stays on this device. Reset the filters if a lesson disappears. An **Open** link takes you to the area. The illustrations inside the app are examples.

![Searching the Admin library in the read-only preview](../assets/admin/find.png)

## Before changing a record

Use an invited account with permission for the named action. For searches enter only the reference you need. For changes verify the existing record, required fields and approval first. Where an action is missing check the role, current document status and provider. Do not recreate a transaction after a timeout. Compare its timeline and ERP reference. The examples below come from the installed lesson catalogue. A guide can describe a conditional control even when it is unavailable on your account.

[Permissions](02-user-management/README.md) · [Product ownership](04-product-management/README.md) · [Order lifecycle](08-order-management/README.md) · [Payment checks](09-payment-management/README.md) · [Settings](17-system-configuration/README.md)

## Orders

### Find an order

1. Open **Admin → Orders** and locate **Search or filter**.
2. Use the order number, email or date range. Combine status filters to narrow the list.
3. Match the customer and total before opening the order.

Order #103 → Search for 103 → One matching order · [Open walkthrough](https://admin.newsis.lk/app/guides?task=find-an-order)

### Export orders

1. Open **Admin → Orders** and locate **Export**.
2. Filter the orders and select the fields your report needs. Start the export.
3. Check the date range and keep the downloaded file private.

Order list → Date range · This week → Check the exported rows · [Open walkthrough](https://admin.newsis.lk/app/guides?task=export-orders)

### Check payment status

1. Open **Admin → Orders** and locate **Payment**.
2. Open the order and compare authorised, captured and refunded amounts with its timeline.
3. An authorisation alone does not mean money was received.

Order #103 → Authorised · LKR 3,250 → Awaiting capture · [Open walkthrough](https://admin.newsis.lk/app/guides?task=check-payment-status)

### Capture a payment

1. Open **Admin → Orders** and locate **Capture payment**.
2. Check the provider and outstanding authorisation. Enter the amount once and review the confirmation.
3. Look for the capture in the timeline before retrying. Finance reviews the ERP record.

Order #103 → Capture · LKR 3,250 → Captured · LKR 3,250 · [Open walkthrough](https://admin.newsis.lk/app/guides?task=capture-a-payment)

### Allocate stock

1. Open **Admin → Orders** and locate **Allocate items**.
2. Choose the outstanding lines, quantities and fulfilment location.
3. Check the reservation against the correct warehouse. Do not reserve it again in ERPNext.

Order #103 → Select 2 available units → 2 units reserved · [Open walkthrough](https://admin.newsis.lk/app/guides?task=allocate-stock)

### Fulfil an order

1. Open **Admin → Orders** and locate **Create fulfilment**.
2. Select the items ready to pack, their quantities and a location with available stock. Review the notification choice.
3. Only packed items should be fulfilled. Check the linked ERPNext Delivery Note before recording anything manually.

Order #103 · 3 items → Pack 2 items → 1 still to fulfil · [Open walkthrough](https://admin.newsis.lk/app/guides?task=fulfil-an-order)

### Print parcel documents

1. In **Admin → Orders**, open the order and find **Order documents**. Check the recipient and choose the shipment if the order is split.
2. Choose **Print Shipping Label** for the outside of the parcel. Select 100 × 150 mm thermal paper or A4 for up to four numbered parcels in this shipment. Check the dispatch date. Confirm COD only when collection is agreed and still due. Collect the full amount on the first parcel of the first shipment only. Check prior dispatches before reprinting.
3. Use **Print Delivery Challan** for the A5 list of goods inside the parcel, or **Print Invoice** for the full A4 website purchase invoice. Check the preview, then use **Download PDF** or **Print** at actual size. Keep customer copies private.

Printing leaves stock, fulfilment and payment status unchanged. Accounts handles ERPNext tax invoices. If the order changes, reopen the preview and verify the new details.

Order #103 → Review preview → Print at actual size · [Open walkthrough](https://admin.newsis.lk/app/guides?task=print-parcel-documents)

### Ship a parcel

1. Open **Admin → Orders** and locate **Create shipment**.
2. Choose the fulfilment, add the carrier tracking number and link, then review the recipient.
3. Open the tracking link and check that only the dispatched items show as shipped.

Fulfilment #1 → Add tracking reference → Shipment created · [Open walkthrough](https://admin.newsis.lk/app/guides?task=ship-a-parcel)

### Mark as delivered

1. Open **Admin → Orders** and locate **Mark as delivered**.
2. Find the correct shipment and check the carrier proof of delivery before confirming.
3. Check the delivery date in the timeline.

Shipment #1 → Confirm delivery → Delivered · [Open walkthrough](https://admin.newsis.lk/app/guides?task=mark-as-delivered)

### Edit an order

1. Open **Admin → Orders** and locate **Edit order**.
2. Add or remove eligible lines, adjust quantities and inspect the new total before confirming the edit.
3. Resolve any balance difference. Check QTS Sync Record for linked ERP amendments needing review.

Order #103 → Change quantity 1 → 2 → Review new balance · [Open walkthrough](https://admin.newsis.lk/app/guides?task=edit-an-order)

### Change contact or address

1. Open **Admin → Orders** and locate **Edit email or address**.
2. Open the menu beside the email, shipping address or billing address. Verify the corrected details with the buyer.
3. Already printed labels and submitted ERP documents may need separate correction.

Order #103 → Edit shipping city → Colombo · [Open walkthrough](https://admin.newsis.lk/app/guides?task=change-contact-or-address)

### Transfer ownership

1. Open **Admin → Orders** and locate **Transfer order**.
2. Find the intended customer by email and verify the order number before starting the transfer.
3. Check the new owner after acceptance. Review the linked ERP customer separately.

Order #103 → Choose verified recipient → Review transfer status · [Open walkthrough](https://admin.newsis.lk/app/guides?task=transfer-ownership)

### Request a return

1. Open **Admin → Orders** and locate **Create return**.
2. Select lines, quantities, reasons and the return location. Check shipping and the expected refund.
3. A request alone does not put stock back on the shelf.

Order #103 · 3 items → Request 1 item → Awaiting receipt · [Open walkthrough](https://admin.newsis.lk/app/guides?task=request-a-return)

### Receive returned goods

1. Open **Admin → Orders** and locate **Receive return**.
2. Inspect the goods. Separate received units from damaged or missing units before confirming.
3. Check the linked return Delivery Note. Damaged goods need inspection before resale.

1 item expected → Inspect 1 returned item → 1 accepted unit · [Open walkthrough](https://admin.newsis.lk/app/guides?task=receive-returned-goods)

### Refund a payment

1. Open **Admin → Orders** and locate **Refund**.
2. Compare the original capture with earlier refunds. Choose the reason and amount and review the provider action once.
3. Verify the provider reference before retrying. A refund does not receive a physical return.

Captured · LKR 3,250 → Refund LKR 500 → Net paid · LKR 2,750 · [Open walkthrough](https://admin.newsis.lk/app/guides?task=refund-a-payment)

### Exchange an item

1. Open **Admin → Orders** and locate **Create exchange**.
2. Select the returned lines and the replacement variants. Review stock, shipping and the price difference.
3. Track the inbound return and outbound replacement separately. Review ERP changes.

Order #103 → Replace 5 ml with 10 ml → Review price difference · [Open walkthrough](https://admin.newsis.lk/app/guides?task=exchange-an-item)

### Handle a claim

1. Open **Admin → Orders** and locate **Create claim**.
2. Record the affected items, reason and evidence. Choose the authorised refund or replacement.
3. Check the claim timeline and any linked return. Avoid a second refund.

Damaged package → Record affected line → Check claim status · [Open walkthrough](https://admin.newsis.lk/app/guides?task=handle-a-claim)

### Cancel an order

1. Open **Admin → Orders** and locate **Cancel order**.
2. Check for existing fulfilments and payments first. Review the cancellation notice and effects before confirming.
3. Check stock release and payment status separately. Posted ERP documents can require review.

Unfulfilled order → Review cancellation → Check released stock · [Open walkthrough](https://admin.newsis.lk/app/guides?task=cancel-an-order)

### Complete an order

1. Open **Admin → Orders** and locate **Complete order**.
2. Check deliveries, pending returns and outstanding payments before closing the order.
3. Confirm the final status and retain its reference for reconciliation.

Paid and delivered → Confirm completion → Completed · [Open walkthrough](https://admin.newsis.lk/app/guides?task=complete-an-order)

### Review activity and metadata

1. Open **Admin → Orders** and locate **Timeline or metadata**.
2. Read events in order. Use the metadata menu for approved reference fields only.
3. Never replace ERP mapping keys or store payment credentials here.

Order activity → Read timeline → Verify latest event · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-activity-and-metadata)

## Draft Orders

### Review a draft order

1. Open **Admin → Draft Orders** and locate **Draft Orders**.
2. Open the draft and check the customer, delivery address, quantities and shipping charges. Verify prices and availability against ERPNext.
3. Confirm the total with the customer before converting the draft. Check for an existing order first.

Open draft → Verify items and delivery → Check total and duplicates · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-a-draft-order)

## Products

### Find a product

1. Open **Admin → Products** and locate **Products**.
2. Search by name or SKU and filter by status or sales channel. Open the matching product.
3. Check the handle, visibility and linked variant before sharing a storefront link.

Solid Nivaran → Filter by NEWSIS-037 → 5 ml variant · [Open walkthrough](https://admin.newsis.lk/app/guides?task=find-a-product)

### Add products

1. Open **Admin → Products → Create**. The authorised Storefront administrator can work entirely in Medusa. Staff using their own ERPNext permissions still select **Connect to ERPNext** and keep that window open.
2. Enter the product name, a unique lowercase handle, item group, description and public photo. Use **Add size** for each additional pack. Each size needs a unique SKU and a positive RETAIL price in LKR per piece.
3. Select **Save product** once. When **Syncing in the background** appears you can leave the page. Refreshing it checks the same request. ERPNext confirms the save first, then eligible sizes publish automatically. If the result is unclear, check the item in ERPNext before retrying. Record stock separately in ERPNext.
4. You can also create website templates with a handle and Size variants directly in ERPNext. Use ERPNext for bulk imports.

Item template → Add Size · 5 ml → Check unique SKU · [Open walkthrough](https://admin.newsis.lk/app/guides?task=add-products)

### Edit product information

1. Open **Admin → Products**, choose the linked product and select **Edit**. The authorised administrator sees the current ERPNext details automatically.
2. Update the title, image, group, description or prices. Manage benefits, ingredients, usage and individual variant photos in ERPNext.
3. Select **Save product**. If someone changed the item, copy your edits before choosing **Reload product details**, then review the latest values and reapply your edits. Verify the storefront after sync.

Item template → Update usage details → Verify storefront copy · [Open walkthrough](https://admin.newsis.lk/app/guides?task=edit-product-information)

### Manage media and variant images

1. In ERPNext Desk search for **Image**.
2. Upload the new public image with a fresh URL on the product or its size variant.
3. Check the gallery, thumbnail and selected size on the storefront.

Item image → Select public image → Check thumbnail · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-media-and-variant-images)

### Manage variants and options

1. Open **Admin → Products** and locate **Variants**.
2. Compare the Size value, SKU, inventory link and image. Create or correct sizes on the ERPNext template.
3. Each size needs one unique SKU. Never rename a linked code in just one system.

Size attribute → Choose 5 ml → NEWSIS-037 · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-variants-and-options)

### Set a selling price

1. In ERPNext Desk search for **Item Price**.
2. Use the RETAIL selling list, LKR and Nos. Check the validity dates and avoid conflicting rates.
3. Compare the displayed amount after sync. A missing price can prevent publication.

Item Price → RETAIL · LKR · Nos → Check effective date · [Open walkthrough](https://admin.newsis.lk/app/guides?task=set-a-selling-price)

### Check publication and channels

1. Open **Admin → Products** and locate **Sales channels**.
2. Inspect the status, handle, organisation, shipping profile and assigned channel. Manage source availability in ERPNext.
3. Confirm the correct product is visible on the intended storefront.

Product status → Check online channel → Published · [Open walkthrough](https://admin.newsis.lk/app/guides?task=check-publication-and-channels)

### Check stock and shipping attributes

1. Open **Admin → Products** and locate **Variant details**.
2. Inspect dimensions, stock tracking and linked inventory items for the selected pack.
3. Leave inventory management enabled. Resolve incorrect physical data at its source.

Variant details → Check linked units → 1 unit per sale · [Open walkthrough](https://admin.newsis.lk/app/guides?task=check-stock-and-shipping-attributes)

### Export product data

1. Open **Admin → Products** and locate **Export**.
2. Filter products first, then select the fields and start the export.
3. Check SKUs and the number of sizes against ERPNext before using the file.

Product list → Filter by collection → Check SKU column · [Open walkthrough](https://admin.newsis.lk/app/guides?task=export-product-data)

### Retire a product safely

1. In ERPNext Desk search for **Disabled**.
2. Check open orders and outstanding reservations. Disable the approved item in ERPNext instead of deleting it.
3. Verify availability after sync. Preserve its historical SKU and links.

ERPNext Item → Review disabled status → Verify availability · [Open walkthrough](https://admin.newsis.lk/app/guides?task=retire-a-product-safely)

## Collections

### Organise a collection

1. Open **Admin → Collections** and locate **Create collection**.
2. Give the collection a clear title and unique handle. Use its product menu to review membership.
3. Check the assigned products. Coordinate changes to ERP-managed links before publishing.

New collection → Add two products → 2 members · [Open walkthrough](https://admin.newsis.lk/app/guides?task=organise-a-collection)

### Rename or remove a collection

1. Open **Admin → Collections** and locate **Collection menu**.
2. Review the title, handle and dependent storefront links before editing or deleting.
3. Check navigation and any campaign links after the change.

Collection details → Review handle → Check navigation · [Open walkthrough](https://admin.newsis.lk/app/guides?task=rename-or-remove-a-collection)

## Categories

### Review category membership

1. Open **Admin → Categories** and locate **Categories**.
2. Open a category and check its status, handle and products. Correct the mapped Item Group in ERPNext.
3. Verify the category matches the ERP group after the next sync.

Product category → Compare Item Group → Matching products · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-category-membership)

### Organise a category tree

1. Open **Admin → Categories** and locate **Organise**.
2. Inspect the parent and sibling order before requesting a hierarchy change. Managed categories are protected.
3. Check the storefront breadcrumb and product count after an approved change.

Category tree → Review parent → Check breadcrumb · [Open walkthrough](https://admin.newsis.lk/app/guides?task=organise-a-category-tree)

## Product options

### Inspect options and values

1. Open **Admin → Product options** and locate **Option details**.
2. Open the option, inspect values and metadata and compare against the ERPNext Size attribute.
3. Check existing variants before changing shared values. Use ERPNext for synchronised sizes.

Size option → Review 5 ml and 10 ml → Check linked variants · [Open walkthrough](https://admin.newsis.lk/app/guides?task=inspect-options-and-values)

## Inventory

### Read stock availability

1. Open **Admin → Inventory** and locate **Location levels**.
2. Find the SKU and inspect stocked, reserved and available quantities at FINISHED GOODS STORES - NCH.
3. A unit reserved by an order is unavailable for another checkout.

12 stocked → 3 reserved → 9 available · [Open walkthrough](https://admin.newsis.lk/app/guides?task=read-stock-availability)

### Receive or correct stock

1. In ERPNext Desk search for **Stock**.
2. Use an approved receipt or Stock Reconciliation with the correct warehouse and physical count.
3. Verify available stock after sync. Do not adjust both systems.

10 on hand → Receive 2 units → 12 on hand · [Open walkthrough](https://admin.newsis.lk/app/guides?task=receive-or-correct-stock)

### Check inventory links

1. Open **Admin → Inventory** and locate **Inventory item**.
2. Inspect linked variants, required quantity, attributes and location levels.
3. Each online size should point to its matching inventory SKU with one unit per sale.

NEWSIS-037 → Inspect inventory link → Matching SKU · [Open walkthrough](https://admin.newsis.lk/app/guides?task=check-inventory-links)

### Export inventory

1. Open **Admin → Inventory** and locate **Export**.
2. Filter by item or location, then download the required fields.
3. Compare the same warehouse and timestamp with ERPNext before investigating differences.

One location → Select stock fields → Check timestamp · [Open walkthrough](https://admin.newsis.lk/app/guides?task=export-inventory)

## Reservations

### Trace a reservation

1. Open **Admin → Reservations** and locate **Reservation details**.
2. Open the reservation and check its order line, location and quantity.
3. Check order fulfilments and cancellations before treating reserved stock as missing.

3 units reserved → Open linked order → Check line quantity · [Open walkthrough](https://admin.newsis.lk/app/guides?task=trace-a-reservation)

### Create or release a manual hold

1. Open **Admin → Reservations** and locate **Reservation menu**.
2. For an approved manual hold, select the item, location and quantity. Use Edit or Delete only on that manual record.
3. Never duplicate a checkout hold. Confirm availability after release.

Manual reservation → Release 1 unit → 1 more available · [Open walkthrough](https://admin.newsis.lk/app/guides?task=create-or-release-a-manual-hold)

## Customers

### Find or create a customer

1. Open **Admin → Customers** and locate **Customers**.
2. Search by email before creating an account. Check the name, phone number and existing orders.
3. Use one verified identity. Conflicting ERP contacts need manual review.

Customer search → Find by email → One verified profile · [Open walkthrough](https://admin.newsis.lk/app/guides?task=find-or-create-a-customer)

### Edit a customer profile

1. Open **Admin → Customers** and locate **Customer menu**.
2. Verify the new name, email or phone and update only the intended customer.
3. Check the saved profile and linked ERP contact. Do not merge identities by name.

Customer details → Edit phone number → Check primary contact · [Open walkthrough](https://admin.newsis.lk/app/guides?task=edit-a-customer-profile)

### Manage addresses

1. Open **Admin → Customers** and locate **Addresses**.
2. Add or edit an address, including the recipient, city and phone. Check the default shipping and billing choices.
3. Existing orders retain their own address details.

Customer addresses → Choose shipping address → Default destination · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-addresses)

### Assign groups and transfer orders

1. Open **Admin → Customers** and locate **Groups or orders**.
2. Use the customer page to review group membership or transfer an eligible order to the verified recipient.
3. Check promotion eligibility and the order owner after confirmation.

Customer groups → Select Retail → Check eligibility · [Open walkthrough](https://admin.newsis.lk/app/guides?task=assign-groups-and-transfer-orders)

### Export customers

1. Open **Admin → Customers** and locate **Export**.
2. Use filters to restrict the export. Include only the fields needed for your task.
3. Keep personal data in an approved location.

Customer list → Export filtered fields → Check recipients · [Open walkthrough](https://admin.newsis.lk/app/guides?task=export-customers)

## Customer groups

### Build a customer group

1. Open **Admin → Customer groups** and locate **Create group**.
2. Name the group and add verified customers from its detail page.
3. Check membership and any group-specific discounts before launch.

New group → Select 3 customers → 3 members · [Open walkthrough](https://admin.newsis.lk/app/guides?task=build-a-customer-group)

### Change membership

1. Open **Admin → Customer groups** and locate **Manage customers**.
2. Select only the intended customers to add or remove. Review associated price lists before deleting a group.
3. Confirm the final member count and discount eligibility.

Customer group → Remove one member → Review new count · [Open walkthrough](https://admin.newsis.lk/app/guides?task=change-membership)

## Promotions

### Create a discount

1. Open **Admin → Promotions** and locate **Create promotion**.
2. Choose the promotion type and code or automatic application. Set the value, target and eligibility rules.
3. Check a qualifying basket and a non-qualifying basket before activation.

Basket · LKR 1,000 → Apply 10% discount → LKR 900 before delivery · [Open walkthrough](https://admin.newsis.lk/app/guides?task=create-a-discount)

### Set eligibility and limits

1. Open **Admin → Promotions** and locate **Rules**.
2. Select products, customer groups or order thresholds. Check the difference between item and order discounts.
3. Review combinations, maximum uses and the actual discount shown at checkout.

Minimum · LKR 2,000 → Test LKR 1,900 → No discount · [Open walkthrough](https://admin.newsis.lk/app/guides?task=set-eligibility-and-limits)

### Schedule or stop a promotion

1. Open **Admin → Promotions** and locate **Promotion menu**.
2. Check its campaign and dates. Change the status or attach the promotion to the intended campaign.
3. Confirm expired codes no longer change the checkout total.

Active code → Review end date → Check inactive code · [Open walkthrough](https://admin.newsis.lk/app/guides?task=schedule-or-stop-a-promotion)

## Campaigns

### Plan a campaign

1. Open **Admin → Campaigns** and locate **Create campaign**.
2. Enter a unique identifier, name and the start and end times. Confirm the store time zone.
3. Check the active window before announcing the offer.

New campaign → Set start and end → Check time zone · [Open walkthrough](https://admin.newsis.lk/app/guides?task=plan-a-campaign)

### Manage budget and promotions

1. Open **Admin → Campaigns** and locate **Budget and promotions**.
2. Choose a usage or spending limit, review the currency and attach the intended promotions.
3. Compare usage with the remaining budget. Remove unintended promotions.

100 uses allowed → 25 redemptions → 75 uses left · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-budget-and-promotions)

## Price lists

### Plan special pricing

1. Open **Admin → Price lists** and locate **Create price list**.
2. Choose sale or override pricing, dates and eligible customer groups. Review the base RETAIL price first.
3. Use ERPNext for normal selling prices. Test temporary overrides with the intended customer.

Regular price → Set sale dates → Check customer group · [Open walkthrough](https://admin.newsis.lk/app/guides?task=plan-special-pricing)

### Review product overrides

1. Open **Admin → Price lists** and locate **Manage products**.
2. Check each variant, currency and quantity break. Inspect the list configuration before changing status.
3. Verify the normal price returns when the override ends.

Variant price → Compare currency → Review final total · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-product-overrides)

## Store

### Update store details

1. Open **Admin → Settings → Store** and locate **Edit store**.
2. Check the trading name, default sales channel and stock location before making a change.
3. Confirm the intended channel and location still serve online orders.

Store settings → Check default channel → Online store · [Open walkthrough](https://admin.newsis.lk/app/guides?task=update-store-details)

### Manage currencies and locales

1. Open **Admin → Settings → Store** and locate **Currencies or locales**.
2. Review the default currency and available languages. Keep LKR for Newsis and the approved English locales.
3. Check a storefront price and the selected language after saving.

Store currencies → Select LKR → Check locale · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-currencies-and-locales)

## Regions

### Set up a region

1. Open **Admin → Settings → Regions** and locate **Create region**.
2. Select the currency, selling countries and available payment providers. Review automatic tax settings.
3. Confirm Sri Lanka uses LKR and the intended payment methods.

Sri Lanka → Review provider → Check checkout · [Open walkthrough](https://admin.newsis.lk/app/guides?task=set-up-a-region)

### Move a country

1. Open **Admin → Settings → Regions** and locate **Countries**.
2. Check the source and destination region before adding or removing a country.
3. Recheck delivery options and payment methods for the affected address.

Region countries → Select destination → Check provider coverage · [Open walkthrough](https://admin.newsis.lk/app/guides?task=move-a-country)

## Tax regions

### Manage country and province rules

1. Open **Admin → Settings → Tax regions** and locate **Tax region**.
2. Choose the country and relevant province. Confirm the approved tax provider and default rate with finance.
3. Test a representative address. Orders with unmapped tax need ERP review.

Tax region → Check province → Review approved rate · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-country-and-province-rules)

### Review rates and overrides

1. Open **Admin → Settings → Tax regions** and locate **Create rate or override**.
2. Check the approved code, percentage, region and target products before editing a rule.
3. Compare the tax breakdown with the approved calculation.

Product override → Review applicable rate → Compare breakdown · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-rates-and-overrides)

## Locations and delivery

### Review a stock location

1. Open **Admin → Settings → Locations and delivery** and locate **Location details**.
2. Check the warehouse name, address, sales channels and fulfilment providers. The ERP warehouse is authoritative.
3. Verify the exact location mapping before connecting a channel.

Stock location → Review sales channel → Confirm ERP mapping · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-a-stock-location)

### Configure a service zone

1. Open **Admin → Settings → Locations and delivery** and locate **Fulfilment set**.
2. Open the relevant set and define the delivery zone. Select only the geographic areas actually served.
3. Check both a covered and an excluded address.

Delivery area → Select covered places → Test postal code · [Open walkthrough](https://admin.newsis.lk/app/guides?task=configure-a-service-zone)

### Set shipping options and prices

1. Open **Admin → Settings → Locations and delivery** and locate **Shipping options**.
2. Choose a provider, service zone, type and shipping profile. Enter the approved currency price or rules.
3. Test checkout with the matching region and product. No matching option can block delivery.

Shipping zone → Choose approved rate → Check checkout total · [Open walkthrough](https://admin.newsis.lk/app/guides?task=set-shipping-options-and-prices)

## Shipping profiles

### Match products to shipping

1. Open **Admin → Settings → Shipping profiles** and locate **Shipping profiles**.
2. Open or create a named shipping profile for products with the same delivery needs.
3. Confirm at least one matching option covers the destination.

Shipping profile → Review linked products → Check delivery option · [Open walkthrough](https://admin.newsis.lk/app/guides?task=match-products-to-shipping)

## Shipping option types

### Describe a delivery service

1. Open **Admin → Settings → Shipping option types** and locate **Shipping option types**.
2. Check the code, label and customer-facing description for each delivery speed.
3. Make sure the checkout label matches the actual carrier service.

Delivery speed → Review public label → Check service name · [Open walkthrough](https://admin.newsis.lk/app/guides?task=describe-a-delivery-service)

## Sales channels

### Manage sales channel access

1. Open **Admin → Settings → Sales channels** and locate **Sales channel**.
2. Check the channel status, products and stock location. Review the linked publishable key before changing access.
3. Confirm the expected products appear on that channel only.

Sales channel → Check linked key → Verify visible products · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-sales-channel-access)

## Return reasons

### Maintain return reasons

1. Open **Admin → Settings → Return reasons** and locate **Create reason**.
2. Choose a clear label, unique value and optional description. Keep existing reporting codes stable.
3. Verify the intended reason appears on the return form.

New reason → Wrong size → Verify return form · [Open walkthrough](https://admin.newsis.lk/app/guides?task=maintain-return-reasons)

## Refund reasons

### Maintain refund reasons

1. Open **Admin → Settings → Refund reasons** and locate **Create reason**.
2. Choose a label and code that finance can reconcile. Review existing usage before editing or removing a reason.
3. Confirm the reason is available in the refund dialog.

New reason → Duplicate payment → Verify refund form · [Open walkthrough](https://admin.newsis.lk/app/guides?task=maintain-refund-reasons)

## Product types

### Manage product types

1. Open **Admin → Settings → Product types** and locate **Product types**.
2. Search for an existing type before adding one. Review linked products before renaming or removing it.
3. Keep product type distinct from its storefront category.

Product type → Find existing type → Review product links · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-product-types)

## Product tags

### Manage tags

1. Open **Admin → Settings → Product tags** and locate **Product tags**.
2. Search for equivalent spellings before creating a tag. Check how filters use it before renaming or deleting.
3. Check the storefront filter and any dependent promotions.

Tag list → Search spelling → Check filters · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-tags)

## Property labels

### Rename a displayed field

1. Open **Admin → Settings → Property labels** and locate **Property labels**.
2. Select the entity and change only the human-readable label. Keep the technical key intact.
3. Reopen the affected table to check the label.

Display label → Edit visible text → Key stays unchanged · [Open walkthrough](https://admin.newsis.lk/app/guides?task=rename-a-displayed-field)

## Translations

### Manage translations

1. Open **Admin → Settings → Translations** and locate **Translation settings**.
2. Choose the resource and locale, edit the text and compare it with the source content.
3. Keep English US and UK available. Verify the locale preview.

English (UK) → Edit translated label → Preview selected locale · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-translations)

## My profile

### Change language or profile

1. Open **Admin → Settings → My profile** and locate **Edit profile**.
2. Open your account menu and review your name, preferred language and appearance settings.
3. Check that the correct account and English variant are active.

My profile → English (UK) → Check language · [Open walkthrough](https://admin.newsis.lk/app/guides?task=change-language-or-profile)

### Sign in or recover access

1. Open **Admin → Settings → My profile** and locate **Forgot password**.
2. Use the QTS Commerce sign-in page. Request a reset for your own account and follow the newest email link.
3. Never share the link. Return to the sign-in page and check your account.

Sign in → Request reset email → Use latest link · [Open walkthrough](https://admin.newsis.lk/app/guides?task=sign-in-or-recover-access)

### Set up two-factor authentication

1. Open **Admin → Settings → My profile** and locate **My profile · Enable**.
2. Open the authenticator section, follow the pairing instructions on your own device and confirm with the current code.
3. Check that the status is Enabled. Keep any recovery codes private.

My profile → Pair authenticator → Enabled · [Open walkthrough](https://admin.newsis.lk/app/guides?task=set-up-two-factor-authentication)

### Read notifications

1. Open **Admin → Settings → My profile** and locate **Notification bell**.
2. Open the bell in the top bar. Read the activity and follow the related record link where available.
3. Compare the timestamp with the original record before taking action.

Notifications → Select a recent update → Check the record · [Open walkthrough](https://admin.newsis.lk/app/guides?task=read-notifications)

### Save a filtered table view

1. Open **Admin → Settings → My profile** and locate **Save as new view**.
2. On a table that supports saved views, apply filters, sort and choose columns. Name the new view.
3. Reopen it and verify the filters. Updating the default affects other users.

Unfulfilled orders → Save as new view → Reopen saved view · [Open walkthrough](https://admin.newsis.lk/app/guides?task=save-a-filtered-table-view)

### Move a guide or page section

1. Open **Admin → Settings → My profile** and locate **Customize page**.
2. Use the layout controls to open the personal layout. Drag the guide by its handle to a convenient position and save.
3. Check the page after reopening it. Use Reset to default to reverse your personal changes.

Personal layout → Move guide above list → Check the new position · [Open walkthrough](https://admin.newsis.lk/app/guides?task=move-a-guide-or-page-section)

### Reorder the sidebar or top bar

1. Open **Admin → Settings → My profile** and locate **Customize layout**.
2. Choose the sidebar, settings sidebar or top bar and rearrange the available items in the personal layout.
3. Use Save for everyone only when a shared change is intended.

Personal layout → Reorder shortcuts → Verify navigation · [Open walkthrough](https://admin.newsis.lk/app/guides?task=reorder-the-sidebar-or-top-bar)

### Navigate and customise your workspace

1. Open **Admin → Settings → My profile** and locate **Search and page controls**.
2. Use the sidebar or built-in search to find a record. Check table filters, column controls and saved views where available.
3. Reset filters if records seem missing. Use the layout editor where enabled to reposition guide widgets.

Order table → Filter by payment → Clear to see all · [Open walkthrough](https://admin.newsis.lk/app/guides?task=navigate-and-customise-your-workspace)

## Users and invitations

### Invite a colleague

1. Open **Admin → Settings → Users and invitations** and locate **Invite user**.
2. Confirm the work email and minimum required access. Review before sending the invitation.
3. Check the pending invitation before resending. The recipient should use the newest link.

Team member → Choose approved role → Invitation pending · [Open walkthrough](https://admin.newsis.lk/app/guides?task=invite-a-colleague)

### Manage team access

1. Open **Admin → Settings → Users and invitations** and locate **User details**.
2. Verify the exact email and assigned roles. Review ownership before removing a user or revoking an invitation.
3. Confirm another authorised administrator retains access.

User profile → Review assigned roles → Check remaining admins · [Open walkthrough](https://admin.newsis.lk/app/guides?task=manage-team-access)

## Roles

### Assign a role

1. Open **Admin → Settings → Roles** and locate **Roles**.
2. Where role controls are enabled, choose a role and review the permission list before adding users.
3. Verify access with an appropriate test account.

Role details → Select permissions → Verify allowed tasks · [Open walkthrough](https://admin.newsis.lk/app/guides?task=assign-a-role)

## Policies

### Review a permission policy

1. Open **Admin → Settings → Policies** and locate **Policies**.
2. Check the resource, action and scope of a rule before associating it with a role.
3. Test both an allowed task and an unrelated restricted task.

Policy details → Review scope → Check restricted task · [Open walkthrough](https://admin.newsis.lk/app/guides?task=review-a-permission-policy)

## Audit logs

### Investigate a change

1. Open **Admin → Settings → Audit logs** and locate **Audit logs**.
2. Where enabled, narrow the time range, actor and resource. Open the matching event to examine changes.
3. Compare its timestamp and source ID against the order timeline.

Audit log → Filter by date → Match source event · [Open walkthrough](https://admin.newsis.lk/app/guides?task=investigate-a-change)

## Publishable keys

### Connect a storefront

1. Open **Admin → Settings → Publishable keys** and locate **Publishable API keys**.
2. Create a named public key and assign only the intended sales channels. Check the storefront configuration.
3. Verify the catalogue is visible for the correct channel before revoking a previous key.

Storefront → Choose sales channels → Test catalogue · [Open walkthrough](https://admin.newsis.lk/app/guides?task=connect-a-storefront)

## Secret keys

### Rotate an integration key

1. Open **Admin → Settings → Secret keys** and locate **Secret API keys**.
2. Identify its owner and dependencies. Store a replacement in the server secret manager and verify the integration first.
3. Revoke the superseded key only after the replacement works. Never paste secret keys into the storefront.

Integration key → Verify replacement → Retire old key · [Open walkthrough](https://admin.newsis.lk/app/guides?task=rotate-an-integration-key)

## Workflows

### Inspect a failed workflow

1. Open **Admin → Settings → Workflows** and locate **Workflow execution**.
2. Filter by operation and time, then open the execution and inspect the failing step.
3. Check for existing orders, charges or refunds before retrying anything.

Execution history → Find failed step → Review original state · [Open walkthrough](https://admin.newsis.lk/app/guides?task=inspect-a-failed-workflow)

### Reconcile with ERPNext

1. In ERPNext Desk search for **QTS Sync Record**.
2. In ERPNext, filter by Needs review or Pending review. Match the order and provider event IDs with the source.
3. Finance reviews captures and refunds. Never delete sync keys to trigger a retry.

QTS Sync Record → Filter Pending review → Match provider event · [Open walkthrough](https://admin.newsis.lk/app/guides?task=reconcile-with-erpnext)

## Search indexes

### Troubleshoot missing results

1. Open **Admin → Settings → Search indexes** and locate **Search indexes**.
2. Check user access, filters and record status first. Inspect the index status before requesting a rebuild.
3. After indexing finishes, search again by an exact SKU or order number.

Missing SKU → Check index status → Search exact code · [Open walkthrough](https://admin.newsis.lk/app/guides?task=troubleshoot-missing-results)

---

[← Previous · Staff portal and external ERPNext departments](23-staff-portal/README.md) | [Back to User Guide](README.md) | [Next · Glossary →](glossary.md)

[Back to Release Notes](../README.md) · [Feature index](feature-index.md) · [Glossary](glossary.md)
