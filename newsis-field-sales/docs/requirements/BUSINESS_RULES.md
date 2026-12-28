# Field Sales operating rules and pilot

The [approved decisions](CLIENT_DECISIONS.md) supersede earlier pilot guidance. Use the [implementation matrix](IMPLEMENTATION_MATRIX.md) and [acceptance scenarios](ACCEPTANCE_TESTS.md) together. Q21 and Q22 include the client's instruction to capture location automatically at the selfie. Keep all pilot transactions in an isolated site with synthetic accounts, routes, contacts and inventory.

## Rules that interact

|Decisions|Rule at the point of use|Regression coverage|
|---|---|---|
|Q39|A sale of 15 eligible pieces from 10 warns and shows −5. Invoice posting respects ERPNext item, warehouse, serial, batch and valuation controls. A blocked voucher stays pending for review. Never switch on global negative stock as a workaround.|sale-rules.test.ts, mobile.spec.ts, FieldSalesTest.kt, test_sales_rules.py|
|Q49–Q55, Q75, Q122|An approved online customer may exceed the individual credit limit with a recorded warning. An unpaid overdue invoice needs a one-use exception. A bounced cheque needs finance clearance. Cash is still possible. Apply the offline limits independently.|test_sales_rules.py, test_payment_flow.py, mobile.spec.ts|
|Q57, Q64–Q66|No new card tender. Preserve historic entries. Bank transfers need evidence and a unique bank reference. A legacy bank receipt may need its actual reference entered by finance before clearance.|payments.test.tsx, test_payments.py, test_payment_flow.py|
|Q66, Q72–Q75|A received cheque reduces the operational amount due. ERP due remains separate until settlement. Deposit and clearance must never double-count it. Bounce releases the reservation or reverses clearance once. The credit hold survives a rejected review.|test_payment_flow.py, payments.test.tsx, collections-desk.test.tsx|
|Q40–Q46|The 2.6 instruction supersedes new Special Orders. Use direct Sales Invoice or Pre Order (ordinary ERP Sales Order). Preserve legacy requests for authorised rejection with a reason. Never convert or resubmit them.|orders.test.ts, test_sales_rules.py|
|Q19, Q20, Q67, Q68|Check opening stock. A closing count is optional. Always declare cash for accounts handover. Count physical goods separately from order reservations. Submit differences to the approval centre.|test_business.py, test_route.py|
|Q15|Stage an approved destination for this open shift. A download leaves the old route active. Accept the switch only with the first valid destination event after the device drains its queue. Keep the original route for each receipt, visit and target.|test_field_requests.py, test_reporting.py, reporting.test.tsx, sync.test.ts|
|Q82–Q85|Refresh only the net difference in approved posted returns and replacement issues for this vehicle and shift. Repeated downloads leave counts unchanged. Stop for review on any unexplained stock difference.|test_returns.py, sync.test.ts|
|Q16, Q17|Crew entry is optional. A stock movement still requires a valid assigned inventory location. Two vehicles keep separate balances.|test_tour.py, test_business.py|
|Q21–Q26|Duty events need a selfie and a current GPS fix. Visits and transactions also capture location. No QR scan, geofence or continuous tracking is required.|attendance.spec.ts, sync.test.ts, test_tour.py, test_business.py|

## Management

1. Open **Business settings** as a sales manager. Review approved channels, towns, categories, enabled visits, survey questions, checklists and authority groups. Removing a question retires it on the next download. Historic answers stay on the original record.
2. Set ERP customer credit limits and approved prices in ERPNext. Set product discount ceilings in basis points and free quantities in pieces. Dates use Asia/Colombo. Enter money settings in LKR cents. The default credit period is 30 days. The cheque ceiling is 120 calendar days from collection. ERPNext remains authoritative for ledger effects.
3. Confirm the company, accounts and separate saleable and damaged inventory. Set a separate expired warehouse if required. Keep approval and inspection before credit, replacement or restock. Accounts handles a cash disbursement after inspection. Do not use a second sale to settle a replacement.
4. Configure monthly targets by dimension and choose active management recipients and a Colombo delivery time. Recipients are initially empty. Reports use submitted documents, subtract returns and distinguish provisional estimates. A replacement offsets the corresponding return without adding a new call. Confirm actual deliveries with the scheduler and approved mail service.
5. Check the printer, width, original count and company bank instructions. Default to CX80B at 80 mm and a single original. Use Epson LQ-310 with the matching sheet driver. Offline prints carry PROVISIONAL. Confirm the recipient before sharing.
6. Reconnect within 12 hours. No numeric offline caps or approved channel names were supplied in the decisions. Retain existing approved values. With no separate transaction ceiling, zero disables the additional amount cap. **Offline credit defaults to zero** until management sets a positive allowance. Never infer a credit allowance from the online exception. Protect the ERP site encryption key and restrict backups.
7. Publish a reasoned change. A new immutable revision takes effect on save. Old clients must refresh to receive it. A stale edit must reload before resubmission. Review the revision history for actor, effective time and previous and new values. To reverse an edit, publish the approved prior values as a new revision. Deployment switches, secrets, ERP roles, fixed formulae and mandatory controls stay outside this editor.
8. Use **Approval centre** to review the reference, requester, reason, history and available evidence. Reviewers must be independent of requesters. Rejection needs a reason. The posting gate, current state and permitted roles are rechecked when applying a decision. Production inventory corrections retain the existing restricted posting permission. A supervisor must review sync conflicts. Retry the original UUID after resolving the cause. A rejected conflict retains its pending work.

## Data care

Employee selfies, outlet photographs and GPS evidence expire after 90 days by default. Use legal hold for applicable obligations. Keep pending uploads, needed evidence, reconciliation history and financial records. Review HR sync status after duty closure. Resolve unavailable HRMS, employee mapping or an existing conflicting attendance record before retry. Never make a second attendance record to clear a warning.

Encrypted recovery covers only work that reached the backup service. Keep the old device intact when possible. On replacement verify the owner, approve the new device, revoke the old registration, restore the queue and compare the original IDs and ERP references. If a transaction never reached the server, keep its original device and escalate. Do not clear local data or repeat the sale.

## One-person-per-role pilot · Q130

|Participant|Exercise|Sign-off evidence|
|---|---|---|
|One field salesperson|Two routes, registration, opening count, 15 from 10, approved excess credit, offline receipt, pending checkout and replacement|Same transaction IDs after restart, one provisional copy and one confirmed ERP result|
|One supervisor with sales manager role|Review duplicate, route, price, order, cancellation, overdue exception and sync conflict. Reject with reason and reconsider a corrected submission.|History, denied self-approval, correct ownership and a single effect per request|
|One accounts officer|Advance without invoice, future allocation, two invoices, cheque day 120 and 121, bounce, disputed hold, refund and cash handover|Customer balance, receipts and Payment Entries reconcile to cents|
|One inventory officer|Idle vehicle transfer, reserved stock, count differences, good and damaged returns, exchange|Stock Entry, credit note, replacement and two vehicle balances reconcile|

Use separate identities. Record sign-off privately with the date, app revision, device version, redacted ERP references, pass or failure and owner for follow-up. Do not put photos, personal details or secrets in Git. Stop the pilot on duplicate posting, unreviewed conflict, evidence loss, unauthorised access or unexplained differences.

## Release preparation

- Stage the matching web bundles, mobile training build 1.6 and Frappe app 0.4.0 in isolation. Back up site data, private files and encryption keys. Rehearse a restore and preserve pending device records.
- Frappe schema sync adds five private DocTypes for policy versions, approvals, outlet identity, collection actions and encrypted uploads. Existing sessions, settlements and transaction rows gain optional metadata. The repeatable post-model patch initializes only unset evidence flags. Run site migration, refresh workers, confirm scheduler jobs, then verify preserved IDs and balances. Native SQLCipher adds the backup status column without recreating the queue.
- Both API proxy allowlists and schema changes require an operator-managed release. The automatic release guard rejects unmanaged migration changes. Install compatible proxy files, validate configuration, verify service versions and use the documented [release and rollback process](../DEPLOYMENT.md) under separate release approval. Do not merge this branch as an unattended deployment.
- Keep pre-upgrade snapshots and prior compatible bundles available. On failure suspend new posting, retain the ledgers and both queues, reconcile post-backup documents and restore compatible services under operator control. Never overwrite recent vouchers or roll back a device by clearing its storage.
