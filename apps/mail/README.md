# Newsis outgoing mail

The VPS runs this service in /opt/newsis-mail. Its Docker networks are erpnext_default and medusa_default. Never expose these ports on the host. This single-host deployment uses authenticated SMTP on port 2525 and authenticated HTTP on port 8080 over local Docker bridges. The relay fixes the From address to mail@newsis.lk and delivers over HTTPS to the GAKANDY useSend API.

Keep the server directory root-only. Provision key (provider key), erp-pass and commerce-pass (independent random values of at least 32 bytes) as mode 0400 files owned by UID 65534. Recreate the container after rotating files with docker compose up -d --build --force-recreate. Do not copy live files into Git or a frontend build.

ERPNext uses the outgoing account Newsis at newsis-mail port 2525 with login mail@newsis.lk and erp-pass. Incoming mail is disabled. Check Email Queue for retries. The relay sends each envelope recipient separately and uses Message-ID and recipient for retry deduplication. Test PDF rendering and delivery before relying on invoice attachments.

QTS Commerce uses NEWSIS_MAIL_TOKEN matching commerce-pass in /opt/medusa/.env. Recreate the app when rotating this token. Transactional subscribers live in apps/backend/src/subscribers. The admin feed stays separate. Password reset, verification and invite payloads bypass notification history. No promotional or abandoned-cart schedule is installed.

Run the backend test from the repository root on a Docker host with the built backend image.

    docker run --rm -i --network none -e NEWSIS_MAIL_TOKEN=test newsis-medusa:2.25.0 node - < apps/backend/tests/transactional-mail.cjs

The test mocks the database and delivery. It creates no real orders and sends no messages. Review ERPNext Email Queue, QTS notification status and useSend delivery events separately. A successful submission means accepted by the upstream service.
