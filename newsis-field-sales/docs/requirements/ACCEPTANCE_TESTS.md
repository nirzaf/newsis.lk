# Acceptance scenarios

Use synthetic fixtures in an isolated site. Compare the server, browser, offline replay and Android for each applicable scenario. A scenario is a specification until its result is recorded in the matrix.

## Q01

Omit NIC then enter valid and malformed NICs. Only valid or absent passes. Verify masking.

## Q02

Repeat with absent, valid and malformed BR numbers. Confirm seller downloads exclude the value.

## Q03

Submit a duplicate NIC or BR from another account. Require review without disclosing the matching identity.

## Q04

Leave the owner blank and reject the registration.

## Q05

Omit or corrupt the storefront JPEG. Refuse to save.

## Q06

Reject registration with missing or invalid coordinates.

## Q07

Bill a fresh approved outlet for cash. Decline credit until management approves.

## Q08

Propose a contact change. Preserve the original until a second user approves.

## Q09

Check all six category choices and reject an invalid category.

## Q10

Publish a channel change. Refresh and validate the selected channel server-side.

## Q11

Assign an existing stop to another seller. Require a separate management decision.

## Q12

Choose either assigned route and reject an unassigned third route.

## Q13

Request an off-route visit. Deny access before supervisor approval.

## Q14

Skip the next stop. Require and store a reason.

## Q15

Approve a switch while a sale is queued. Retry that sale on its original route, then refresh the settled shift. Reject an unapproved destination. A failed first destination sale must leave the original route active. After a successful sale, confirm that both routes retain their own visits, receipts and target totals and the session ID stays the same.

## Q16

No required crew allocation step. Retain the vehicle stock context.

## Q17

Sell from vehicle one. Verify vehicle two remains unchanged.

## Q18

Request a one-unit transfer. Approve once and verify a single Stock Entry and both balances on retry.

## Q19

Require opening verification. Accept closing with cash declared and no stock counts.

## Q20

Submit a physical mismatch. Verify an auditable approval and no silent bin adjustment.

## Q21

Capture a duty-start selfie and verify automatic GPS, accuracy, seller, device and time.

## Q22

Repeat for duty end. Missing location or selfie must prevent completion.

## Q23

No QR scan is required at either end of a shift.

## Q24

Capture coordinates at each duty, visit and transaction boundary.

## Q25

Inspect idle permission use. No continuous tracking may run.

## Q26

An accurate far-away visit is accepted without a distance gate.

## Q27

Record both duty events offline. Replay in order and check one session.

## Q28

Replay attendance after reconnect. Verify one HR attendance entry for the employee and date.

## Q29

Age evidence past 90 days. Protect pending data and financial records while purging eligible evidence.

## Q30

Read CS, PCS and DS labels in billing.

## Q31

Use products with six and twelve units per case and verify totals.

## Q32

Enter one six-piece case plus two pieces. Verify eight units.

## Q33

Compare a fixed discount and equivalent percentage in cents.

## Q34

Check two items with different discount caps and reject an unauthorised excess.

## Q35

Request a discount exception. Only the approved item and amount may pass.

## Q36

Select customers with different rates. Recheck the price on upload.

## Q37

Compare posted line tax and totals with the ERP sales configuration.

## Q38

Block unapproved free units and enforce the promotion cap.

## Q39

With 10 units on the vehicle, reject 15 online and offline, including a mix of paid and free units. Allow exactly 10 once. At zero, prevent adding the item. Keep any existing upload pending for review if ERPNext has less stock at posting.

## Q40

Issue a direct invoice with no order.

## Q41

No additional distinction supplied. Apply Q42 through Q46.

## Q42

Reject new Special Orders even with an old enabled policy. Require available stock for Pre Orders.

## Q43

Deny special order approval to a representative.

## Q44

Prevent approval of an old special draft. Retry a previously synced UUID and verify no new document.

## Q45

Reject without a reason and expect validation.

## Q46

Retain a rejected historical order without enabling resubmission. Ensure unrelated records still sync.

## Q47

Try cancelling each document before and after management approval.

## Q48

Compare partial and complete fulfilment with ERP.

## Q49

Try credit for an unapproved customer. Require approval. Disable credit sales and reject an approved customer’s invoice one cent short. Allow full coverage and leave Pre Orders unaffected.

## Q50

Compare two approved customer limits.

## Q51

Check an invoice due date 30 calendar days after issue.

## Q52

Post an eligible online credit sale above limit. Display opening, limit, value, projected and excess balances and audit the exposure.

## Q53

Block overdue credit until an authorised exception is granted.

## Q54

Attempt the exception as a seller, finance officer and manager.

## Q55

Accept full cash despite overdue invoices.

## Q56

Download an assigned customer’s unpaid invoices including another seller’s invoice.

## Q57

Offer cash, cheque and bank transfer only.

## Q58

Combine cash and cheque for one invoice and reconcile the exact total.

## Q59

Collect part of the invoice and retain its remainder.

## Q60

Split a payment over two invoices without excess settlement.

## Q61

Auto-allocate oldest first and then override within the open amounts.

## Q62

Take an advance with no invoice. Allocate to a later invoice and retry without a second payment.

## Q63

Record excess as available customer credit.

## Q64

Deny new card lines and keep historical evidence readable.

## Q65

Require transfer proof. Never collect card data.

## Q66

Keep non-cash unposted until finance verification.

## Q67

Compare declared cash with expected receipts and submit handover.

## Q68

Allow only accounts or cashier confirmation by a different user.

## Q69

Accept a future-dated cheque.

## Q70

Accept collection date plus 120 calendar days. Reject day 121 on client and server.

## Q71

Reject a cheque with either side missing.

## Q72

Reduce operational due on receipt and reconcile ERP due on clearance once.

## Q73

Reject lifecycle edits by a seller and enforce valid transitions for accounts.

## Q74

Bounce a cheque twice. Restore the deducted amount exactly once.

## Q75

Block further credit after a bounce until finance releases the hold.

## Q76

Schedule a reminder before deposit. Repeat the job without duplicate notifications.

## Q77

Compare the return note with the submitted credit note.

## Q78

Require management review without a source invoice.

## Q79

Accept an eligible older invoice without an arbitrary deadline.

## Q80

Exercise each of six reasons.

## Q81

Accept damaged and expired items without photographs.

## Q82

Quarantine uninspected items. With 17 pieces on hand, inspect and approve one good return. Refresh twice and restart. Confirm 18 pieces and one credit. Reject an unexplained count of 19. Check that a replacement issue reduces stock and damaged goods do not increase saleable stock.

## Q83

Check damaged and expired storage is separate from sellable stock.

## Q84

Exercise credit, refund and replacement. Reject repeated compensation.

## Q85

Apply only approved credit at checkout and prevent reuse.

## Q86

Deny self-approval and allow an authorised sales manager or warehouse officer.

## Q87

Record sufficient NEWSIS stock as a distinct outcome.

## Q88

Record an unsuitable outlet as a distinct outcome.

## Q89

Select each approved unsuccessful visit reason.

## Q90

Reject whitespace-only notes for an unsuccessful call.

## Q91

Submit an unsuccessful visit without an attachment.

## Q92

Record brand, item, price, quantity, promotion and photograph.

## Q93

Save availability, satisfaction and feedback answers.

## Q94

Complete availability, position, display, promotion and expiry checks.

## Q95

Change the active survey and checklist and refresh the device.

## Q96

Count visits with a submitted sale once. Exclude cancelled and unconfirmed sales.

## Q97

Count distinct SKUs per productive call and average across calls.

## Q98

Two unique buyers in four assigned outlets yield 50 percent.

## Q99

A 500-cent discount on 5000 gross yields 10 percent.

## Q100

Include successful and unsuccessful visits.

## Q101

Sum sold units by product across confirmed invoices.

## Q102

Count two purchases by one outlet once.

## Q103

One cancelled invoice of four total yields 25 percent.

## Q104

Compare net sales with the monthly sales target and handle zero.

## Q105

Compare collected receipts with the collection target and handle zero.

## Q106

Check daily progress around Colombo month end.

## Q107

Assign targets to seller, route, product and category independently.

## Q108

Submit a return. Verify net achievement decreases once.

## Q109

Verify a second seller cannot read another seller’s performance.

## Q110

Check all eight management report domains against ERP fixtures.

## Q111

Open the Excel and PDF files in their native formats and verify totals.

## Q112

Schedule daily delivery to configured addresses using a muted test queue and test retries.

## Q113

Pair a CX80B and Epson LQ-310 and inspect physical printouts.

## Q114

Print long labels within 80 mm and configured paper dimensions.

## Q115

One copy is issued unless the user requests a duplicate.

## Q116

Compare previous balance on the printout to the customer snapshot.

## Q117

Check the printed updated balance after a partial payment.

## Q118

Print offline and verify PROVISIONAL remains visible until confirmation.

## Q119

Check approved WhatsApp and email sharing. Verify permission denial and minimum disclosure.

## Q120

Verify representative, signature line, bank details and scannable QR.

## Q121

Allow new activity just before 12 hours and block at expiry without deleting pending work.

## Q122

Test offline credit below and above both approved caps.

## Q123

Approve a second device and verify only one device remains active.

## Q124

Refuse an unapproved replacement.

## Q125

Back up encrypted work and reject tampered or wrong-user recovery.

## Q126

Restore approved replacement data, preserving UUIDs and replaying exactly once.

## Q127

Warn before closing duty with pending records and retain them in order.

## Q128

Block each conflicted upload until a supervisor records a decision.

## Q129

Check English labels, dates and validation messages.

## Q130

Rehearse the pilot with one seller, supervisor, accounts officer and inventory officer.
