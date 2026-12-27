# Newsis outgoing mail

The VPS runs this service in /opt/newsis-mail. Its Docker networks are erpnext_default and medusa_default. Never expose these ports on the host. This single-host deployment uses authenticated SMTP on port 2525 and authenticated HTTP on port 8080 over local Docker bridges. The relay fixes the From address to mail@newsis.lk and delivers over HTTPS to the GAKANDY useSend API.

Keep the server directory root-only. Provision key (provider key), erp-pass and commerce-pass (independent random values of at least 32 bytes) as mode 0400 files owned by UID 65534. Recreate the container after rotating files with docker compose up -d --build --force-recreate. Do not copy live files into Git or a frontend build.

ERPNext uses the outgoing account Newsis at newsis-mail port 2525 with login mail@newsis.lk and erp-pass. Incoming mail is disabled. Check Email Queue for retries. The relay sends each envelope recipient separately and uses Message-ID and recipient for retry deduplication. Test PDF rendering and delivery before relying on invoice attachments.

QTS Commerce uses NEWSIS_MAIL_TOKEN matching commerce-pass in /opt/medusa/.env. Recreate the app when rotating this token. Transactional subscribers live in apps/backend/src/subscribers. The admin feed stays separate. Password reset, verification and invite payloads bypass notification history. No promotional or abandoned-cart schedule is installed.

### Transactional email

The Medusa subscriber handles 17 order events and five account, verification and invitation events. The HTML and plain text share one set of display values in `apps/backend/src/lib/transactional-email.ts` and `email-layout.ts`. The order detail workflow supplies the current order version, status, currency and totals. Item previews show up to 12 lines. The total covers the entire order. A cancelled edit identifies the proposed change separately from current quantities. Partial shipment updates identify included products when linked.

Only a matching registered customer gets the private order link. Guest receipts include an email support link with the order number. Transfer notices omit products, totals and delivery details. Keep addresses, internal notes and action metadata out of the templates. Never capture real security links in previews or logs.

ERPNext stock notices summarise the affected products, warehouses and stock lines before listing each balance. The one-time approval code stays out of Email Queue. The daily Field Sales email summarises the attached workbook for the completed Sri Lanka business day. Individual records stay in the attachment.

### Customer password recovery

Guest checkout sends order updates without setting a password. A guest must choose **Create an account** and finish registration before requesting a reset. Registered customers can use **Forgot password?** on the login page or **Reset password** in My Account. Only the latest link works. Never request a reset on someone's behalf during diagnosis.

The storefront uses lowercase email for new accounts. The customer emailpass middleware preserves the spelling of an existing, unambiguous customer login. If two accounts differ only in email capitalization, enter the original address exactly. Medusa returns HTTP 201 for valid reset requests even when there is no login. That response alone cannot confirm email delivery.

To verify the browser flow, run `node tests/seo/serve.mjs 5194` from a built storefront configured for the local test catalogue, then `python3 scripts/verify-account.py` from the repository root with Playwright installed. The test uses synthetic customer and mail-link responses.

Run the backend test from the repository root on a Docker host with the built backend image.

    docker run --rm -i --network none -e NEWSIS_MAIL_TOKEN=test newsis-medusa:2.25.1 node - < apps/backend/tests/transactional-mail.cjs

The test mocks the database and delivery. It creates no real orders and sends no messages. Review ERPNext Email Queue, QTS notification status and useSend delivery events separately. A successful submission means accepted by the upstream service.
