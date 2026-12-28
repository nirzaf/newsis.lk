# Newsis storefront

Adapted from [Modern DTC Starter](https://github.com/medusajs/modern-dtc-starter/tree/1d7a91f72443b3471010c4eed138d937aac5cb18).

Copy .env.example to .env.local here. Set VITE_MEDUSA_PUBLISHABLE_KEY to the publishable key for the sales channel serving Sri Lanka. VITE variables are visible to browsers. Never supply an admin token. The default API is production, so use a test backend for order tests.

`pnpm test` checks the rules for metadata and lists. `pnpm test:seo` starts a built shop with a test catalogue and checks what crawlers receive. See [Search and AI discovery](../../docs/seo/README.md) for the build settings and the browser check.

See [workspace commands](../../README.md). Rebuild when changing the public configuration. The production server uses ../../public for shared Newsis assets via the Compose mount. Keep that directory alongside the application.

## Customer journey checks

For browser regressions, build with the local catalogue settings in the SEO guide. Start `node tests/seo/serve.mjs 5194` in this directory. From the repository root, run `python3 scripts/verify-account.py` and `python3 scripts/verify-checkout.py` with Playwright and Chrome installed. These scripts use simulated Store responses. Stop the local server before running the SEO suite because it also uses port 9100.

For an integrated check use a disposable Medusa instance, the [isolated ERPNext checkout fixture](../../qts-sync/README.md#deployment-and-tests) and a local mail catcher with external delivery blocked. Point both the built shop and its runtime proxy at that instance. Never use customer data or production keys.

1. Register a new customer, sign out, request a reset with different email capitalization, use the newest captured link and sign back in. Check the welcome and reset messages.
2. Add an in-stock product. Repeat with a cart started before registration. Check that the email is prefilled, the district and city match the postcode, Postal is free and **COD payment** collects nothing online. If the stock check is unavailable, confirm the cart survives a retry.
3. Place the order once. Verify the cart clears, the total matches, and the customer sees their order in My Account. Repeat as a guest and check that registration is optional. Expect one order confirmation for either path.
4. Confirm receipt of the synthetic payment as a staff user in Medusa. Check that the payment changes from awaiting confirmation to paid. A service API key does not represent staff confirmation. Keep ERPNext review mode enabled for the production-like scenario.
5. Create the fulfilment, dispatch with a test tracking number, mark delivered and complete the order. Refresh My Account at each stage. Check the payment, preparation, dispatch, delivery and completion emails. Tracking numbers belong in dispatch and delivery emails.
6. Replay the ERP projection. Verify one submitted Sales Order and one submitted Delivery Note for the fully packed order, one stock deduction, and no automatic invoices or payment entries in review mode. Sign out and back in to verify the order history.

The mail catcher confirms generated messages only. External inbox delivery, SMS provider delivery and the physical carrier handoff need separate checks.
