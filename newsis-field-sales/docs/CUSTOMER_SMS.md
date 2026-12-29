# Customer SMS

Customer delivery is off by default. The Text.lk integration runs on the ERPNext site that owns the order and payment. The SMS sender is NEWSIS.

## What triggers a message

- A newly submitted positive LKR Sales Invoice for a business customer queues a confirmation with its number, invoice date, total and private 24-hour PDF link. Cash and credit both qualify. Drafts, returns, opening balances, website buyers and historical invoices are excluded. No automatic due-date or overdue SMS is sent.
- Invoice notices and payment receipts use separate event keys in the existing Payment outbox category. The reference identifies the source voucher. If the sale also submits a Payment Entry, expect a separate payment receipt. Never resend either message solely because the other has not arrived.

- Submitting a positive LKR Customer Receive Payment Entry queues one confirmation. The worker checks the current Payment Entry and attaches a link to a single PDF containing the submitted sales invoices with positive allocations for that company and customer. A pure advance gets a payment confirmation without an invoice link.
- The first successful import of a submitted website Sales Order queues an order confirmation for the shipping phone. Drafts, cancelled orders, later syncs and replayed imports do not create confirmations. Without a shipping phone the worker uses the customer's saved mobile. Missing, ambiguous or invalid recipient data goes to Review.
- In ERPNext Desk, open **Accounts Receivable**, choose the company and one Customer in **Party**, then select **Send balance SMS**. Check the current full outstanding amount, edit the mobile if needed and choose **Send SMS**. Editing the number here leaves the Customer unchanged. The preview always uses today's full LKR balance, regardless of historical dates and other filters on the screen. The server checks it again on confirmation and before dispatch. One balance request per company, customer, amount and business day prevents repeat clicks. A changed balance requires a new preview.

The report action requires an Accounts User, Accounts Manager or System Manager with access to the report and both records. The customer mobile is preferred, with a single unambiguous route-stop number as fallback. A one-off override must belong to the selected customer.

## Website confirmations in QTS Commerce

Open **Orders → Order details → Order confirmation SMS** in Medusa Admin. The panel shows the last four digits, attempt count and last update in Sri Lanka time. Refresh reads the saved status. It never sends a message.

| Status | What staff can do |
| --- | --- |
| Awaiting sync | Wait for ERPNext to receive the order. Check commerce reconciliation if this persists. |
| Not sent | For a confirmed order without a matching outbox record, check that no earlier service sent it, then use **Send confirmation**. There is no automatic backfill. |
| Queued or Sending | Wait for the scheduler. |
| Accepted | The gateway acknowledged the message. Wait for the delivery report. |
| Delivered | Text.lk confirmed delivery. No further send is offered. |
| Failed | Check the masked recipient. Use **Resend SMS** and confirm the order and mobile suffix. |
| Needs review | Check the original message in Text.lk. Uncertain responses, interrupted requests and validation problems require reconciliation. |

Only authorised staff can request a send. The server checks the submitted ERPNext order, matching Medusa ID, active status, LKR total and saved shipping number. Each confirmation applies to the displayed attempt only. An order update, a second click or another staff member's successful request can invalidate it. Refresh before trying again. The history records staff IDs, times and the previous provider reference. These requests leave payment, fulfilment and order status unchanged.

## Activation for a separately approved release

1. Deploy the matching custom apps and commerce consumer. Back up the site and run the site's normal Bench migration for the NEWSIS Customer SMS DocType and scheduler hook. Restart workers and reload Desk. Confirm the site timezone is Asia/Colombo.
2. Confirm the SMS provider has approved NEWSIS. Verify the private invoice portal route, HTTPS, PDF renderer and reporting permissions on an isolated site. Check that the production reverse proxy accepts the receipt page and POST and that it does not log request bodies. Keep the legacy SMS queue drained before switching providers.
3. Provision the private site configuration object `newsis_sms` through the secret manager. Set `company` to the exact ERPNext company name, store the Text.lk token in `token`, and leave `enabled` false until separately authorised. Only boolean true with both values present activates the feature. Keep credentials out of Git, command history and client settings. Use an approved test recipient before enabling customer traffic.
4. Use the operator-managed release path for the new DocType and backend Compose configuration. Create a dedicated, enabled ERPNext API user with no operational roles. Set its user ID as `newsis_sms.commerce_user`, and list authorised Medusa user IDs in `newsis_sms.resend_users`. An empty list permits viewing only. Store this service user's API key and secret as `NEWSIS_SMS_ERP_TOKEN` in the private Medusa runtime, in Frappe's `key:secret` format. Recreate the backend with that environment, publish its matching Admin build and confirm access to the restricted Frappe method on `https://portal.newsis.lk` over HTTPS. The ERP admin host rejects service users. Never put this value in a frontend build.
5. Confirm the scheduler processes NEWSIS Customer SMS every minute. For accepted website messages with provider IDs, it checks [Text.lk delivery status](https://text.lk/docs/view-sms/) at most once every five minutes for 48 hours. Unknown reports or unavailable lookups leave the message Accepted. Reconcile these with Text.lk before taking any action. Ambiguous sends are never retried automatically. Disabling the setting stops new sends and PDF access. Review pending entries before reactivation.

Invoice links are private bearer links. Anyone holding one may access that PDF for up to 24 hours. A changed customer mobile, cancelled source payment or invoice, or changed invoice selection invalidates the download. Only the token digest and encrypted temporary PDF are saved. The scheduler purges expired link data. The staff invoice endpoint retains its existing permissions.

## Checks

Use only a disposable sales-test.local site. Run the Field Sales integration suite including `newsis_field_sales.tests.test_customer_sms`. Run `python3 -B -m unittest discover -s newsis_sidebar/tests -p test_order_sms.py` from the repository root. The tests use synthetic data and stub outbound delivery.
