# NEWSIS Android field sales pilot

**Status — Implemented in part.** See the [current rollout status](../newsis-field-sales/IMPLEMENTATION_STATUS.md), [manager and seller guide](../newsis-field-sales/docs/OPERATIONS.md) and [test matrix](../newsis-field-sales/REQUIREMENTS_TRACEABILITY.md). This page preserves the original requirements. Production browser access, device approval and financial posting are separate controls. The Android build remains for training. The requirements come from the NEWSIS Field Sales App Developer Requirements workbook (40 requirements, 13 acceptance tests and 10 open decisions). The workbook remains the detailed reference.

## Scope

Replace field bill books and Excel re-entry with an Android app that can bill and print without internet access. ERPNext owns customers, stock, invoices, payments and accounting. Medusa continues to handle the online shop and checkout. Implement any new ERPNext records and endpoints in a custom Frappe app.

Start with one salesperson, one Android device, one route, one vehicle warehouse and a limited catalogue and customer list. LORRY 1 DAG is a candidate for the pilot. Confirm the vehicle before loading stock.

## A working day

1. **Prepare the route.** Transfer goods from finished stock to the vehicle in ERPNext. Download assigned customers, route, catalogue and approved prices to encrypted local storage.
2. **Start work.** Authenticate the salesperson and confirm the route. Record a timestamped selfie, GPS coordinates and accuracy. Block billing until the current workday has a valid check-in. Offline check-ins must capture the same evidence locally and sync later.
3. **Visit a shop.** Show directions, customer details, credit limit, outstanding balances and invoice history. Capture the shop photo, time, GPS and outcome. Use a text label alongside each colour for purchased, no purchase or stock issue, and closed.
4. **Bill and collect.** Apply approved prices, discounts and taxes. Print immediately on a mobile POS printer. Record cash, bank transfers, cheques with photos, or credit sales. Support partial payments and preserve the link to each invoice.
5. **Process returns.** Record the reason, quantity and original invoice where available. Separate saleable goods from damaged goods. Photograph damage and route it to inspection, outside saleable vehicle stock.
6. **End work.** Review invoice count, sales, collections by payment method, returns and unsynced records before signing off with a selfie, time and GPS.

## Records and controls

- Give each offline event a durable unique ID. Print a temporary reference until ERPNext confirms the official invoice number. Keep both references linked. Retry records and photos automatically and show pending, syncing, synced or failed status.
- Validate permissions, check-ins, prices and vehicle stock on the server. Prevent duplicate invoices, payments and stock movements on retry. Keep conflicts visible for authorised resolution and audit changes by user and time.
- Restrict each salesperson to assigned customers, routes, own activity and vehicle stock. Give managers authorised team reports. Limit finance, warehouse and administrator access to their duties. Keep administrator credentials off devices.
- Use ERPNext Sales Invoice, Payment Entry, Stock Entry and returns or credit notes. Extend route, visit and check-in records as needed. Show managers sales, attendance, visit outcomes, collections, balances, returns and vehicle inventory.
- The workbook marks alphabetical customer lists, payment SMS and expiring invoice links as lower priority. Send SMS only after successful recording. Distinguish pending cheques from cleared payments. Links should support revocation and reissue and expire within three months.

## Decisions before development

| Workbook IDs | Confirm |
| --- | --- |
| OD-001–002 | Installed ERPNext build, hosting and API compatibility. Test the actual printer model and connection protocol. |
| OD-003–004 | Price lists, tax and discount rules, and when a cheque counts as cleared. |
| OD-005–007 | Yellow visit label, SMS provider, sender, languages and costs, and what customers can access through invoice links. |
| OD-008–009 | Photo and GPS notice, access and retention. Decide how to handle offline sales beyond downloaded stock. |
| OD-010 | Confirm whether one payment can cover several invoices. FR-021 requests it, while OD-010 leaves it open. |

## Pilot acceptance

Run AT-001 through AT-013 from the workbook. Include check-in enforcement online and offline, immediate offline printing, reconnecting repeatedly without duplicates, payment reconciliation, photo uploads, cross-route access denial, visits, damaged returns and sign-off. Test link expiry and SMS timing when included. Reconcile physical stock and collections against ERPNext before expanding the pilot.

Expected handover includes the Android build and source, custom Frappe app, deployment and API notes, test evidence and a user guide.
