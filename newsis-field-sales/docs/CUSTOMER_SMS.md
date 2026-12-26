# Customer SMS

Customer delivery is off by default. The Text.lk integration runs on the ERPNext site that owns the order and payment. The SMS sender is NEWSIS.

## What triggers a message

- Submitting a positive LKR Customer Receive Payment Entry queues one confirmation. The worker checks the current Payment Entry and attaches a link to a single PDF containing the submitted sales invoices with positive allocations for that company and customer. A pure advance gets a payment confirmation without an invoice link.
- The first successful import of a submitted website Sales Order queues an order confirmation for the shipping phone. Drafts, cancelled orders, later syncs and replayed imports do not create confirmations. Without a shipping phone the worker uses the customer's saved mobile. Missing, ambiguous or invalid recipient data goes to Review.
- In ERPNext Desk, open **Accounts Receivable**, choose the company and one Customer in **Party**, then select **Send balance SMS**. Check the current full outstanding amount, edit the mobile if needed and choose **Send SMS**. Editing the number here leaves the Customer unchanged. The preview always uses today's full LKR balance, regardless of historical dates and other filters on the screen. The server checks it again on confirmation and before dispatch. One balance request per company, customer, amount and business day prevents repeat clicks. A changed balance requires a new preview.

The report action requires an Accounts User, Accounts Manager or System Manager with access to the report and both records. The customer mobile is preferred, with a single unambiguous route-stop number as fallback. A one-off override must belong to the selected customer.

## Activation for a separately approved release

1. Deploy the matching custom apps and commerce consumer. Back up the site and run the site's normal Bench migration for the NEWSIS Customer SMS DocType and scheduler hook. Restart workers and reload Desk. Confirm the site timezone is Asia/Colombo.
2. Confirm the SMS provider has approved NEWSIS. Verify the private invoice portal route, HTTPS, PDF renderer and reporting permissions on an isolated site. Check that the production reverse proxy accepts the receipt page and POST and that it does not log request bodies. Keep the legacy SMS queue drained before switching providers.
3. Provision the private site configuration object `newsis_sms` through the secret manager. Set `company` to the exact ERPNext company name, store the Text.lk token in `token`, and leave `enabled` false until separately authorised. Only boolean true with both values present activates the feature. Keep credentials out of Git, command history and client settings. Use an approved test recipient before enabling customer traffic.
4. Confirm the scheduler processes NEWSIS Customer SMS records. System Managers can inspect Pending, Sending, Accepted and Review. Accepted means the gateway acknowledged the request. Check the gateway for delivery. Review failures, stale data, unexpected recipients and interrupted requests there before any manual intervention. Ambiguous sends are never retried automatically. Disabling the setting stops new sends and PDF access. Review pending entries before reactivation.

Invoice links are private bearer links. Anyone holding one may access that PDF for up to 24 hours. A changed customer mobile, cancelled payment or invoice, or changed invoice selection invalidates the download. Only the token digest and encrypted temporary PDF are saved. The scheduler purges expired link data. The staff invoice endpoint retains its existing permissions.

## Checks

Use only a disposable sales-test.local site. Run the Field Sales integration suite including `newsis_field_sales.tests.test_customer_sms`. Run `python3 -B -m unittest discover -s newsis_sidebar/tests -p test_order_sms.py` from the repository root. The tests use synthetic data and stub outbound delivery.
