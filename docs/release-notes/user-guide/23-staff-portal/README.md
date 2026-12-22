# Staff portal and external ERPNext departments

[Release Notes](../../README.md) › [User Guide](../README.md) › Staff portal and external ERPNext departments

Use the [staff portal](https://portal.newsis.lk/newsis) with your individual account. This page identifies the links provided by NEWSIS.lk. The linked forms belong to ERPNext, Frappe or HRMS. Their approval rules, editable fields and availability depend on the installation.

## Open the right record

1. Select an area. A Desk system user needs one listed role and read permission on at least one installed document type. Only permitted links appear. The first eligible area opens by default.
2. Select the document link or a recent reference. The portal can show counts for the first three links and up to five recent records. Counts reflect your access. **My open tasks** counts your own open assignments.
3. Filter by the approved company, date and reference. Verify status, quantity, owner and related documents on the form before taking action. If a record is read-only refer it to the authorised owner.
4. Return to the area and check the resulting status. For example, a Purchase Receipt in draft does not establish a posted stock receipt. Follow [inventory](../06-inventory-management/README.md) for the ledger check.

## Department directory

| Area | Any qualifying role | Possible document links | Practical check |
| --- | --- | --- | --- |
| Management | System Manager, Analytics | Sales Order, Sales Invoice, Purchase Order, Item, User, Role, Warehouse | Compare the same date range in orders and invoices. Assign missing documents to Accounts. |
| Sales | Sales Manager, Sales User, Sales Master Manager | Sales Order, Quotation, Customer, Delivery Note, Sales Invoice, Item, Item Price | Match quotations, customer and Sales Order references. Check delivery before invoicing. |
| Customer relations | Marketing Manager, Sales Manager, Sales User | Lead, Opportunity, Contact, Campaign, Customer | Check the existing Lead or Contact before recording a follow-up against an Opportunity. |
| Inventory | Stock Manager, Stock User | Stock Entry, Material Request, Warehouse, Item, Stock Reconciliation, Delivery Note, Purchase Receipt | Trace an approved request through receipt or transfer. Compare warehouse balances. |
| Catalogue | QTS Catalog Reader, Item Manager | Item, Item Price, Item Group, Price List, Warehouse | Confirm group and RETAIL Item Price against the exact Item variant. |
| Accounts | Accounts Manager, Accounts User, Auditor | Sales Invoice, Purchase Invoice, Payment Entry, Journal Entry, Account, Cost Center | Match the submitted invoice to its Payment Entry and check the outstanding balance. |
| Purchasing | Purchase Manager, Purchase User, Purchase Master Manager | Purchase Order, Purchase Receipt, Supplier, Material Request, Supplier Quotation, Request for Quotation | Compare supplier quotations with the approved request. Match the Purchase Receipt to the Purchase Order. |
| Manufacturing | Manufacturing Manager, Manufacturing User | Work Order, Production Plan, Job Card, BOM, Workstation, Stock Entry | Check the active BOM, planned quantity and Work Order before recording material movements. |
| Quality | Quality Manager | Quality Inspection, Quality Review, Quality Goal, Quality Procedure | Find the applicable procedure and inspection. Hold rejected stock separately for review. |
| Delivery | Delivery Manager, Delivery User, Fulfillment User, Fleet Manager | Delivery Note, Delivery Trip, Shipment, Driver, Vehicle | Match the Delivery Note, route and driver before releasing the shipment. |
| People | HR Manager, HR User | Employee, Department, Designation, Branch, Employment Type, Employee Onboarding | Confirm the correct Employee, branch and department before assigning onboarding work. |
| Leave | HR Manager, HR User, Leave Approver | Leave Application, Leave Allocation, Leave Policy Assignment, Leave Type, Leave Policy, Leave Period, Holiday List, Holiday List Assignment | Check the leave period, entitlement and overlapping applications before a decision. |
| Attendance | HR Manager, HR User, Shift Request Approver | Attendance, Attendance Request, Employee Checkin, Shift Assignment, Shift Request, Shift Type | Compare shift assignment with actual check-ins. Refer a discrepancy for review. |
| Payroll | HR Manager, HR User, Payroll Manager, Payroll User | Payroll Entry, Salary Slip, Salary Structure Assignment, Salary Structure, Salary Component, Payroll Period, Additional Salary | Match the payroll period and approved assignments before reviewing an individual slip privately. |
| Projects | Projects Manager, Projects User | Project, Task, Timesheet, Activity Type | Check the Project and Task before recording time against an activity. |
| Support | Support Team, Maintenance Manager, Maintenance User | Issue, Maintenance Visit, Maintenance Schedule, Warranty Claim | Search for an existing Issue. Link related maintenance evidence and verify the outcome before closing. |
| Website | Website Manager, Newsletter Manager | Web Page, Blog Post, Newsletter, Email Group | Review the intended audience before approving ERP content. The NEWSIS.lk React shop has its own publication process. |
| My work | Desk User, Employee, System Manager | ToDo, Event, Note, Workflow Action | Open assigned ToDo records, check the due date and source document, then update the task after completing it. |

## Open personal and partner services

- **My HR** requires installed HRMS, an active Employee linked to your account and Employee or Employee Self Service access. Choose **My leave**, **My attendance**, **My payslips** or **Employee self-service**. Confirm the period and your identity. Report errors privately to HR.
- **Customer** and **Supplier** tabs use enabled entries for the matching role in Portal Settings. Follow only the offered links. Commerce order history belongs to the separate [shop account](../03-storefront/README.md).
- **My account → Profile** is the fallback if no areas apply. Ask the [access administrator](../02-user-management/README.md) to check the account type, role, installation and document rights. Never use a colleague's login.

---

[← Previous · Technical documentation](../22-technical-documentation/README.md) | [Back to User Guide](../README.md) | [Next · QTS Commerce task reference →](../admin-reference.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)
