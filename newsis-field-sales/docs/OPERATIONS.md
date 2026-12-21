# Training guide

## Choose a workspace

**Try a sample route** opens Kandy North with four fictional shops and simulated evidence. Changes stay in this browser or WebView. **Sign in** uses the isolated ERP training site with two customers, three products and a single vehicle. Do not enter live customer information. Do not use an existing ERPNext administrator password here.

## Salesperson

1. On the designated Android device, sign in online using your pilot seller account. The first request creates a pending registration. Have the manager approve it from a separate browser. Sign in again, confirm your assignment, check prices and count the stock. Use the same device for all later work.
2. From **Home**, select **Check in**. Confirm quantities and capture a fresh selfie and location. Android may ask you to choose the front camera. Report any incorrect opening balance before starting the day.
3. In **Customers**, search a stop, inspect outstanding invoices and open directions. Record shop visits with a time, photo, position and outcome. A new shop needs a unique phone, name, address, picture and pin. New customers start with no credit allowance.
4. In **Sell**, choose a customer. Search, scan or filter products and set whole pack quantities. Review the invoice, select cash, credit or mixed settlement, and confirm once. Use the saved draft for interrupted work. Print from the saved invoice. A provisional reference remains linked to the ERP invoice after sync.
5. From **Collections**, choose the customer and allocate the amount across outstanding invoices. Record unallocated advances only under the applicable company policy. Attach transfer evidence or both cheque faces with bank, branch, number and date. Pending evidence does not settle an invoice. Print the collection receipt as needed.
6. Use invoice history to return eligible goods. Choose the reason, item, quantity and condition. Photograph damage. Good returns can replenish saleable stock. Damaged returns go to separate inspection inventory.
7. Before **Check out**, review total sales, cash, pending events and the van count. Declare the actual handover, record a reason for differences and capture closing evidence. Reconnect and verify the queue drains. Compare ERP references and physical handover with a manager.
8. When a print fails, check pairing, paper width and battery and reprint the saved document. Do not make a second sale. For an unsent event, keep the device intact, correct the cause with a supervisor and retry the same UUID. Never clear application data, uninstall or create a replacement invoice to clear a pending record.

## Management

Use a desktop or tablet browser with the manager pilot account. Under **Devices**, search the pending seller, review the device identifier and confirm it directly with the operator before approval. Leave the revoked test registration revoked. The pilot account combines manager, warehouse and accounts roles for testing. Production should have independent staff with the minimum roles needed.

- Use the time selector for sales, conversion and route performance. Search, sort, page through records and open **Review** for details. Export the filtered rows to CSV for a spreadsheet. Print the displayed report. Visit locations open individually in maps.
- Before loading or unloading a van, confirm all devices are online, closed and synchronized. In **Van stock**, review the SKU, choose the transfer direction and quantity and verify the resulting Stock Entry. If the response is interrupted, keep the page open and retry the same transfer. Verify ERP history before starting a new request.
- **Collections** permits authorized verification of transfers and cheque transitions. A pre-clearance bounce has no Payment Entry to reverse. Escalate post-clearance disputes to accounts. Never mark an unverified receipt as cleared.
- Review **Settlements** against counted goods and cash. Have a manager recount, explain and approve a genuine physical difference. The correction creates Stock Reconciliation. Resolve cash differences with accounts. Do not directly edit inventory balances.
- A failed posting remains on the device. The management dashboard includes committed receipts only. Preserve the UUID and check ERPNext before manual correction. If a device is lost, revoke it immediately and reconcile with the last server acknowledgement.
