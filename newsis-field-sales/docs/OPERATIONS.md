# Field Sales operating guide

## ERP Administrator

Sign in with the built-in ERPNext Administrator identity. The portal combines manager, accounts and warehouse controls for this identity only. Review collections in **Collections**, load or unload vehicles in **Van stock**, and review variances in **Settlements**. Device approval, attendance, setup, reporting and exports remain available during a posting freeze. The company posting switch and complete mappings are required for financial or stock changes. The Administrator cannot impersonate a salesperson or check in on their behalf. Sign out and back in after an access change.

Use [the approved rules and four-role pilot](requirements/BUSINESS_RULES.md) for the client decision release.

## Production setup

1. In ERPNext assign the **Field Salesperson** role to an enabled, dedicated sales login. Link the login to an active Employee in the configured company. Set the Employee on an enabled non-group Sales Person. Use separate identities for managers and sellers.
2. Sign in to sales.newsis.lk as Sales Manager, Field Sales Manager or Administrator. Choose **Settings → Sales settings** in the sidebar. Select the company’s LKR cash and bank accounts, damaged stock warehouse, customer group and territory. Vehicle and finished warehouses cannot receive damaged stock. Set the maximum discount percentage and free issue policy. Save between shifts. While posting is off you can save incomplete settings. Unset fields remain blank. Existing mappings cannot be cleared. A bank group is not a bank account. Finance must create an enabled LKR posting account under Bank in ERPNext before final activation. Refresh options after a concurrent change.
3. Select a Sales Person and configured vehicle warehouse. Pick an existing populated route or create one by entering a name and selecting ERPNext customers. Check the displayed employee and login before confirming. Existing assignments cannot be overwritten here. Use authorised Desk controls for changes after reconciling the previous shift.
4. The salesperson signs in with their own login. Verify the pending device with the operator in **Devices** before approving. An approved device does not enable company posting. Approved web users can browse assigned customers and products while posting is disabled. The portal hides balances and invoices, pauses queued work and blocks new transactions. Refresh online after posting resumes. Live attendance requires GPS and a selfie at both ends of the shift.
5. **Sync issues** shows the latest server validation failure per device for up to seven days. A cache reset can clear this view. The encrypted device queue remains authoritative for pending work. Resolve the cause with a supervisor. An approved conflict retries automatically on the original device when it reconnects and checks for approvals. Never issue a replacement invoice just to clear an error.
6. Open **Visits → Visit locations** for a relative plot of filtered coordinates. Opening a pin shares those coordinates with Google Maps. **Spreadsheet** exports filtered rows as OpenDocument with numeric LKR amounts. Protect any exports as company data.


## Customer outlet in ERPNext

Open **Customer → select a customer → Overview** after the registration syncs. The **Field Sales outlet** card shows the shop photo and GPS coordinates when available. Select the photo to enlarge it. **Open in Google Maps** shares only the coordinates with Google when selected.

The card requires read access to the customer and its **Field Route Stop**. The photo also requires access to the private file. The card uses the original records, so existing registrations are covered and expired evidence disappears on refresh. A missing photo or location does not hide the other. Visit photos and staff selfies stay separate.

## Choose a workspace

[Production](https://sales.newsis.lk) uses individual ERPNext credentials. Never share an Administrator account with a salesperson. [Training](https://saledemo.newsis.lk) has separate logins, records and browser storage. A new browser origin requires a fresh sign-in and may need device approval. Use the matching training APK for the printer layouts. Earlier builds target the retired training address.

Managers can open **Attendance → View attendance** to review the duty times and available evidence. Selfies and automatic location are mandatory at both ends of a new duty. Historical records and evidence beyond retention may lack photos. Keep employee details private.

**Try a sample route** opens Kandy North with four fictional shops and simulated evidence. Changes stay in this browser or WebView. **Sign in** uses the isolated ERP training site with two customers, a five-item training catalogue and one vehicle. Do not enter live customer information. Do not use an existing ERPNext administrator password here.

## Download and sell offline

- Sign in online on an approved device. Wait for the first download before leaving coverage. After this update, sync pending work, finish any draft and download route data to refresh prices. Website parent listings are hidden. Individual sizes and shared stock codes stay visible. Open **Customers** to find assigned shops by name, phone or email. Each profile includes the available contact details and prior invoices, including fully paid ones. The app retains the original quantities, discounts, free issues and ERP balances. Credit balances do not appear as money to collect.
- Invoices require available vehicle stock. Paid and free units share one limit, including cases and scanned items. Reduce or remove unavailable lines. Offline devices use their last downloaded balance less local sales. If stock changes before posting, replenish the vehicle and resolve the original conflict before retrying. Never re-enter the sale. Update older Android clients to 2.7.2 or later for the entry controls.
- To discount one item, add the paid quantity in **Sell**, select **Add discount** and choose **Percent** or **LKR per piece**. Enter up to two decimal places. Switching modes replaces the earlier discount. A paid piece must still cost at least one cent. The rep applies the discount directly. With no SKU limits, a company maximum of zero allows any discount that leaves a positive price. A positive maximum or an explicit SKU list restricts both modes. Unlisted items in a configured list have no discount. ERPNext item limits still apply.
- To give stock away, tick **Free issue** and set the free quantity separately. Leave the paid quantity at zero for a giveaway. Paid and free pieces share the available stock. A free-only invoice requires no payment. On return, choose the correct paid or free row. Only the paid row can create a monetary credit.
- For practice, open **Try a sample route**, check in, choose Hilltop Salon and add two N045 pieces at LKR 450 each. A 10% discount produces LKR 810. Switching to LKR 12.50 per piece produces LKR 875. Add one free N045. The total stays LKR 875 and the van quantity drops by three on confirmation. For earlier sales, open Rose Studio and select TRAINING-INV-001.

## Salesperson

1. On the designated Android device, sign in online using your pilot seller account. The first request creates a pending registration. Have the manager approve it from a separate browser. Sign in again, confirm your assignment, check prices and count the stock. Use the same device for all later work.
2. Use **Check in**, verify opening quantities and take the mandatory selfie. The app captures location automatically. Enable precise location if needed. A count difference goes to management. Request a mid-duty route change from the supervisor. Once approved, finish your draft and sync outstanding work. With the queue empty, refresh again and confirm the new route name. The first accepted activity on the new route completes the switch. Give a reason when visiting out of sequence.
3. In **Customers**, **New transaction** or **Collections**, choose an **Area** to narrow the customer list, then search within it. **All areas** clears the area filter. The filter works offline. It uses the city on the primary ERPNext address when available. Otherwise it uses the locality after the last spaced dash in imported names such as **Shop - Kandy**. Customers without either value appear under **Area not set**. In **Customers**, search a stop, inspect outstanding invoices and open directions. Record shop visits with a time, photo, position and outcome. A new shop needs a unique phone, name, address, picture and GPS pin. Choose **District**, search by city or postcode and choose **City**. The directory works offline and respects approved towns. For an existing customer, use **Request a customer change → Street address** and submit the new location for review. Capture it at the entrance and check the Google Maps link when online. New customers start with no credit allowance.
4. In **Sell**, select an outlet and add pieces or cases. Review pricing and any stock warnings. Edit discounts above a configured limit. Request approval for overdue credit. A credit-limit warning alone permits an otherwise eligible online sale. Use cash where credit is unavailable. Wait for ERP confirmation before treating a transaction as final.
5. Under **Collections**, accept cash, bank transfers or cheques. Review the oldest-first allocation and adjust as needed. Record advances against the customer even without an invoice. Attach transfer proof or both faces of a cheque. A received cheque lowers the operational due amount pending finance clearance.
6. Request a credit note, replacement or eligible refund in invoice history. For an unlinked return obtain management approval. Damage and expiry photos are optional. Inspection must precede restocking, and damaged and expired goods stay separate from saleable stock. Refresh after approval to load the credit and updated stock. If the count still differs, ask the warehouse to investigate.
7. Check out with a selfie and automatic GPS. Declare actual cash and explain any difference. The closing count is optional. Read the pending-work warning before closing. Reconnect, check the queue and compare references with the office. Never delete data to resolve an upload.
8. When a print fails, check pairing, paper width and battery and reprint the saved document. Do not make a second sale. For an unsent event, keep the device intact, correct the cause with a supervisor and keep the original UUID for retry. Never clear application data, uninstall or create a replacement invoice to clear a pending record.

## Management

Use the sidebar to switch between work areas and the tabs to switch between related views. On a phone or tablet, tap the menu at the top left to open navigation. The available pages depend on your role. In **Sales activity**, search by customer, reference or transaction ID. Choose **Review** to see all the record details. CSV and spreadsheet exports include all matching rows across pages.

With the manager pilot account, open **Management → Devices**, search the pending seller, review the device identifier and confirm it directly with the operator before approval. For an incorrectly revoked device, verify the same physical device and user, review unsynced work, then select **Re-approve** and confirm. Only one device can be active per seller. Never restore a lost device. Leave the revoked test registration revoked. The pilot account combines manager, warehouse and accounts roles for testing. Production should have independent staff with the minimum roles needed.
In **Settings → Business settings**, search for a section or field. Use the tabs to switch sections. An amber dot marks each section with unpublished edits. On a phone, swipe the tabs sideways.

1. In **Customers & routes**, open each dropdown, tick the approved options and select **Done**. Keep at least one customer category. Sales channels only become available after publication. Search by town or district. Selecting individual towns restricts registrations to those names. Choose **Use all towns** to restore the district directory.
2. Enter one product or monthly target per row. Check the units on each field. For example, 100 basis points equals 1% and 100 LKR cents equals LKR 1.
3. Enter a reason and select **Review**. Resolve any highlighted fields. Compare the current and proposed values across all edited sections. Choose **Back to editing** to correct them or **Publish** to apply the revision. Server rules apply immediately and devices receive the changes on refresh.
4. Check **Revision history** if a response is interrupted. If another manager published a revision, note your changes before choosing **Discard**, then reapply the changes still needed. Drafts only last while the editor stays open.

Use **Approval centre** for decisions, history and evidence. In **Insights → Reports & targets** select a business period and export Excel or PDF. Confirm ERP totals before relying on a local estimate.
- Use the time selector for sales, conversion and route performance. Search, sort, page through records and open **Review** for details. Export the filtered rows to CSV for a spreadsheet. Print the displayed report. Visit locations open individually in maps.
- In Android Live 2.6.3 and the web app, an open shift checks for ERPNext **Material Transfer** entries while the app is open and online. After the queue syncs and any draft is finished, a submitted load, unload or cancellation refreshes the vehicle balance automatically. **Sync activity → Vehicle transfers** shows the latest still-submitted transfer per item this shift, with its time and the ledger balances before and after. **Sync & retry** checks immediately. If a different count still appears, ask the warehouse to compare the item and vehicle with the ERPNext Stock Ledger. Keep the local records and do not repeat the transfer.
- With an open and settled shift, route data also refreshes automatically once due (60 seconds, on the existing foreground checks), even if the server reports no new material transfer. This retrieves updated return decisions, invoice balances and assigned product/customer data. The queue and draft guards, server permissions, vehicle stock reconciliation and manual Sync & retry remain unchanged. Check the balance as-of time; a submitted return is not proof of a credit or approval until ERPNext reports the decision.
- Before loading or unloading a van through the management portal, confirm all devices are online, closed and synchronized. In **Van stock**, review the SKU, choose the transfer direction and quantity and verify the resulting Stock Entry. If the response is interrupted, keep the page open and retry the same transfer. Verify ERP history before starting a new request.
- **Collections** provides finance verification, cheque transitions, unique transfer matching, customer advances and allocation history. Accounts can record a bounce and independently review a credit hold. Do not clear unverified evidence.
- Review physical discrepancies and cash handover independently. Use the approval history to check for prior decisions. Restricted stock posting requires the existing authorised identity. Do not edit stock ledgers directly.
- A failed posting remains on the device. The management dashboard includes committed receipts only. Preserve the UUID and check ERPNext before manual correction. If a device is lost, revoke it immediately and reconcile with the last server acknowledgement.

## Invoice and receipt printers

For a saved field sale, use **Print receipt** for the CX80B or **Print invoice** for the Epson LQ-310. For a collection use **Print receipt**. Original and copy marks are tracked separately for each format. A provisional print includes the local reference. After sync, originals and copies show only the ERPNext document number. The app retains the local reference for reconciliation. Never repeat a sale to retry a print.

- **CX80B** defaults to an 80 mm roll. In Android, pair the Classic Bluetooth printer, then open More → Printer. Grant Nearby devices access. A single matching CX80B is selected when no device is saved. If two are paired or a printer uses a different name, select the correct device manually and test it. The Android printer uses 576-dot ESC/POS raster output. The browser uses the system print dialog.
- **Epson LQ-310** uses the complete invoice form on blank 5.5 × 11 inch continuous paper (139.7 × 279.4 mm, including tractor edges). Select this custom paper size in the driver. Use portrait, 100% scale, no added margins, and turn off browser headers and footers. Align the first perforation and check a second sheet for feed drift. Android requires an installed print service supporting this printer and paper. Alternatively use the system PDF destination and print from a connected computer.
- The application selects the layout. The system print dialog controls the physical invoice destination and browser printer selection. Check the destination before confirming. The message that a request was sent does not confirm paper delivery. On training builds documents carry a training notice.

## Multiple routes per salesperson

In Sales settings and route assignments choose a salesperson and one vehicle. Pick
the primary route and tick additional routes. The stop counts help check the areas.
A route can belong to only one enabled salesperson. Select an existing seller to
edit their routes without changing the vehicle. Have the seller sync and check out
before removing access. Refresh options if another manager changed an assignment.

At morning check-in, choose today's route. Connect to load a different area.
Only the cached route can be used offline. Finish drafts and sync pending events
before switching. A mid-duty change requires supervisor approval. A salesperson
with one route can check in without choosing. After a manager changes the list,
sync before checking in. Upgrade older mobile clients before enabling multiple routes.

Apply the custom Route Assignment DocType update on both sites before serving
the new code. With the updated app installed, run
`bench --site SITE reload-doc field_sales doctype route_assignment`.
The nullable additional_routes field holds the extra route names. Existing primary
routes and warehouse assignments remain unchanged. Roll back to single routes
before reverting to an older app version.

### Install the live portal on Android

Open https://sales.newsis.lk/ in a regular Chrome tab while online. In the Chrome menu choose **Add to Home screen**, then **Install**. Open **NEWSIS Sales** and sign in with your assigned account. Installation does not grant device approval. Start online and let the route download before leaving coverage. If installation fails, continue in the same Chrome profile and report the exact message and Android and Chrome versions. Preserve site data and any pending work.

## Field Sales 2.6

See [transaction settings, compatibility and recovery](TRANSACTIONS.md) and the [illustrated walkthrough](../../docs/release-notes/user-guide/15-field-sales/README.md).

## Field Sales 2.7.0

- During duty, open Vehicle stock → Load vehicle. The assigned vehicle and configured depot are fixed. Requested quantities reduce the local available estimate only. Pending Sync is not an ERP stock movement. A warehouse officer approves during the open shift unless management enables immediate posting under Stock & pricing. Check the Stock Entry reference before relying on the new balance.
- Saving an invoice, order or collection records a visit. Transactions at the same outlet within one hour of the preceding activity share a stop until a manual departure, new outlet or shift change. Complete a manual visit for a no-sale outcome or follow-up. Location is optional on manual visits. Attendance and financial transaction requirements are unchanged.
- Open Invoices & returns and search the original invoice. Select eligible items with a common reason, condition and destination. Use separate requests for different conditions. Other needs an explanation. Approval controls the credit note and stock. Never load damaged or expired goods into saleable stock.
- In Business settings → Payments & cheques, review the suggested banks with Accounts. Select approved banks and explicitly confirm creation of any missing ERP Bank masters. This requires ERP Bank creation permission. No bank account or ledger is created. From Live 2.7.1, connected devices automatically refresh banks and eligible checkout methods on the next device check, including during a draft or conflict. The open app checks every 15 seconds and on return. Android also caches updates when its scheduled background worker runs. Offline devices use the last saved list. If a selected bank is removed, choose an approved bank before submitting. Saved transactions keep their original bank.
- Managers can filter supervisor reports for visits, transaction links, no-sale outcomes, transfers and balances, returns and cheques. Export filtered results as CSV, Excel or PDF. A pending collection is not cleared funds.
- An invoice cancelled during the open shift can restore stock even if it was sold in an earlier shift. The app counts only verified ERPNext stock reversals for the same representative and vehicle. The next refresh applies each reversal once. For any unexplained difference, compare the physical count with the Stock Ledger before making a correction.
- From Live 2.7.3 and on the web, a failed invoice stays on the device. Independent transactions in the same shift continue to upload. The same stop, linked payments, returns, cancellation requests and shift closing wait. You can still close locally. A new shift cannot post ahead of the previous one.
- Correct the cause in ERPNext, then review the exact **Sync conflict** in **Approval centre**. After approval the online app retries the original transaction on the next check (every 15 seconds while open, on return or reconnect, or on the next scheduled Android worker run). ERPNext checks stock, valuation and permissions again. A new conflict needs a new review. Rejected records stay saved. **Sync & retry** checks immediately and cannot override a review. Never enter a second copy.

## Field Sales 2.8.0

Install the signed Live update over the existing app. Keep the same account and device. Do not uninstall or clear storage. The first launch upgrades the encrypted queue in place. After upgrading, check **Sync activity** for pending transactions, reviews, the last attempt and the next scheduled retry.

Leave a saved transaction on the device if its confirmation is missing. The app retries its original ID and checks for an existing ERPNext receipt. Independent visits can sync while linked work waits for its prerequisite. After a supervisor approves the current conflict, the original transaction retries automatically and ERPNext rechecks its terms. See the [recovery guide](../SYNC_RECOVERY_GUIDE.md) for storage problems, interruptions and device replacement.

## Field Sales 2.7.4

Keep the app open and online. It checks for ERPNext invoice cancellations on reconnect, on return to the app and during regular sync (normally every 15 seconds). The check also runs before an online collection. Cancelled bills leave Collections and customer balances even when a draft or a vehicle stock discrepancy prevents a route refresh. Review stock warnings separately.

If a selected bill disappears, clear the allocation and review the remaining invoices before saving. The app preserves existing queued transactions for normal sync or supervisor review. Do not re-enter them or clear app storage. Offline balances reflect the last information received from ERPNext.
