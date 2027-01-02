export type Area = {
  section: string
  path: string
  name: string
  tasks: [title: string, control: string, instruction: string, check: string, example: string[]][]
}

export const areas: Area[] = [
  {
    section: "Orders", path: "/orders", name: "Orders",
    tasks: [
      ["Find an order","Search or filter","Use the order number, email or date range. Combine status filters to narrow the list.","Match the customer and total before opening the order.",["Order #103","Search for 103","One matching order"]],
      ["Export orders","Export","Filter the orders and select the fields your report needs. Start the export.","Check the date range and keep the downloaded file private.",["Order list","Date range · This week","Check the exported rows"]],
      ["Check payment status","Payment","Open the order and compare authorised, captured and refunded amounts with its timeline.","An authorisation alone does not mean money was received.",["Order #103","Authorised · LKR 3,250","Awaiting capture"]],
      ["Capture a payment","Capture payment","Check the provider and outstanding authorisation. Enter the amount once and review the confirmation.","Look for the capture in the timeline before retrying. Finance reviews the ERP record.",["Order #103","Capture · LKR 3,250","Captured · LKR 3,250"]],
      ["Allocate stock","Allocate items","Choose the outstanding lines, quantities and fulfilment location.","Check the reservation against the correct warehouse. Do not reserve it again in ERPNext.",["Order #103","Select 2 available units","2 units reserved"]],
      ["Fulfil an order","Create fulfilment","Select the items ready to pack, their quantities and a location with available stock. Review the notification choice.","Only packed items should be fulfilled. Check the linked ERPNext Delivery Note before recording anything manually.",["Order #103 · 3 items","Pack 2 items","1 still to fulfil"]],
      ["Print parcel documents","Order documents","Open the order. Choose Print Shipping Label for the outside, Print Delivery Challan for the contents or Print Invoice for the full purchase. Check the shipment and dispatch date, then print or download the PDF.","Verify COD with the buyer before printing. Collect only on the first parcel of the first shipment. Printing never captures payment or submits an ERP invoice.",["Order #103","Review preview","Print at actual size"]],
      ["Ship a parcel","Create shipment","Choose the fulfilment, add the carrier tracking number and link, then review the recipient.","Open the tracking link and check that only the dispatched items show as shipped.",["Fulfilment #1","Add tracking reference","Shipment created"]],
      ["Mark as delivered","Mark as delivered","Find the correct shipment and check the carrier proof of delivery before confirming.","Check the delivery date in the timeline.",["Shipment #1","Confirm delivery","Delivered"]],
      ["Edit an order","Edit order","Add or remove eligible lines, adjust quantities and inspect the new total before confirming the edit.","Resolve any balance difference. Check QTS Sync Record for linked ERP amendments needing review.",["Order #103","Change quantity 1 → 2","Review new balance"]],
      ["Change contact or address","Edit email or address","Open the menu beside the email, shipping address or billing address. Verify the corrected details with the buyer.","Already printed labels and submitted ERP documents may need separate correction.",["Order #103","Edit shipping city","Colombo"]],
      ["Transfer ownership","Transfer order","Find the intended customer by email and verify the order number before starting the transfer.","Check the new owner after acceptance. Review the linked ERP customer separately.",["Order #103","Choose verified recipient","Review transfer status"]],
      ["Request a return","Create return","Select lines, quantities, reasons and the return location. Check shipping and the expected refund.","A request alone does not put stock back on the shelf.",["Order #103 · 3 items","Request 1 item","Awaiting receipt"]],
      ["Receive returned goods","Receive return","Inspect the goods. Separate received units from damaged or missing units before confirming.","Check the linked return Delivery Note. Damaged goods need inspection before resale.",["1 item expected","Inspect 1 returned item","1 accepted unit"]],
      ["Refund a payment","Refund","Compare the original capture with earlier refunds. Choose the reason and amount and review the provider action once.","Verify the provider reference before retrying. A refund does not receive a physical return.",["Captured · LKR 3,250","Refund LKR 500","Net paid · LKR 2,750"]],
      ["Exchange an item","Create exchange","Select the returned lines and the replacement variants. Review stock, shipping and the price difference.","Track the inbound return and outbound replacement separately. Review ERP changes.",["Order #103","Replace 5 ml with 10 ml","Review price difference"]],
      ["Handle a claim","Create claim","Record the affected items, reason and evidence. Choose the authorised refund or replacement.","Check the claim timeline and any linked return. Avoid a second refund.",["Damaged package","Record affected line","Check claim status"]],
      ["Cancel an order","Cancel order","Check for existing fulfilments and payments first. Review the cancellation notice and effects before confirming.","Check stock release and payment status separately. Posted ERP documents can require review.",["Unfulfilled order","Review cancellation","Check released stock"]],
      ["Complete an order","Complete order","Check deliveries, pending returns and outstanding payments before closing the order.","Confirm the final status and retain its reference for reconciliation.",["Paid and delivered","Confirm completion","Completed"]],
      ["Review activity and metadata","Timeline or metadata","Read events in order. Use the metadata menu for approved reference fields only.","Never replace ERP mapping keys or store payment credentials here.",["Order activity","Read timeline","Verify latest event"]],
    ],
  },
  {
    section: "Orders", path: "/draft-orders", name: "Draft Orders",
    tasks: [
      ["Review a draft order","Draft Orders","Open the draft and check the customer, delivery address, quantities and shipping charges. Verify prices and availability against ERPNext.","Confirm the total with the customer before converting the draft. Check for an existing order first.",["Open draft","Verify items and delivery","Check total and duplicates"]],
    ],
  },
  {
    section: "Catalogue", path: "/products", name: "Products",
    tasks: [
      ["Find a product","Products","Search by name or SKU and filter by status or sales channel. Open the matching product.","Check the handle, visibility and linked variant before sharing a storefront link.",["Solid Nivaran","Filter by NEWSIS-037","5 ml variant"]],
      ["Add products","Products · Create","Add a public image, unique handle, Size, SKU and RETAIL price per piece.","Select Save product once. Sync continues in the background for the authorised administrator.",["Item template","Add Size · 5 ml","Check unique SKU"]],
      ["Edit product information","ERPNext · Item template","Use Edit in Products to load current details and prices. Manage benefits, ingredients and usage in ERPNext.","Check the published description after sync. QTS catalogue writes are restricted.",["Item template","Update usage details","Verify storefront copy"]],
      ["Manage media and variant images","ERPNext · Image","Upload the new public image with a fresh URL on the product or its size variant.","Check the gallery, thumbnail and selected size on the storefront.",["Item image","Select public image","Check thumbnail"]],
      ["Manage variants and options","Variants","Compare the Size value, SKU, inventory link and image. Create or correct sizes on the ERPNext template.","Each size needs one unique SKU. Never rename a linked code in just one system.",["Size attribute","Choose 5 ml","NEWSIS-037"]],
      ["Set a selling price","ERPNext · Item Price","Use the RETAIL selling list, LKR and Nos. Check the validity dates and avoid conflicting rates.","Compare the displayed amount after sync. A missing price can prevent publication.",["Item Price","RETAIL · LKR · Nos","Check effective date"]],
      ["Check publication and channels","Sales channels","Inspect the status, handle, organisation, shipping profile and assigned channel. Manage source availability in ERPNext.","Confirm the correct product is visible on the intended storefront.",["Product status","Check online channel","Published"]],
      ["Check stock and shipping attributes","Variant details","Inspect dimensions, stock tracking and linked inventory items for the selected pack.","Leave inventory management enabled. Resolve incorrect physical data at its source.",["Variant details","Check linked units","1 unit per sale"]],
      ["Export product data","Export","Filter products first, then select the fields and start the export.","Check SKUs and the number of sizes against ERPNext before using the file.",["Product list","Filter by collection","Check SKU column"]],
      ["Retire a product safely","ERPNext · Disabled","Check open orders and outstanding reservations. Disable the approved item in ERPNext instead of deleting it.","Verify availability after sync. Preserve its historical SKU and links.",["ERPNext Item","Review disabled status","Verify availability"]],
    ],
  },
  {
    section: "Catalogue", path: "/collections", name: "Collections",
    tasks: [
      ["Organise a collection","Create collection","Give the collection a clear title and unique handle. Use its product menu to review membership.","Check the assigned products. Coordinate changes to ERP-managed links before publishing.",["New collection","Add two products","2 members"]],
      ["Rename or remove a collection","Collection menu","Review the title, handle and dependent storefront links before editing or deleting.","Check navigation and any campaign links after the change.",["Collection details","Review handle","Check navigation"]],
    ],
  },
  {
    section: "Catalogue", path: "/categories", name: "Categories",
    tasks: [
      ["Review category membership","Categories","Open a category and check its status, handle and products. Correct the mapped Item Group in ERPNext.","Verify the category matches the ERP group after the next sync.",["Product category","Compare Item Group","Matching products"]],
      ["Organise a category tree","Organise","Inspect the parent and sibling order before requesting a hierarchy change. Managed categories are protected.","Check the storefront breadcrumb and product count after an approved change.",["Category tree","Review parent","Check breadcrumb"]],
    ],
  },
  {
    section: "Catalogue", path: "/product-options", name: "Product options",
    tasks: [
      ["Inspect options and values","Option details","Open the option, inspect values and metadata and compare against the ERPNext Size attribute.","Check existing variants before changing shared values. Use ERPNext for synchronised sizes.",["Size option","Review 5 ml and 10 ml","Check linked variants"]],
    ],
  },
  {
    section: "Inventory", path: "/inventory", name: "Inventory",
    tasks: [
      ["Read stock availability","Location levels","Find the SKU and inspect stocked, reserved and available quantities at FINISHED GOODS STORES - NCH.","A unit reserved by an order is unavailable for another checkout.",["12 stocked","3 reserved","9 available"]],
      ["Receive or correct stock","ERPNext · Stock","Use an approved receipt or Stock Reconciliation with the correct warehouse and physical count.","Verify available stock after sync. Do not adjust both systems.",["10 on hand","Receive 2 units","12 on hand"]],
      ["Check inventory links","Inventory item","Inspect linked variants, required quantity, attributes and location levels.","Each online size should point to its matching inventory SKU with one unit per sale.",["NEWSIS-037","Inspect inventory link","Matching SKU"]],
      ["Export inventory","Export","Filter by item or location, then download the required fields.","Compare the same warehouse and timestamp with ERPNext before investigating differences.",["One location","Select stock fields","Check timestamp"]],
    ],
  },
  {
    section: "Inventory", path: "/reservations", name: "Reservations",
    tasks: [
      ["Trace a reservation","Reservation details","Open the reservation and check its order line, location and quantity.","Check order fulfilments and cancellations before treating reserved stock as missing.",["3 units reserved","Open linked order","Check line quantity"]],
      ["Create or release a manual hold","Reservation menu","For an approved manual hold, select the item, location and quantity. Use Edit or Delete only on that manual record.","Never duplicate a checkout hold. Confirm availability after release.",["Manual reservation","Release 1 unit","1 more available"]],
    ],
  },
  {
    section: "Customers", path: "/customers", name: "Customers",
    tasks: [
      ["Find or create a customer","Customers","Search by email before creating an account. Check the name, phone number and existing orders.","Use one verified identity. Conflicting ERP contacts need manual review.",["Customer search","Find by email","One verified profile"]],
      ["Edit a customer profile","Customer menu","Verify the new name, email or phone and update only the intended customer.","Check the saved profile and linked ERP contact. Do not merge identities by name.",["Customer details","Edit phone number","Check primary contact"]],
      ["Manage addresses","Addresses","Add or edit an address, including the recipient, city and phone. Check the default shipping and billing choices.","Existing orders retain their own address details.",["Customer addresses","Choose shipping address","Default destination"]],
      ["Assign groups and transfer orders","Groups or orders","Use the customer page to review group membership or transfer an eligible order to the verified recipient.","Check promotion eligibility and the order owner after confirmation.",["Customer groups","Select Retail","Check eligibility"]],
      ["Export customers","Export","Use filters to restrict the export. Include only the fields needed for your task.","Keep personal data in an approved location.",["Customer list","Export filtered fields","Check recipients"]],
    ],
  },
  {
    section: "Customers", path: "/customer-groups", name: "Customer groups",
    tasks: [
      ["Build a customer group","Create group","Name the group and add verified customers from its detail page.","Check membership and any group-specific discounts before launch.",["New group","Select 3 customers","3 members"]],
      ["Change membership","Manage customers","Select only the intended customers to add or remove. Review associated price lists before deleting a group.","Confirm the final member count and discount eligibility.",["Customer group","Remove one member","Review new count"]],
    ],
  },
  {
    section: "Marketing", path: "/promotions", name: "Promotions",
    tasks: [
      ["Create a discount","Create promotion","Choose the promotion type and code or automatic application. Set the value, target and eligibility rules.","Check a qualifying basket and a non-qualifying basket before activation.",["Basket · LKR 1,000","Apply 10% discount","LKR 900 before delivery"]],
      ["Set eligibility and limits","Rules","Select products, customer groups or order thresholds. Check the difference between item and order discounts.","Review combinations, maximum uses and the actual discount shown at checkout.",["Minimum · LKR 2,000","Test LKR 1,900","No discount"]],
      ["Schedule or stop a promotion","Promotion menu","Check its campaign and dates. Change the status or attach the promotion to the intended campaign.","Confirm expired codes no longer change the checkout total.",["Active code","Review end date","Check inactive code"]],
    ],
  },
  {
    section: "Marketing", path: "/campaigns", name: "Campaigns",
    tasks: [
      ["Plan a campaign","Create campaign","Enter a unique identifier, name and the start and end times. Confirm the store time zone.","Check the active window before announcing the offer.",["New campaign","Set start and end","Check time zone"]],
      ["Manage budget and promotions","Budget and promotions","Choose a usage or spending limit, review the currency and attach the intended promotions.","Compare usage with the remaining budget. Remove unintended promotions.",["100 uses allowed","25 redemptions","75 uses left"]],
    ],
  },
  {
    section: "Price lists", path: "/price-lists", name: "Price lists",
    tasks: [
      ["Plan special pricing","Create price list","Choose sale or override pricing, dates and eligible customer groups. Review the base RETAIL price first.","Use ERPNext for normal selling prices. Test temporary overrides with the intended customer.",["Regular price","Set sale dates","Check customer group"]],
      ["Review product overrides","Manage products","Check each variant, currency and quantity break. Inspect the list configuration before changing status.","Verify the normal price returns when the override ends.",["Variant price","Compare currency","Review final total"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/store", name: "Store",
    tasks: [
      ["Update store details","Edit store","Check the trading name, default sales channel and stock location before making a change.","Confirm the intended channel and location still serve online orders.",["Store settings","Check default channel","Online store"]],
      ["Manage currencies and locales","Currencies or locales","Review the default currency and available languages. Keep LKR for Newsis and the approved English locales.","Check a storefront price and the selected language after saving.",["Store currencies","Select LKR","Check locale"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/regions", name: "Regions",
    tasks: [
      ["Set up a region","Create region","Select the currency, selling countries and available payment providers. Review automatic tax settings.","Confirm Sri Lanka uses LKR and the intended payment methods.",["Sri Lanka","Review provider","Check checkout"]],
      ["Move a country","Countries","Check the source and destination region before adding or removing a country.","Recheck delivery options and payment methods for the affected address.",["Region countries","Select destination","Check provider coverage"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/tax-regions", name: "Tax regions",
    tasks: [
      ["Manage country and province rules","Tax region","Choose the country and relevant province. Confirm the approved tax provider and default rate with finance.","Test a representative address. Orders with unmapped tax need ERP review.",["Tax region","Check province","Review approved rate"]],
      ["Review rates and overrides","Create rate or override","Check the approved code, percentage, region and target products before editing a rule.","Compare the tax breakdown with the approved calculation.",["Product override","Review applicable rate","Compare breakdown"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/locations", name: "Locations and delivery",
    tasks: [
      ["Review a stock location","Location details","Check the warehouse name, address, sales channels and fulfilment providers. The ERP warehouse is authoritative.","Verify the exact location mapping before connecting a channel.",["Stock location","Review sales channel","Confirm ERP mapping"]],
      ["Configure a service zone","Fulfilment set","Open the relevant set and define the delivery zone. Select only the geographic areas actually served.","Check both a covered and an excluded address.",["Delivery area","Select covered places","Test postal code"]],
      ["Set shipping options and prices","Shipping options","Choose a provider, service zone, type and shipping profile. Enter the approved currency price or rules.","Test checkout with the matching region and product. No matching option can block delivery.",["Shipping zone","Choose approved rate","Check checkout total"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/locations/shipping-profiles", name: "Shipping profiles",
    tasks: [
      ["Match products to shipping","Shipping profiles","Open or create a named shipping profile for products with the same delivery needs.","Confirm at least one matching option covers the destination.",["Shipping profile","Review linked products","Check delivery option"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/locations/shipping-option-types", name: "Shipping option types",
    tasks: [
      ["Describe a delivery service","Shipping option types","Check the code, label and customer-facing description for each delivery speed.","Make sure the checkout label matches the actual carrier service.",["Delivery speed","Review public label","Check service name"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/sales-channels", name: "Sales channels",
    tasks: [
      ["Manage sales channel access","Sales channel","Check the channel status, products and stock location. Review the linked publishable key before changing access.","Confirm the expected products appear on that channel only.",["Sales channel","Check linked key","Verify visible products"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/return-reasons", name: "Return reasons",
    tasks: [
      ["Maintain return reasons","Create reason","Choose a clear label, unique value and optional description. Keep existing reporting codes stable.","Verify the intended reason appears on the return form.",["New reason","Wrong size","Verify return form"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/refund-reasons", name: "Refund reasons",
    tasks: [
      ["Maintain refund reasons","Create reason","Choose a label and code that finance can reconcile. Review existing usage before editing or removing a reason.","Confirm the reason is available in the refund dialog.",["New reason","Duplicate payment","Verify refund form"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/product-types", name: "Product types",
    tasks: [
      ["Manage product types","Product types","Search for an existing type before adding one. Review linked products before renaming or removing it.","Keep product type distinct from its storefront category.",["Product type","Find existing type","Review product links"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/product-tags", name: "Product tags",
    tasks: [
      ["Manage tags","Product tags","Search for equivalent spellings before creating a tag. Check how filters use it before renaming or deleting.","Check the storefront filter and any dependent promotions.",["Tag list","Search spelling","Check filters"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/property-labels", name: "Property labels",
    tasks: [
      ["Rename a displayed field","Property labels","Select the entity and change only the human-readable label. Keep the technical key intact.","Reopen the affected table to check the label.",["Display label","Edit visible text","Key stays unchanged"]],
    ],
  },
  {
    section: "Store setup", path: "/settings/translations", name: "Translations",
    tasks: [
      ["Manage translations","Translation settings","Choose the resource and locale, edit the text and compare it with the source content.","Keep English US and UK available. Verify the locale preview.",["English (UK)","Edit translated label","Preview selected locale"]],
    ],
  },
  {
    section: "Team & access", path: "/settings/profile", name: "My profile",
    tasks: [
      ["Change language or profile","Edit profile","Open your account menu and review your name, preferred language and appearance settings.","Check that the correct account and English variant are active.",["My profile","English (UK)","Check language"]],
      ["Sign in or recover access","Forgot password","Use the QTS Commerce sign-in page. Request a reset for your own account and follow the newest email link.","Never share the link. Return to the sign-in page and check your account.",["Sign in","Request reset email","Use latest link"]],
      ["Set up two-factor authentication","My profile · Enable","Open the authenticator section, follow the pairing instructions on your own device and confirm with the current code.","Check that the status is Enabled. Keep any recovery codes private.",["My profile","Pair authenticator","Enabled"]],
      ["Read notifications","Notification bell","Open the bell in the top bar. Read the activity and follow the related record link where available.","Compare the timestamp with the original record before taking action.",["Notifications","Select a recent update","Check the record"]],
      ["Save a filtered table view","Save as new view","On a table that supports saved views, apply filters, sort and choose columns. Name the new view.","Reopen it and verify the filters. Updating the default affects other users.",["Unfulfilled orders","Save as new view","Reopen saved view"]],
      ["Move a guide or page section","Customize page","Use the layout controls to open the personal layout. Drag the guide by its handle to a convenient position and save.","Check the page after reopening it. Use Reset to default to reverse your personal changes.",["Personal layout","Move guide above list","Check the new position"]],
      ["Reorder the sidebar or top bar","Customize layout","Choose the sidebar, settings sidebar or top bar and rearrange the available items in the personal layout.","Use Save for everyone only when a shared change is intended.",["Personal layout","Reorder shortcuts","Verify navigation"]],
      ["Navigate and customise your workspace","Search and page controls","Use the sidebar or built-in search to find a record. Check table filters, column controls and saved views where available.","Reset filters if records seem missing. Use the layout editor where enabled to reposition guide widgets.",["Order table","Filter by payment","Clear to see all"]],
    ],
  },
  {
    section: "Team & access", path: "/settings/users", name: "Users and invitations",
    tasks: [
      ["Invite a colleague","Invite user","Confirm the work email and minimum required access. Review before sending the invitation.","Check the pending invitation before resending. The recipient should use the newest link.",["Team member","Choose approved role","Invitation pending"]],
      ["Manage team access","User details","Verify the exact email and assigned roles. Review ownership before removing a user or revoking an invitation.","Confirm another authorised administrator retains access.",["User profile","Review assigned roles","Check remaining admins"]],
    ],
  },
  {
    section: "Team & access", path: "/settings/roles", name: "Roles",
    tasks: [
      ["Assign a role","Roles","Where role controls are enabled, choose a role and review the permission list before adding users.","Verify access with an appropriate test account.",["Role details","Select permissions","Verify allowed tasks"]],
    ],
  },
  {
    section: "Team & access", path: "/settings/policies", name: "Policies",
    tasks: [
      ["Review a permission policy","Policies","Check the resource, action and scope of a rule before associating it with a role.","Test both an allowed task and an unrelated restricted task.",["Policy details","Review scope","Check restricted task"]],
    ],
  },
  {
    section: "Team & access", path: "/settings/audit-logs", name: "Audit logs",
    tasks: [
      ["Investigate a change","Audit logs","Where enabled, narrow the time range, actor and resource. Open the matching event to examine changes.","Compare its timestamp and source ID against the order timeline.",["Audit log","Filter by date","Match source event"]],
    ],
  },
  {
    section: "Integrations", path: "/settings/publishable-api-keys", name: "Publishable keys",
    tasks: [
      ["Connect a storefront","Publishable API keys","Create a named public key and assign only the intended sales channels. Check the storefront configuration.","Verify the catalogue is visible for the correct channel before revoking a previous key.",["Storefront","Choose sales channels","Test catalogue"]],
    ],
  },
  {
    section: "Integrations", path: "/settings/secret-api-keys", name: "Secret keys",
    tasks: [
      ["Rotate an integration key","Secret API keys","Identify its owner and dependencies. Store a replacement in the server secret manager and verify the integration first.","Revoke the superseded key only after the replacement works. Never paste secret keys into the storefront.",["Integration key","Verify replacement","Retire old key"]],
    ],
  },
  {
    section: "Integrations", path: "/settings/workflows", name: "Workflows",
    tasks: [
      ["Inspect a failed workflow","Workflow execution","Filter by operation and time, then open the execution and inspect the failing step.","Check for existing orders, charges or refunds before retrying anything.",["Execution history","Find failed step","Review original state"]],
      ["Reconcile with ERPNext","QTS Sync Record","In ERPNext, filter by Needs review or Pending review. Match the order and provider event IDs with the source.","Finance reviews captures and refunds. Never delete sync keys to trigger a retry.",["QTS Sync Record","Filter Pending review","Match provider event"]],
    ],
  },
  {
    section: "Integrations", path: "/settings/search", name: "Search indexes",
    tasks: [
      ["Troubleshoot missing results","Search indexes","Check user access, filters and record status first. Inspect the index status before requesting a rebuild.","After indexing finishes, search again by an exact SKU or order number.",["Missing SKU","Check index status","Search exact code"]],
    ],
  },
]

const buildLessons = (topics: Area[]) => topics.flatMap(area =>
  area.tasks.map(([title, control, instruction, check, example]) => ({
    area, title, control, instruction, check, example,
    key: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""),
  }))
)
export const lessons = buildLessons(areas)
export type Lesson = (typeof lessons)[number]
export const sections = Array.from(new Set(areas.map(area => area.section)))

// Storefront is one custom page with its own area selector, separate from the native page widgets.
function storefront(section: string, area: string, ...tasks: Area["tasks"]): Area {
  return { section, path: "/storefront?area=" + area, name: "Storefront", tasks }
}

export const storefrontLessons = buildLessons([
  storefront("Planning", "overview",
    ["Check what is live","Overview","Check your role and revision. Compare Active and Scheduled in the Campaign calendar, then look for Unpublished changes.","Save draft keeps the whole draft for your team. A marketing manager or administrator can publish it.",["Campaign calendar","Active · Scheduled","Review draft"]],
  ),
  storefront("Homepage", "media",
    ["Upload a video and choose a poster","Media Library","Choose files and upload an MP4 or WebM up to 20 MiB and two minutes. Open the video, pause on a clear frame and choose Use current frame as poster.","Save changes. In Hero Banners, choose the video and use its poster. Check the still image with motion off.",["Choose files","Pause on a clear frame","Save changes"]],
  ),
  storefront("Homepage", "heroes",
    ["Change a homepage banner","Hero Banners","Open a banner or choose New hero banner. Set desktop and mobile media, Alternative text, Title and Destination. Remove both videos to switch to still images.","Enable the banner. Use Apply & preview to check the crop and button on Mobile and Desktop, then Save draft.",["Banner media","Apply & preview","Save draft"]],
  ),
  storefront("Homepage", "sections",
    ["Reorder homepage sections","Homepage Sections","Clear search and choose Current. Drag the grip or choose Move up or Move down from the row menu. Check Priority when items appear out of order.","Save draft. Check the order on Desktop and Mobile. For a missing section, check Enabled, its dates and Show on mobile.",["Current","Move up","Check mobile order"]],
  ),
  storefront("Promotions", "offers",
    ["Create a promotional offer","Promotional Offers","Choose New promotional offer. Set the copy and Display locations. For a discount, find and link a promotion or use Create promotion. Create and link creates Medusa records immediately.","Check the copied dates and targets. Test eligible and ineligible baskets in a test store. Artwork alone gives no discount.",["New promotional offer","Link a promotion","Check basket totals"]],
  ),
  storefront("Promotions", "flash",
    ["Schedule a flash sale","Flash Sales","Choose New flash sale. Link a percentage or fixed item discount for selected products or categories. Check Start and End against the promotion in Colombo time.","Preview before, during and at the end. Enable the sale and publish the draft before it starts. A saved draft cannot start a sale.",["New flash sale","Start 09:00 · End 12:00","Check at 12:00"]],
  ),
  storefront("Promotions", "announcements",
    ["Publish an announcement","Announcement Bar","Choose New announcement. Enter the message, select Audience, Display locations and devices. Set End for a countdown and choose how long dismissal lasts.","Enable the notice, preview and publish the full draft. Check the intended pages and audience. A displayed coupon needs a valid promotion.",["New announcement","Audience · Guests","Check as a guest"]],
  ),
  storefront("Promotions", "social",
    ["Post a promotion to Facebook and Instagram","Social Posting","Choose a published offer, review the caption, optionally paste a public https image or video URL, keep Facebook Page and Instagram on, then choose Post now. Instagram needs media and posts video as a Reel.","Check Recent posts for the published link or the error to fix. Posting the same offer and caption again returns the existing post instead of duplicating it.",["Published offer","Review caption","Post now"]],
  ),
  storefront("Appearance", "themes",
    ["Change theme colours","Theme & Appearance","Open a theme and edit Brand colours. Use the colour picker or six-digit hex values. Check Colour contrast and adjust any failing pairs.","Enable the theme and preview text, buttons and links. Reset design resets this draft theme. Restore original pauses custom themes.",["Brand colours","Colour contrast","Check buttons and links"]],
  ),
  storefront("Appearance", "seasonals",
    ["Plan a seasonal campaign","Seasonal Campaigns","Choose New seasonal campaign. Set its dates, Theme and Decorative effect. Link enabled items in Campaign content. Make sure their dates overlap.","Check Enable seasonal campaigns and effects. Simulate the start and end, including the return to the regular theme.",["New seasonal campaign","Campaign content","Check end time"]],
  ),
  storefront("Publishing", "preview",
    ["Preview a draft on three devices","Preview & Publishing","Select Current draft. Switch between Desktop, Tablet and Mobile. Simulate time in Colombo to check scheduled content and use Now to return.","Compare with Published content or a Scheduled publication. Switching the preview source never changes which draft you publish.",["Current draft","Mobile · Tablet","Compare with published"]],
    ["Publish now or schedule a release","Preview & Publishing","Review the whole current draft, including unsaved edits. Add a Change note. Confirm Publish now or set Publication time in Colombo and choose Schedule publication.","Check Published content or Scheduled publication. Later edits stay out of a scheduled copy. Cancel publication before replacing it.",["Review all changes","Schedule publication","Check scheduled copy"]],
    ["Return to the original storefront","Preview & Publishing","Save or discard unsaved edits. To remove all published customisations and cancel the scheduled publication, choose Unpublish and confirm.","Check Published content for the original Newsis design. Your saved draft remains available. For one earlier revision, use Activity History.",["Save draft","Unpublish","Original storefront"]],
  ),
  storefront("Publishing", "history",
    ["Restore an earlier draft","Activity History","Save or discard unsaved edits. Find the earlier revision, choose View changes and compare Draft changes. Confirm Restore draft to replace the shared draft.","Live and scheduled content stay unchanged. Check any queued publication, preview the restored draft and publish it to roll back the public site.",["View changes","Restore draft","Preview before publish"]],
  ),
])

export const forPath = (path: string) =>
  areas.filter(area => path === area.path || path.startsWith(area.path + "/"))
    .sort((a,b) => b.path.length - a.path.length)[0]

export function filterLessons(query: string, section?: string, path?: string, source = lessons) {
  const words = query.trim().toLowerCase().split(/\s+/)
  return source.filter(item => {
    if (section && item.area.section !== section) return false
    if (path && item.area.path !== path) return false
    const text = [item.title, item.area.name, item.area.section, item.control, item.instruction, item.check]
      .join(" ").toLowerCase()
    return words.every(word => text.includes(word))
  })
}
