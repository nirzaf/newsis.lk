# Empty bottle returns

Representatives record empty bottles collected from customers during billing. The customer-specific return value reduces the amount payable, the bottles go into the vehicle's empty bottle stock, and the representative sends them to the factory Bottle Store. A storekeeper counts them before receipt, and only bottles approved after inspection become available to manufacturing.

The feature stays hidden and inactive until a System Manager enables **Bottle Return Settings**. Until `bench migrate` creates the new DocTypes, every hook returns without effect.

## Flow and ERPNext documents

| Step | Who | App action | ERPNext result |
| --- | --- | --- | --- |
| 1 | Representative | Enters bottle size, quantity and an editable value at checkout. Works offline. | Queued inside the same `sale` outbox event as the invoice, keyed by the event UUID. |
| 2 | ERPNext on sync | Posts the invoice, then the bottle credit and receipt in the same request transaction. | Sales Invoice (gross). Journal Entry, voucher type Credit Note: Dr Bottle Return Credit account, Cr customer receivable against the invoice. Stock Entry Material Receipt into the vehicle's empty bottle warehouse. A **Bottle Return** record holds the audit fields. |
| 3 | Representative | Sends bottles from **More → Empty bottles**. Works offline (`bottle_transfer` event). | Stock Entry Material Transfer: vehicle empties → bottles in transit. **Bottle Transfer** in *Pending Acceptance*. |
| 4 | Storekeeper | Counts the bottles on the management **Bottle returns** page. Accepts the counted quantity, or rejects the whole transfer. | Accepted quantity: Material Transfer transit → awaiting inspection. Shortage: Material Issue from transit to the adjustment account. Excess: Material Receipt into awaiting inspection. Rejection: Material Transfer back to the vehicle empties. |
| 5 | Storekeeper | Records an inspection: approved and rejected quantities. | Approved: Material Transfer awaiting inspection → Bottle Store. Rejected: transfer to the rejected warehouse, or Material Issue when none is configured. **Bottle Inspection** record. |
| 6 | Production | Issues bottles through the normal ERPNext manufacturing process. | Only from the approved Bottle Store. |

Retries never duplicate effects. The sale and transfer use the existing outbox replay check on the event UUID, and each Bottle Return and Bottle Transfer is named by that UUID. Storekeeper acceptance is keyed by the transfer and inspection by a UUID generated once per form, so a retried click returns the first result.

## Controls

- An edited value applies to one invoice. The master base value changes only through `bottle_value`, which requires Field Sales Manager. Bottle Type tracks changes.
- Each Bottle Return Item records the base value the device showed, the master value at posting, the edited value, the difference, quantity, credit and an optional reason. The header records customer, invoice, representative, sales person, vehicle, time, credit voucher and stock entry.
- The credit can never exceed the invoice total, and cash, credit notes, other payments and bottle credit together cannot exceed it.
- Only Field Warehouse Officer accepts, rejects or inspects, and never for their own transfer.
- `guard_stock_entry` blocks any Stock Entry that moves a bottle item out of, or into, a vehicle empties, transit or awaiting-inspection warehouse unless the bottle workflow itself submits it. `guard_work_order` blocks Work Orders that source bottles from those warehouses. Cancelling a bottle workflow Stock Entry or credit Journal Entry outside the workflow is blocked.
- Reversal (`bottle_reverse`, manager only, not the representative who posted it) cancels the credit Journal Entry and the vehicle receipt exactly once and keeps the record as *Reversed*. Cancelling the Sales Invoice runs the same reversal. If the bottles have already left the vehicle, the reversal stops and asks for the transfer to be dealt with first.

## Setup

1. Check the item master. Create or reuse one stock item per physical bottle specification (suggested `PKG-BTL-005`, `-010`, `-060`, `-100`, `-200`). Keep them non-sales, no batch or serial number.
2. Create a **Bottle Type** for each item with the size in ml and the base return value.
3. Create warehouses: one empty bottle warehouse per sales vehicle, bottles in transit, Bottle Store awaiting inspection, Bottle Store (approved) and optionally rejected bottles. None may be a sales vehicle, finished goods or damaged goods store.
4. In **Bottle Return Settings**, map each vehicle to its empty bottle warehouse, select the warehouses, a Bottle Return Credit account (expense), a bottle stock adjustment account, a cost centre and the valuation mode, then enable.

## Valuation

The customer credit is an expense posted to the Bottle Return Credit account. It is never used as stock cost.

- **Zero** (default): returned bottles enter stock at zero value. Under perpetual inventory this posts no stock GL. Bottles received at zero dilute the moving average cost of purchased bottles of the same item code in the Bottle Store.
- **Fixed rate per bottle type**: bottles enter at the Bottle Type valuation rate. The receipt debits stock and credits the Bottle Return Credit account, so the net expense is credit minus stock value. Excess bottles use the same rate against the adjustment account.

NEWSIS accounting must approve the valuation and tax treatment before enabling the feature on the live site.

## Reports

`bottle_report` (management **Bottle returns** page): vehicle bottle stock, customer bottle returns, bottle transfers, Bottle Store balance by status, return value overrides and manufacturing issues from the Bottle Store.

## Tests

- `newsis_field_sales/tests/test_bottle_rules.py`: pure rules. Runs anywhere with `python3 -m unittest newsis_field_sales.tests.test_bottle_rules` from `newsis_field_sales/`.
- `newsis_field_sales/tests/test_bottle_returns.py`: spec section 10 end to end on the isolated `sales-test.local` site, after `pilot.seed_bottles()`.
- `tests/bottles.test.ts` and `tests/bottle-desk.test.tsx`: device engine, offline queue, print layout and storekeeper page.
