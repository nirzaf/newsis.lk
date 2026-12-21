# System configuration

[Release Notes](../../README.md) › [User Guide](../README.md) › System configuration

Only an authorised administrator should change shared settings. Record the existing values privately, agree the impact and use an isolated checkout first. Save one change at a time and verify it with the affected role.

## Configure commerce for a market

1. In **Admin → Settings → Store** verify the store identity and currencies. Under **Regions** check the country, LKR and applicable payment providers. Under **Tax regions** ask Accounts to validate the actual registration and tax treatment.
2. Review **Sales channels**, the linked **Publishable keys**, **Locations and delivery**, **Shipping profiles** and **Shipping option types**. Check a representative address and pack in a test cart. A channel key controls the catalogue the browser sees.
3. Check **Return reasons** and **Refund reasons** with Support. Use the [task reference](../admin-reference.md) for optional product labels, translations and other settings. Controls depend on permissions and installation.
4. After a change verify public availability, basket, delivery options and final amount. Roll back the individual configuration if an existing address loses delivery. Do not overwrite ERP-owned inventory.

## Configure a field company

1. A System Manager opens **Field Sales Settings** via Desk search. Start disabled. Confirm the LKR company, one active LKR selling list, cash and bank accounts, group and territory.
2. Set separate finished, damaged and vehicle stores. Confirm debtor, payment modes, valuation, adjustment account and cost centre. Set the GPS tolerance in metres.
3. Review the discount cap in basis points and the free-issue permission. For example 500 basis points means 5%. Leave unapproved features disabled.
4. Check [assignments](../15-field-sales/README.md), native document permissions and a test shift before activation. Training permissions and seeded balances must never be copied into production.

## Check company and staff defaults

1. In ERPNext Desk use **Company**, **Fiscal Year** and **System Settings** search to confirm legal entity, currency, reporting dates and local time with Accounts.
2. Confirm each user's default company and warehouse scope. A default does not grant access. Use [user management](../02-user-management/README.md) for role changes.
3. Check the first posting date with Accounts before processing opening stock. Do not change posted periods to solve a date error.

[Release checks](../18-maintenance-and-backup/README.md) · [Technical configuration](../22-technical-documentation/README.md)

---

[← Previous · Reports and analytics](../16-reports-and-analytics/README.md) | [Back to User Guide](../README.md) | [Next · Maintenance, backup and recovery →](../18-maintenance-and-backup/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
