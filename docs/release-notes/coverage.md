# Feature coverage and verification

[Release Notes](README.md) › [User Guide](user-guide/README.md) › Feature coverage and verification

## What the numbers mean

The [A–Z index](user-guide/feature-index.md) maps **151 named tasks** to instructions. It comprises 92 tasks from the Admin lesson catalogue plus 59 separately selected shop, ERP, field and operating tasks. Tasks describe user actions, not unique backend operations. Several can share a screen. The additional tasks are a curated checklist.

The tables below map **200 of 200 source entries** in eight defined sets to a guide. This measures documentation links, not the proportion of functions tested. The totals exclude framework-generated paths, third-party features, site-specific portal menu entries, individual buttons and every possible configured permission. A role-restricted or historical entry is included so readers know its boundary. Do not add route and task totals together.

| Source set | Mapped entries | Evidence in repository |
| --- | --- | --- |
| [Storefront route modules](#storefront-route-modules) | 52 | `apps/storefront/src/routes` |
| [Commerce Admin destinations](#commerce-admin-destinations) | 38 | `apps/backend/src/admin/guides/catalog.ts and routes` |
| [Staff portal areas](#staff-portal-areas) | 18 | `newsis_sidebar/newsis_sidebar/www/newsis.py` |
| [Field Sales route modules](#field-sales-route-modules) | 2 | `newsis-field-sales/src/routes` |
| [Dashboard tabs](#dashboard-tabs) | 17 | `newsis-field-sales/apps/management/Workspace.tsx` |
| [Field Sales methods](#field-sales-methods) | 30 | `newsis_field_sales/api/v1.py and expenses.py` |
| [Confidential sales methods](#confidential-sales-methods) | 8 | `newsis_field_sales/confidential.py` |
| [Field Sales document models](#field-sales-document-models) | 35 | `field_sales/doctype` |

## Evidence and limits

| Check | Scope | Remaining checks |
| --- | --- | --- |
| Local handbook preview | Desktop and phone navigation, role links, chapter links, task anchors, all six rendered diagrams | GitHub rendering and external destinations are separate checks. |
| Public storefront browser | Home, account entry, search, filters, size selection and mobile layout | No live registration, payment or order. A query-stream console error was observed during browsing. |
| Local branded Admin | Release Notes navigation, lesson search and synthetic Orders at desktop and phone sizes | Read-only preview. An inline-script policy warning was observed. Roles and write actions require site acceptance. |
| Sample and simulated Field Sales | GPS without selfie, mixed sale, invoice receipt, collections, manager attendance and blocked device. Automated tests cover offline work, damaged returns and session expiry. | No live staff data, hardware, bank settlement or SMS. |
| Source and runbook review | ERPNext, integration, mail, delivery controller, access and backup boundaries | Live ERP forms, financial posting, production release, private recovery and actual customer delivery were not exercised. |

## Other entry points

- [Shop server](user-guide/22-technical-documentation/README.md) serves built files, shared assets, the Store proxy and the route fallback. It redirects www to the apex, old product URLs to country-specific products, and gallery, tips, about, contact and products to gallery, blog, about, contact and store under `/lk`.
- [Portal](user-guide/23-staff-portal/README.md) uses `/newsis` and the selected area. My HR, partner links and the Profile fallback depend on the signed-in account. The directory lists role and document combinations.
- [Private services](user-guide/22-technical-documentation/README.md) include the bridge, order signal, checkout stock and mail relay. These are service operations. Admin guide destinations are declared training paths, not a dump of every upstream Medusa screen.
- Store paths below are router identifiers. Substitute the country and actual record identifiers. A trailing underscore on a segment is router syntax. The two root modules provide page layout.

## Documentation change policy

1. In the same change as a new route, menu, workflow, role or validation rule, update the relevant procedure, index, matrix and [changelog](CHANGELOG.md). Include availability, migration implications and known limitations. Preserve historical entries and record real version evidence.
2. Exercise the affected task with safe fixtures. Replace outdated screenshots and captions together. Keep restricted operational data outside this public tree.
3. From the repository root run `npm ci --prefix scripts/docs --ignore-scripts` and `npm run check --prefix scripts/docs`. Inspect the rendered links on a phone and desktop. CI checks the Markdown, relative references, assets, diagram syntax and enumerated source sets. External websites and live permissions need separate checks.

## Storefront route modules

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `/$countryCode/offers` | Browse active offers | [Storefront Centre](../storefront-centre.md) |
| `/` | Application shell, localisation or fallback | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/$` | Application shell, localisation or fallback | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/$countryCode` | Application shell, localisation or fallback | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/$countryCode/` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/about` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/account` | Account entry and authentication | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/account/` | Account entry and authentication | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/account/orders/` | Personal history or order confirmation | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/account/orders/$orderId` | Personal history or order confirmation | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/blog` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/cart` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/cart_/add` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/cart_/resume/$cartId` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/categories/$handle` | Browse a merchandising group | [Categories, collections and filters](user-guide/05-category-management/README.md) |
| `/$countryCode/checkout` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/collections/$handle` | Browse a merchandising group | [Categories, collections and filters](user-guide/05-category-management/README.md) |
| `/$countryCode/contact` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/faq` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/gallery` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/order/$orderId/confirmed` | Personal history or order confirmation | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/our-story` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/payments` | Available payment information | [Payments, cash and invoices](user-guide/09-payment-management/README.md) |
| `/$countryCode/privacy` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/products/$handle` | Discovery, filtering or pack choice | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/products/{$handle}.md` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/$countryCode/returns` | Return enquiries | [Cancellations, returns and refunds](user-guide/12-returns-and-refunds/README.md) |
| `/$countryCode/search` | Discovery, filtering or pack choice | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/shipping` | Delivery information | [Shipping and delivery](user-guide/10-shipping-and-delivery/README.md) |
| `/$countryCode/store` | Discovery, filtering or pack choice | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/$countryCode/terms` | Shop information and customer help | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/.well-known/ucp` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/buy/$items` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/cart` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/checkout` | Basket, handover or payment review | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/health` | Service readiness | [Maintenance, backup and recovery](user-guide/18-maintenance-and-backup/README.md) |
| `/llms.txt` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/robots.txt` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/search` | Discovery, filtering or pack choice | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/sitemap.xml` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/store` | Discovery, filtering or pack choice | [Shopping and checkout on NEWSIS.lk](user-guide/03-storefront/README.md) |
| `/ucp/mcp` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/cart/` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/cart/$cartId` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/catalog/lookup` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/catalog/search` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/checkout-sessions/` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/checkout-sessions/$id` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/checkout-sessions/$id/cancel` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `/ucp/v1/checkout-sessions/$id/complete` | Discovery or machine-readable commerce operation | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `__root` | Application shell, localisation or fallback | [Technical documentation](user-guide/22-technical-documentation/README.md) |

## Commerce Admin destinations

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `/app/storefront` | Campaigns, appearance, media and publishing | [Storefront Centre](../storefront-centre.md) |
| `/app/guides` | Search walkthroughs and open Release Notes | [QTS Commerce task reference](user-guide/admin-reference.md) |
| `/app/orders` | Orders · 20 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#orders) |
| `/app/draft-orders` | Draft Orders · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#draft-orders) |
| `/app/catalogue-editor` | Website product editor | [Create and edit products](user-guide/admin-reference.md#add-products) |
| `/app/products` | Products · 10 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#products) |
| `/app/collections` | Collections · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#collections) |
| `/app/categories` | Categories · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#categories) |
| `/app/product-options` | Product options · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#product-options) |
| `/app/inventory` | Inventory · 4 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#inventory) |
| `/app/reservations` | Reservations · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#reservations) |
| `/app/customers` | Customers · 5 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#customers) |
| `/app/customer-groups` | Customer groups · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#customer-groups) |
| `/app/promotions` | Promotions · 3 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#promotions) |
| `/app/campaigns` | Campaigns · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#campaigns) |
| `/app/price-lists` | Price lists · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#price-lists) |
| `/app/settings/store` | Store · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#store) |
| `/app/settings/regions` | Regions · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#regions) |
| `/app/settings/tax-regions` | Tax regions · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#tax-regions) |
| `/app/settings/locations` | Locations and delivery · 3 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#locations-and-delivery) |
| `/app/settings/locations/shipping-profiles` | Shipping profiles · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#shipping-profiles) |
| `/app/settings/locations/shipping-option-types` | Shipping option types · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#shipping-option-types) |
| `/app/settings/sales-channels` | Sales channels · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#sales-channels) |
| `/app/settings/return-reasons` | Return reasons · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#return-reasons) |
| `/app/settings/refund-reasons` | Refund reasons · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#refund-reasons) |
| `/app/settings/product-types` | Product types · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#product-types) |
| `/app/settings/product-tags` | Product tags · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#product-tags) |
| `/app/settings/property-labels` | Property labels · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#property-labels) |
| `/app/settings/translations` | Translations · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#translations) |
| `/app/settings/profile` | My profile · 8 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#my-profile) |
| `/app/settings/users` | Users and invitations · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#users-and-invitations) |
| `/app/settings/roles` | Roles · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#roles) |
| `/app/settings/policies` | Policies · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#policies) |
| `/app/settings/audit-logs` | Audit logs · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#audit-logs) |
| `/app/settings/publishable-api-keys` | Publishable keys · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#publishable-keys) |
| `/app/settings/secret-api-keys` | Secret keys · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#secret-keys) |
| `/app/settings/workflows` | Workflows · 2 lessons | [QTS Commerce task reference](user-guide/admin-reference.md#workflows) |
| `/app/settings/search` | Search indexes · 1 lesson | [QTS Commerce task reference](user-guide/admin-reference.md#search-indexes) |

## Staff portal areas

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `management` | Management · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `sales` | Sales · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `crm` | Customer relations · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `inventory` | Inventory · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `catalog` | Catalogue · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `accounts` | Accounts · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `buying` | Purchasing · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `factory` | Manufacturing · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `quality` | Quality · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `delivery` | Delivery · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `hr` | People · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `leave` | Leave · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `attendance` | Attendance · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `payroll` | Payroll · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `projects` | Projects · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `support` | Support · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `web` | Website · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |
| `work` | My work · document rights apply | [Staff portal and external ERPNext departments](user-guide/23-staff-portal/README.md) |

## Field Sales route modules

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `/` | Client workspace and shell | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `__root` | Client workspace and shell | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |

## Dashboard tabs

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `Sales activity` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Routes` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Attendance` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Visits` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Van stock` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Bottle returns` | Check bottle transfers, inspect, reverse and report | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Collections` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Receivables` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Expenses` | Separate expense review and reports | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `Settlements` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Approval centre` | Review requests and decisions | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |
| `Devices` | Management view | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `Sync issues` | Review failed synchronisation events | [Field Sales](user-guide/15-field-sales/README.md) |
| `Reports & targets` | Check performance against targets | [Review and export a day](user-guide/16-reports-and-analytics/README.md#review-and-export-a-day) |
| `Stock & credit` | Review invoice exceptions | [Review and export a day](user-guide/16-reports-and-analytics/README.md#review-and-export-a-day) |
| `Sales settings` | Configure production routes and assignments | [Prepare a route and approve a device](user-guide/15-field-sales/README.md#prepare-a-route-and-approve-a-device) |
| `Business settings` | Review and update field policies | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |

## Field Sales methods

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `GET session` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `GET setup_options` | Production setup | [Field Sales](user-guide/15-field-sales/README.md) |
| `POST save_setup` | Production setup | [Field Sales](user-guide/15-field-sales/README.md) |
| `POST assign_route` | Production setup | [Field Sales](user-guide/15-field-sales/README.md) |
| `POST register` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `POST device_status` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `GET bootstrap` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `POST push` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `POST verify_collection` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `POST attendance` | Production and training proxies | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `GET dashboard` | Production and training proxies | [Reports and analytics](user-guide/16-reports-and-analytics/README.md) |
| `POST transfer` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `POST approve_adjustment` | Production and training proxies | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `POST issue_invoice` | Server only on these deployments | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `POST revoke_invoice` | Server only on these deployments | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `POST invoice_pdf` | Server only on these deployments | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `GET bottle_desk` | Bottle returns workload | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `POST bottle_accept` | Storekeeper acceptance | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `POST bottle_reject` | Storekeeper rejection | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `POST bottle_inspect` | Inspection and reuse approval | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `POST bottle_reverse` | Manager reversal | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `POST bottle_value` | Manager base value | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `GET bottle_report` | Bottle reports | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `GET expense_snapshot` | Own expenses and category policy | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `POST expense_submit` | Idempotent expense revision and private receipt | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `GET expense_admin` | Role-scoped module status and policy | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `POST expense_decide` | Authorised approval or rejection | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `GET expense_receipt` | Private evidence access | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `GET expense_report` | Company-scoped exact summaries | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `GET expense_export` | Formula-safe XLSX | [Expense management](user-guide/15-field-sales/README.md#expense-management) |

## Confidential sales methods

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `GET workspace` | Only the explicitly assigned customer scope and payment modes | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `GET receivables` | Redacted current customer AR | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `GET history` | Owner-scoped draft and voucher history | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `GET open_request` | Reopen an authorized owned draft | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `GET printable` | Redacted owned submitted voucher or prepared report | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `POST save_draft` | Versioned permitted transaction input and safe preview | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `POST submit_draft` | Scoped native posting and same-ID replay | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `POST prepare_receivables` | Owner-bound historical receivables snapshot | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |

## Field Sales document models

| Source entry | Purpose and boundary | Instructions |
| --- | --- | --- |
| `Bottle Inspection` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Inspection Item` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Return` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Return Item` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Return Settings` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Transfer` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Transfer Item` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Type` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Bottle Vehicle Warehouse` | Frappe site record | [Empty bottle returns](user-guide/15-field-sales/README.md#empty-bottle-returns) |
| `Cheque Register` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Confidential Sales Request` | Command-only audit journal and private redacted snapshot | [Confidential sales workspace](user-guide/15-field-sales/README.md#confidential-sales-workspace) |
| `Customer Visit` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Digital Invoice Link` | Frappe site record | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `Field Expense` | Separate expense ledger | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `Field Expense Category` | Policy by category | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `Field Expense Revision` | Immutable operation audit and evidence | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `Field Expense Settings` | Disabled-by-default feature and approval roles | [Expense management](user-guide/15-field-sales/README.md#expense-management) |
| `Field Approval` | Frappe site record | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |
| `Field Collection Action` | Frappe site record | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |
| `Field Outlet Identity` | Frappe site record | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |
| `Field Pending Upload` | Frappe site record | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |
| `Field Policy Version` | Frappe site record | [Business settings and review](user-guide/15-field-sales/README.md#business-settings-and-review) |
| `Field Route Stop` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Field Sales Notification` | Frappe site record | [Technical documentation](user-guide/22-technical-documentation/README.md) |
| `Field Sales Route` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Field Sales Session` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Field Sales Settings` | Frappe site record | [System configuration](user-guide/17-system-configuration/README.md) |
| `Field Sales Settlement` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Mobile Sync Transaction` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `NEWSIS Customer SMS` | Customer notification queue and delivery status | [Order confirmation SMS](user-guide/08-order-management/README.md#order-confirmation-sms) |
| `Registered Mobile Device` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Route Assignment` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Sales Return Inspection` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Vehicle Assignment` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |
| `Vehicle Loading Sheet` | Frappe site record | [Field Sales from check-in to settlement](user-guide/15-field-sales/README.md) |

---

[← Previous · Alphabetical feature index](user-guide/feature-index.md) | [Back to User Guide](user-guide/README.md) | [Next · NEWSIS.lk Release Notes →](README.md)

[Back to Release Notes](README.md) · [Feature index](user-guide/feature-index.md) · [Glossary](user-guide/glossary.md)
