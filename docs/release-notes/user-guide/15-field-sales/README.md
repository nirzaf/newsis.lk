# Field Sales from check-in to settlement

[Release Notes](../../README.md) › [User Guide](../README.md) › Field Sales from check-in to settlement

Use [training](https://saledemo.newsis.lk) to learn. **Try a sample route** keeps fictional work on the device. **Sign in** connects to the training site. [Production](https://sales.newsis.lk) uses real ERPNext records and requires an authorised ERPNext login. Administrator has full management access. Salespeople need an assigned route and vehicle warehouse. Never share an administrator account.

Choose a page in the management sidebar. On small screens, use **Open navigation**. The tabs above the records switch between pages in the same group. Your role determines which pages appear.

In production, use **Settings → Sales settings** to select ERPNext mappings and assign the salesperson, route, vehicle warehouse and customers. Financial posting stays locked until enabled. Review **Sync issues** before retrying failed work to avoid entering a sale twice.

![Training sign-in with the local sample route highlighted](../../assets/field/training.png)

## Business settings and review

The client-decision update requires a coordinated site upgrade. Earlier screenshots illustrate the navigation. Confirm the installed version before pilot use.

- Managers open **Business settings**, review the current Field Policy Version, change approved values and give a reason. Check the new version in history and refresh the device.
- Use **Approval centre** to inspect each Field Approval. Confirm the subject, evidence and requesting user before acting. A rejection needs an explanation. Restricted Field Outlet Identity records expose only masked suffixes to reviewers.
- Accounts uses **Collections** for proof, clearance, holds and advance allocation. Field Collection Action keeps the history. An encrypted Field Pending Upload can restore unsent work after an authorised replacement if the original device completed its backup.

## Choose a transaction

Use **Sell**, select the customer, add products and tap **Review**. Switch between **Sales Invoice** and **Pre Order** without losing quantities, discounts or free issues. Switching clears payment inputs or delivery details. Check them again before saving.

- **Sales Invoice** records goods supplied now. Choose how the customer pays. When credit sales are off, cover the entire amount. Bank and cheque amounts still need finance verification.
- **Pre Order** requests future delivery. Check available stock, choose a delivery date, add optional notes and tap **Queue Pre Order** once. No money is collected. No invoice is issued.

![Pre Order selected on the sample route with a delivery date and note](../../assets/field/pre-order.png)

Open **More → Pre Orders**. Search by customer or reference and expand **Filters** for dates, sync and fulfilment. Open a record and choose **Print confirmation**. A pending confirmation is not proof of ERP submission. Sync and refresh route data to check the ERP number, delivery and billing. Request cancellation through the approval workflow for a submitted order.

![Saved sample order with pending sync status and delivery note](../../assets/field/pre-order-history.png)

Managers open **Business settings → Orders & credit** to enable Pre Orders, choose automatic submission and set the default. Under **Payments & cheques**, change **Allow Credit Sales**. Enter a reason, review and publish. Refresh route data on devices.

These settings screens use simulated management data.

![Choose the default and submission policy for Pre Orders](../../assets/field/order-settings.png)

![Allow Credit Sales under Payments and cheques](../../assets/field/credit-sales.png)

## Prepare a route and approve a device

1. A System Manager checks [Field Sales Settings](../17-system-configuration/README.md). Link the seller's user to an active Employee and a non-group Sales Person in the same company. Assign **Field Salesperson** and review native document permissions.
2. Open **Settings → Sales settings** in the Sales Management portal. Choose the salesperson, their vehicle and **Existing route**. Select the primary route, tick any additional routes and confirm **Assign route**. To edit, select the salesperson again and choose **Update routes**. Ensure all work has synced and the shift is closed before removing access.
3. Sign in online on the intended device. When approval is requested, give the device identifier to the **Field Sales Manager** through a trusted channel.
4. The manager opens **Devices**, searches for the seller, opens the pending request and compares the identifier directly with the operator. Choose **Approve** and review the confirmation. Verify **Active** before the seller signs in again.
5. If there is already an active registration, keep it and use that browser. For an authorised replacement, reconcile pending work first. Verify the old ID, choose **Revoke** on that active registration and review the confirmation. Check **Revoked** before approving the new pending ID. Revocation is permanent for that device ID. Report lost devices immediately for revocation and reconcile from the last acknowledgement.

At morning check-in, sellers with multiple routes must choose **Today's route**. Connect to download a different area, then confirm the vehicle stock. Only the loaded route is available offline. A mid-duty change requires supervisor approval. Sync before choosing another route. Single-route sellers can check in directly.

![A manager sees why a second device cannot be approved in the test dashboard](../../assets/field/device.png)

## Load a vehicle and start a shift

1. The **Field Warehouse Officer** checks that all affected devices are online, synchronised and out of shift. In **Van stock** review the vehicle, SKU, direction and whole quantity. Check the source before confirming. Verify the Stock Entry and both balances. If interrupted, retry the same operation after checking ERP history.
2. On the approved device finish the online download. Confirm route, vehicle, prices and physical quantities. Report differences before accepting them. A searchable product may have no vehicle stock or price.
3. Choose **Home → Check in**, verify the opening count and take the required selfie. Allow precise location so the app can capture GPS automatically. Only the sample route uses simulated evidence.
4. Before travelling offline, open **Customers** and check an assigned shop and its invoice history. A different browser, cleared site storage or a different host will not have the same queue.

![Check in on the sample route](../../assets/field/home.png)

![GPS control after confirming the opening count](../../assets/field/attendance.png)

## Visit or register a shop

1. In **Customers** search by name, telephone or email. Check the existing profile, directions, paid history and outstanding invoices. Search before adding a shop.
2. Enter the shop, owner, phone and physical address. Capture the required outlet photo and GPS pin. NIC and business registration are optional. Review possible duplicates with a supervisor. An eligible new customer may pay cash immediately. Obtain approval for credit.
3. Record each visit and its location. Choose an outcome and include remarks for an unsuccessful visit. A visit photo is optional. Explain sequence changes. Ask for approval before visiting outside the route or changing routes during duty.

## Sell, discount and issue free packs

1. Choose **Sell → Hilltop Salon** on the sample route. Search for N045 or use the available scan and filter controls. Check price and van quantity.
2. Add two Safe Hair Oil packs at LKR 450. Choose **Add discount**. Select **Percent** and enter 10 for a total of LKR 810. Switch to **LKR per piece** and enter 12.50. The new total is LKR 875. Only one discount mode applies per line.
3. Tick **Free issue** where enabled and enter one additional pack. Check three packs leave the van for LKR 875. For a giveaway use zero paid pieces and a positive free quantity. Free-only invoices require no payment.
4. Choose **Review → Sales Invoice**. Check the shop, pack counts, reductions and balance. Use cash, permitted credit or mixed payment. Enter the amount actually received. Confirm once and check the saved reference.
5. Use **Print receipt** on the saved invoice. For a paper or pairing fault, reprint that receipt. Retain the provisional number until the ERP number arrives.

**Limits.** Use whole pieces or the configured case conversion. A negative-stock warning shows the expected balance for eligible products. Serial and batch restrictions still apply. A manager can review a discount above the product limit. Approved customers may exceed their credit limit online with a recorded warning. Overdue or bounced debt still needs clearance. Check separate offline limits and reconnect within 12 hours.

![Sample customer selection](../../assets/field/customer.png)

![Discount control for N045](../../assets/field/sale.png)

**Separate mixed example.** The following sale has one full-price pack. LKR 175 in cash plus LKR 275 on credit must equal LKR 450.

![Cash entered before confirming the mixed sale](../../assets/field/mixed.png)

![Print the already saved receipt](../../assets/field/receipt.png)

## Collect an outstanding balance

1. Under **Collections** choose the customer. Match the existing invoices and check any available advances.
2. Allocate the receipt oldest first or adjust the invoice amounts. Record an advance against the customer even without an invoice. Bank transfers need proof and a reference. Photograph both sides of a cheque. Post-dating is limited to 120 days.
3. Check the amount, select **Record payment** once, and retain the receipt. Verify the relevant balance after sync.
4. A separate **Field Accounts Officer** verifies non-cash receipts. Cheque receipt reduces operational due. Clearance settles ERP debt. A bounce restores the balance once and blocks further credit until finance approves release.

![Record the outstanding amount against the selected invoice](../../assets/field/collection.png)

## Return stock and close the day

1. Open the original invoice in history. Choose the paid or free row, reason, remaining quantity and condition. A photo of damage or expiry is optional. Request management approval for a return without an invoice. Wait for inspection before treating goods as saleable. Accounts authorises approved cash payouts.
2. Sync pending events before requesting a fresh download. Finish or clear only an unwanted draft, then sync again. Never discard a submitted sale. Resolve changed stock with the warehouse.
3. At **Check out**, declare the actual cash handover and explain differences. The closing stock count is optional. Take the closing selfie with GPS. Read any unsent-work warning and reconnect to finish uploading. Preserve every pending record.
4. Match ERP references and handover with the manager. In **Settlements** recount discrepancies before approving a genuine adjustment. Stock Reconciliation changes stock. Accounts must resolve cash differences independently.

### Automatic route refresh during a shift

For the client release containing [autonomous ERP updates](../../CHANGELOG.md#autonomous-erp-updates-in-field-sales-release-candidate-pr-78), keep the app open and online after saving. When local work is settled, the app checks for fresh route data automatically (the snapshot becomes due after 60 seconds; the next foreground poll retrieves it). A market return's management decision, pending inspection and outstanding balance can then update without a manual sync. **Online · 0 pending** only means outgoing records are acknowledged; compare **Last download** and the balance **As of** time before collecting. A new draft, unresolved transaction, access restriction, stock discrepancy or connection problem can defer the refresh. **Sync & retry** is still available. Follow [recovery guidance](../19-troubleshooting/README.md) and never re-enter an invoice or clear app storage to force a refresh. Confirm the installed app version; the prior signed Android Live 2.8.0 does not have this update.

```mermaid
flowchart LR
  A[Approved device] --> B[Download and count]
  B --> C[GPS check-in]
  C --> D[Visits and sales]
  D --> E[Local queue]
  E --> F{Acknowledged?}
  F -->|No| G[Resolve and retry same ID]
  G --> E
  F -->|Yes| H[Match ERP references]
  H --> I[Close and reconcile]
```

[Manager reports](../16-reports-and-analytics/README.md) · [Sync recovery](../19-troubleshooting/README.md) · [Route stock and accounts](../06-inventory-management/README.md)

## Empty bottle returns

Bottle returns are in the source release. Check the [operator's production schema handoff](../../../../deploy/ci/bottle-schema-handoff.md) before treating them as installed. Once installed, they are switched off by default. They appear on devices and in management only after the [switch-on steps](#switch-on-bottle-returns) are complete. NEWSIS accounting must first settle the [open decisions](#decisions-before-go-live).

```mermaid
flowchart LR
  A[Checkout with bottles] --> B[Credit on invoice]
  A --> C[Vehicle empty bottles]
  C --> D[Send to Bottle Store]
  D --> E{Storekeeper count}
  E -->|Counted| F[Awaiting inspection]
  E -->|Rejected| C
  F --> G{Inspection}
  G -->|Approved| H[Bottle Store for production]
  G -->|Rejected| I[Rejected bottles]
```

### Record bottles at checkout

1. At checkout, open **Empty bottle returns**. Each bottle size shows its base value per bottle.
2. Enter the bottles collected for each size. The value starts at the base value. Change it if this customer agreed a different value. The change applies to this invoice only and never changes the base value for other customers. Add a reason when you change it.
3. Check **Product gross total**, **Bottle return credit** and **Net amount payable**. The credit cannot be more than the invoice total. Collect only the net amount, then confirm the sale.
4. The printed receipt and invoice list each size, quantity and value, then the gross total, bottle credit and net amount payable.

This works offline. The bottles sync with the invoice. A retried sync never adds the credit or the bottles twice. After sync, ERPNext records a credit against the invoice and adds the bottles to the vehicle's empty bottle stock.

### Send bottles to the Bottle Store

1. During your shift, open **More → Empty bottles** to see the bottles in the vehicle. The count includes returns still waiting to sync.
2. Enter the quantity to send for each size, add a remark if needed and choose **Send bottles**. You can do this offline.
3. Follow the transfer status: **Pending sync**, **Synced, awaiting storekeeper**, then **Accepted** or **Rejected**. An accepted transfer shows the received quantity and any shortage or excess. A rejected transfer returns the bottles to the vehicle.

The bottles are not received at the factory until the storekeeper counts them.

### Receive and inspect bottles

A Field Warehouse Officer opens **Bottle returns** in management. Nobody can check a transfer they sent.

1. Under **Transfers awaiting check**, count each size physically and enter the count. Choose **Accept counted bottles**. Only the counted quantity is received. A shortage or excess is recorded against the transfer. Choose **Reject transfer** with a reason to return all its bottles to the vehicle.
2. Under **Inspection and reuse approval**, clean and inspect the bottles awaiting inspection. Enter the approved and rejected quantity for each size, then choose **Record inspection**.
3. Approved bottles move to the Bottle Store and become available to production. Rejected bottles move to the rejected bottle store or are written off.

ERPNext refuses any manufacturing issue or stock movement of bottles still in a vehicle, in transit or awaiting inspection.

### Reverse a bottle return

A Field Sales Manager can reverse a posted bottle return under **Recent bottle returns** with a reason. The representative who recorded it cannot. The reversal cancels the credit and the vehicle receipt once and keeps the record marked **Reversed**. Cancelling the sales invoice reverses its bottle return automatically. If the bottles have already been sent to the Bottle Store, deal with that transfer first. Never edit a posted bottle record directly.

Managers can also change the base value per bottle under **Base return values**. The new value applies to future invoices only.

### Bottle reports

Choose a report on the **Bottle returns** page and an optional date range:

| Report | Shows |
| --- | --- |
| Vehicle bottle stock | Empty bottles by vehicle, sales representative and size |
| Customer bottle returns | Customer, invoice, representative, date, size, quantity and credit |
| Bottle transfers | Transfer, source, destination, sent and received quantities and differences |
| Bottle Store balance | Bottles by size in transit, awaiting inspection, approved and rejected |
| Return value overrides | Base value, edited value, difference, representative, customer and invoice |
| Manufacturing issues | Approved bottles issued to production by size |

### Switch on bottle returns

A System Manager completes these steps after the open decisions are settled:

1. An operator runs the database migration that adds the bottle records. Until then the feature does nothing.
2. Check the item master. Reuse or create one stock item per physical bottle specification, for example `PKG-BTL-100` for 100 ml. Keep bottles out of sales items.
3. Create a **Bottle Type** for each item with its size and base return value.
4. Create warehouses: one empty bottle warehouse for each sales vehicle, bottles in transit, Bottle Store awaiting inspection, the Bottle Store and, optionally, rejected bottles. Never reuse a vehicle, finished goods or damaged goods store.
5. In **Bottle Return Settings**, link each vehicle to its empty bottle warehouse. Select the warehouses, the bottle return credit account, the adjustment account, the cost centre and the valuation method. Then tick **Enabled**.
6. Ask representatives to refresh their route download. Test one sale, transfer, count and inspection on training first.

### Decisions before go-live

NEWSIS must confirm these before switching the feature on in production:

1. The live item codes and physical specification for each bottle size.
2. How returned bottles are valued and which accounts receive the credit and adjustments. The default is zero value, so the customer credit is never used as bottle stock cost.
3. Whether the bottle credit should reduce the taxable amount. It currently does not.
4. Who inspects and approves bottles for reuse, and whether that person must differ from the storekeeper who counted them.
5. Whether a shortage is written off, as now, or charged back to the representative's vehicle.
6. The base value per size, and whether a changed value needs a limit or a required reason.

The [bottle return design notes](../../../../newsis-field-sales/docs/BOTTLE_RETURNS.md) list every ERPNext document, control and test.

## Expense management

Once the operator enables the separately installed expense module, representatives use **More → Expenses**. Choose a category, enter an exact LKR amount, expense date and description, then take or upload a receipt photograph when required. Save once. Locally saved receipts wait in their own encrypted queue; reconnect or resume to upload them automatically. The manual expense refresh remains available. In the Android 2.11.0 / build 30 candidate and later releases containing the native expense worker, reconnecting with the app normally backgrounded also schedules delivery. Sign in again if the secure session expired. Android's power/data/background limits (including explicit force-stop) can delay work, so reopen and check the original expense when needed; never re-enter a saved one. Do not uninstall or clear application data to recover an expense.

Managers and Accounts officers with explicit expense authority review Pending entries in the management portal, confirm approval or reject with a reason. Approved expenses are not paid or posted to accounting automatically. Over-limit expenses are reviewed, not rejected automatically. System Managers configure categories, thresholds, editing and receipt rules in ERPNext Desk. See the [expense management guide](../../../../newsis-field-sales/EXPENSE_MANAGEMENT.md) for configuration, report filters, rollout and recovery. Expenses do not alter sales invoices, customer collections or van stock.

## Confidential sales workspace

This separate **isolated release candidate** is not enabled for any production user. After the owner separately approves the operator rollout, sign in to the dedicated staff workspace with the restricted role. Only the assigned customers and approved payment modes are available.

1. Select an assigned customer. Enter approved item SKU and positive whole stock-unit quantities.
2. Select **Save draft & preview**. Verify the selling rates, quantity, net, taxes and total. Confirm **Submit reviewed draft** once. If the request is temporarily busy, the same draft is retried; do not create a second draft for the same sale.
3. For an incoming receipt, select **View outstanding invoices**. Choose Receipt, the permitted mode, a unique payment reference, and invoice amounts belonging to that customer. Review and submit. The remaining balances are displayed.
4. Use **Prepare receivables report** for a redacted, owner-bound historical snapshot. Reopen saved drafts, transactions and prepared snapshots in history. Print the safe customer summary, not a native unrestricted report. Production statutory invoice or receipt print approval is separate.

The workspace does not expose raw manufacturing costs, stock valuation, profit, unrestricted ledger reports, other customers or generic files/exports. It intentionally does not offer refunds, cancellation, advances, non-LKR or unrestricted journal postings. Expired scope or incorrect extra roles fail closed. Existing ordinary staff retain their normal ERPNext access. The [operator handoff](../../../../deploy/ci/confidential-sales-handoff.md) documents separate production approval, synthetic tests and rollback.

## Use an Android training device

Use only the assigned **Demo 1.2** build on a training handset. Earlier builds can point to the previous training address. Keep one installation, permit GPS, check device approval online and complete a sample check-in before visiting a shop. Use synthetic data only. Do not install a debug build over an active device to resolve a queue error. Refer pairing, paper width and upgrade questions to the [Android notes](../../../../newsis-field-sales/docs/ANDROID.md).

---

[← Previous · Manufacturing and finished goods](../14-manufacturing/README.md) | [Back to User Guide](../README.md) | [Next · Reports and analytics →](../16-reports-and-analytics/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
