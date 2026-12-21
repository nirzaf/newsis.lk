# Isolated installation, deployment and rollback

## Current scope

The pilot lives at [sales.newsis.lk](https://sales.newsis.lk) under the separate Compose project `newsis-field`. Only the new tunnel, hostname and project are in scope. Use a dedicated test device. Keep live ERPNext, Medusa and the existing tunnel units untouched. The public endpoint serves a practice route and pilot authentication. No generic Desk, file or REST resource endpoint is exposed.

## Prepare a fresh installation

1. Use a private server directory with restricted permissions. The pilot uses `/opt/newsis-field`. Copy `deploy/compose.yaml` and `deploy/sales.conf` there. Copy the complete `newsis_field_sales` app alongside them. Only make the app, Nginx configuration and built static files readable by their container processes. The compose image is the locally available ERPNext 16.64.0 image. A new host needs that compatible Frappe 16.67.1 image with its Python runtime first.
2. Create private and site directories. Generate independent random credentials with the deployment secret manager. Place the MariaDB initialization secret in `private/dbpw` with access limited to the service. Keep credentials, administrator settings, TLS material and tunnel files outside Git. Do not copy a production site volume. Start only db, redis and backend with `docker compose up -d db redis backend`.
3. On a fresh bench provision a separate `sales-pilot.local` site using the normal interactive Bench installation. Use `db` as MariaDB host, `redis://redis:6379/1` for cache and `redis://redis:6379/0` for queues. Set host_name to the sales HTTPS origin. Install ERPNext. Set `mute_emails` and `field_sales_pilot` to true before using the guarded seed. Ensure Python can import the app, register it once in sites/apps.txt, then follow [the installation, migration and integration test guide](../newsis_field_sales/README.md). Run fixture tests only on a separate disposable sales-test.local site with its own stock and ledger. Never enable test mode on the hosted training site. Verify that test mode is off afterward.
4. Assign random passwords to the two training users through a secure channel. The private pilot handoff is separate from the repository. Leave SMS and invoice downloads off. Enable the site scheduler. Start the worker and scheduler, run Bench doctor, and verify a worker with the short, default and long queues. No external SMS traffic is allowed by the backend network.
5. Run the locked install and release checks in [the README](../README.md). Publish only the contents of `dist/client` to `site`. For an update, save the current shell and configuration privately, copy the new hashed assets first, keep old hashes for active browsers, and atomically rename the new index into place. Start the web container, run `docker compose exec -T web nginx -t` and reload Nginx after configuration changes. Verify loopback port 8270. The home page must return 200, unauthenticated dashboard 403 and generic API resources 404.
6. The tunnel was created exclusively for the sales hostname. For a new installation, substitute its UUID in `tunnel.yml.example`, store the matching credential file at `private/tunnel.json`, validate ingress, and install the supplied systemd unit as `newsis-field-tunnel.service`. Check the tunnel is healthy before creating a proxied sales CNAME. Never overwrite another DNS record. There is no reason to recreate a working tunnel on a normal release.
7. Verify HTTPS and interactive sample access. Confirm a seller is denied manager data, and check device approval and revocation before pilot handover. Test the installed Android package with its assigned ERP account. On upgrades keep the same approved application identity and signing key. Confirm the oldest unsent UUID before and after the update.

## Updating the ERP package

Stop new pilot activity and resolve outstanding queues. Take an encrypted off-host backup including the database, private files and configuration. Prove restoration on a disposable site. Deploy identical application code to the web process, worker and scheduler, apply `bench --site sales-pilot.local migrate` and restart only the pilot services. Confirm the app versions and worker health. The initial schema uses Frappe DocType synchronization and the after-install and after-migrate role hooks. Native ledger schema 1 is created transactionally. Future changes need a tested forward migration before issuing a higher version.

## Version 1.1 release

The hosted training site was backed up with files before migration. The previous client, app and site backup are in the private release directory alongside the new build. The 0.2.0 Frappe app adds the cap and free issue policy to Field Sales Settings and separates free return inspections. Apply schema changes before publishing the version 2 client. For the synthetic company only, the guarded configuration and catalogue commands are listed in the [server guide](../newsis_field_sales/README.md). The public pilot had three legacy products and five v2 products after the upgrade. Approval and revocation were checked on both routes.

## Rollback

- For a client-only issue, restore the saved HTML entry point and compatible proxy configuration. The earlier shell and sales.conf from this rollout were retained in the server's private release directory. Validate and reload the pilot proxy. Keep prior assets available to open clients.
- For a serious issue, stop just the sales tunnel and pause pilot work. Preserve the site, queue, native databases, private attachments and audit history. Reconcile acknowledged and unacknowledged UUIDs before restarting. Do not uninstall the application, wipe storage or use a volume-deleting Compose command.
- Roll back server code only when compatible with the current database. Otherwise prepare a forward fix or restore to a new isolated site and reconcile intervening writes. A rollback must never undo a valid invoice or payment. Use standard ERPNext approvals and correcting documents.
- Recheck the pilot, existing ERP ping, shop health and catalogue. Production promotion, off-host backup recovery and signing with an organization certificate have not been exercised.

## Automation

The path-filtered GitHub Actions workflow checks the web application, browser tests, Python compilation and Compose file, builds Android artifacts, and publishes short-lived training build artifacts to the repository workflow. It contains no live credentials or automatic production deployment. Run Frappe integration on an isolated fixture and native instrumentation on a dedicated emulator separately. The local workflow file passed actionlint. There has been no remote workflow run for these local commits.

The proxy requests `no-store, no-transform` for the sales origin. This keeps Cloudflare from injecting the analytics beacon that the application's self-only script policy blocks. See [Cloudflare's Web Analytics setup notes](https://developers.cloudflare.com/web-analytics/get-started/).
