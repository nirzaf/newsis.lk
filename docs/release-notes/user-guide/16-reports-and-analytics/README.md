# Reports and analytics

[Release Notes](../../README.md) › [User Guide](../README.md) › Reports and analytics

Managers use the Field Sales dashboard to compare the shift with committed ERP records. Accounts and warehouse users need the corresponding reviewer access for actions. An empty view may reflect permissions or a device still offline.

## Review attendance and working hours

1. Sign in as an authorised manager and open **Attendance → View attendance** for the correct person and day.
2. Read the Sri Lankan check-in and check-out times. For an open shift read the last refresh time. Refresh before reporting elapsed time. Hours include breaks.
3. Inspect each Google Maps link individually. Select an available selfie to enlarge it. An absent selfie is allowed. Check missing GPS or a missing close with the seller and the queue.
4. Keep staff evidence private. Do not use elapsed time alone to calculate pay. For example, 08:00 to 17:00 gives nine elapsed hours even with a lunch break.

![Attendance review in a synthetic dashboard with no selfie](../../assets/field/manager.png)

## Review and export a day

1. Check the time selector and last update in **Field overview**. Compare sales, invoice count, shifts and visits with a sale. A dash is insufficient data for a rate.
2. Choose a page in the sidebar or switch tabs within the current group. Search records and select a column heading to sort. Page through matches and use **Review** to see the source details. Check individual visit locations when needed.
3. Select **CSV** for filtered rows or **Print** for the displayed report. Verify the period and row count before storing the report in restricted storage.
4. For a missing transaction, check the seller's pending queue before treating the dashboard as final. Reconcile with [the close checklist](../21-end-to-end-workflows/README.md).

Under **Insights**, open **Reports & targets** to choose a date range, compare performance with targets and export Excel or PDF reports. Open **Stock & credit** to check negative vehicle stock and credit exposure on the latest 100 submitted invoices with exceptions. These balances reflect the time of posting.

| Tab | Check | Follow up |
| --- | --- | --- |
| Sales activity | Invoice references and values | Reconcile duplicates by original ID |
| Routes | Team coverage | Confirm assigned stops |
| Attendance | Shift and elapsed time | Review both GPS points |
| Visits | Shop and result | Compare visits producing a sale |
| Van stock | Packs remaining by vehicle | Count before transferring |
| Collections | Method and clearing state | Obtain bank evidence |
| Receivables | Outstanding invoices | Exclude credits from collections |
| Settlements | Cash and stock differences | Recount before approving |
| Devices | Pending, active or revoked | Verify the operator |

## Reconcile online reports

1. In **Admin → Orders** filter the same period and status. Choose **Export** and select only necessary fields.
2. Compare the order and payment timeline with **Sales → Sales Order**, **Delivery Note** and **Accounts → Sales Invoice** and **Payment Entry**. Align time zones, currency, partial deliveries and refunds.
3. Record unresolved differences in the approved exception log. A sales order, a billed amount and cash received are different measures. The shop's tag manager is not an accounting ledger.

[Field Sales](../15-field-sales/README.md) · [Sync records](../13-erpnext-integration/README.md) · [Admin controls](../admin-reference.md)

---

[← Previous · Field Sales from check-in to settlement](../15-field-sales/README.md) | [Back to User Guide](../README.md) | [Next · System configuration →](../17-system-configuration/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
