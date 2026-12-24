# NEWSIS Sales Rep App · Developer Brief v2

Historical implementation notes. The [client decisions](requirements/CLIENT_DECISIONS.md) and [current operating rules](requirements/BUSINESS_RULES.md) supersede the settings and behaviour described below.

This implementation extends the existing browser portal and Capacitor Android app. The Android package remains a training build. Publishing a web release does not distribute an APK. The existing registered device ID, account isolation, encrypted local database, pending UUIDs and approval checks remain in place.

## Using the updated screens

1. Sign in on an approved device. Open **Sync activity** to check the last route download, upload state and ERP references. Before switching routes, close the current shift and finish or clear the draft. Sync pending work. Start the assigned tour with the current stock count and the required attendance evidence. A route QR scan supplements existing checks.
2. Use **Customers** to search by contact or area and review stops in route order. Search before adding an outlet. Choose only configured towns, categories and channels. A new outlet either follows the existing cash-only rule or waits for an authorised office user to enable the disabled Customer in ERPNext. After approval, download the route again.
3. Open **Sell**, choose a customer and add products. For items with a case conversion, expand **Cases & pieces** and apply the quantity. Six pieces per case means one case plus two loose pieces adds eight stock units. The selling price, fixed discount and tax apply per piece. Percentage discounts use the existing company limit. Free issues share the available quantity.
4. Review the cart. **Sales invoice** uses the current direct-billing process. When enabled, **Normal order** and **Special order** use separate Sales Order requests. Set the requested delivery date and provide a reason for a special order. An order receipt is neither an invoice nor a payment. **More → Sales orders** shows local requests and the latest downloaded ERP status. A submitted ERP order may reserve available stock. Refresh stock and resolve differences before further billing.
5. At checkout, compare the last ERP balance with the proposed payment and projected balance. In Collections, allocate the invoice amounts first. Record an advance separately from a split collection. Never enter a card number, PIN or security code. Use only the approved terminal transaction reference. The app does not process a card charge. Finance clears each noncash line independently. Refresh route data to see clearance.
6. Reopen invoices under **More → Invoices & returns**. A provisional number or recorded amount is a local record. Keep the device until ERPNext acknowledges it. Historical ERP invoices print as copies using their saved amounts. Share the reference and total only when permitted and only with the intended recipient. Use the original invoice for good and damaged returns. Existing inspection and photographic requirements apply.
7. Record visits separately from sales. New outcomes require a note. The optional survey, competitor and display fields are saved with the existing visit evidence. Keep personal information out of notes and photos.
8. Open **Reports** on Home or **More → Summary & reports**. Posted totals use the current and previous calendar months by ERP posting date, net of submitted returns. Collections count submitted receipts only. The report covers this seller, current route, warehouse and assigned customers. Activity and attendance history come from retained device records. Device totals include unsynced work. Never add them to posted totals. Ageing uses the downloaded due date and outstanding amount.
9. Reconcile stock and cash at duty off. If sync pauses, preserve the device. Review the blocked record with the office and correct the underlying issue before **Sync & retry**. Retry keeps the same transaction ID. Never re-enter a disputed transaction or clear app data to resume sync.

## Administrator settings

Use the existing ERPNext site configuration mechanism. The optional `field_sales_mobile` object is read on the server. Omit settings to keep optional actions disabled. A site administrator should apply approved values between shifts after the prior queue is clear. Roll out compatible server code before clients, then refresh assigned data. The device receives a filtered subset. Existing live posting, role, price list, credit, warehouse, stock, GPS, selfie and device checks still apply.

| Setting | Meaning |
| --- | --- |
| `orders`, `specialOrders`, `submitOrders` | Explicit booleans. Orders start as drafts. Only normal orders can be submitted automatically when authorised. Special orders stay in ERPNext for office review. |
| `towns`, `categories`, `channels` | Lists of approved labels. A configured list makes selection mandatory. A selected town permits a linked primary Address. The route stop retains the entered address. |
| `outletApproval` | Requires office activation before a newly registered shop is available. NIC and BR data are blocked. |
| `routes` | Map keyed by assigned ERP route. Each entry can specify `sequence` as ordered Customer IDs, `driver`, `helper` and an optional private `qr` value. Only already assigned customers appear. QR proofs are verified during upload. |
| `targets` | Map from ERP Sales Person name to monthly LKR cents. No inferred target period from legacy data. |
| `productiveCall`, `coverage` | Choose `outlet-day` or `invoice`, and `productive` or `visited`. Defaults use the first value of each pair. Management must approve KPI formulas before formal use. |
| `outcomes` | Optional list of `stock_available` and `non_usable`. Explain the observation in the required note. |
| `competitor`, `surveys`, `displays` | Boolean for competitor observations and lists of approved questions and display checks. These use the existing private visit attachment and restricted transaction record. |
| `checkoutMethods` | Optional list of `Bank`, `Cheque`, `Card`. Bank and cheque require ERP Bank master records. Existing collections remain separate. |
| `splitPayments` | Enables one line per method. Cash allocates first. Unverified amounts remain outstanding for credit checks. |
| `cardMode` | Approved, enabled ERP Mode of Payment with a single company-specific LKR bank ledger. Card records require a terminal reference and finance review. |
| `share` | Allows a minimal summary for a confirmed, downloaded invoice via the share sheet. |
| `recoveryDevices` | Administrator-approved device list. Online approval is checked again for encrypted draft backup and restore in the same shift. Any new event expires the backup. Restore requires an empty cart. No raw database replacement, cross-device export or posted ledger restoration. |

Set case sizes on the item's ERP UOM conversion table using CS or Case. Only an unambiguous integer conversion greater than one enables case input. Each download uses the company's existing selling price list. A valid assigned-customer rate takes precedence. Ambiguous rates block sales. Checkout validates the current unit price, case size and policy on the server.

## Verification and sign-off

| Workbook tests | Local proof | Remaining acceptance |
| --- | --- | --- |
| AUTH-01, SEC-01 | Disposable Frappe role, assignment, device, registration and denial tests. Mocked browser session checks. | Actual user onboarding and password reset email delivery. |
| DASH-01, KPI-01 | ERPNext posting reconciliation and synthetic KPI, coverage, cancellation and ageing tests. | Management sign-off on targets, periods and KPI definitions. |
| ATT-01, ROUTE-01 | Route order, scoped crew data, attendance evidence, offline QR proof and duplicate requests. | Field GPS, camera, approved QR signage and staff notice. |
| CUST-01, ITEM-01 | Controlled outlet, duplicate, linked Address and Contact, approval, customer rate, barcode, case size and stock checks. | Load approved master lists and validate a sample route. |
| ORD-01, INV-01, PAY-01, RET-01 | Real disposable ERP controllers for orders, invoicing, payment clearance, retry, returns and stock. | Finance and stock owner acceptance with approved mappings. |
| OFF-01, SYNC-01, SYNC-02 | Browser reload, offline queue, replay, conflict, storage failure and native encrypted queue tests. | Long offline shifts and managed device recovery drill. |
| PRINT-01 | Rendered browser layouts and emulator checks. | Pair and inspect actual CX80B and Epson LQ-310 output. |

Run the six Frappe modules `test_route`, `test_outlets`, `test_reporting`, `test_tour`, `test_payments` and `test_payment_flow` using the guarded [disposable site procedure](../newsis_field_sales/README.md). Use only the synthetic sales-test.local site. The original workbook remains unchanged.
