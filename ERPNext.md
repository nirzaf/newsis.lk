# NEWSIS ERPNext

NEWSIS CEYLON HERBAL (PVT)LTD uses ERPNext for manufacturing, retail and wholesale. This branch contains the custom Frappe app and UI previews. The database, uploaded business files, deployment credentials and backups are stored separately.

## Hostinger VPS

Verified over SSH on 21 December 2026. Capacity figures are rounded as reported by the guest OS.

| Property | Value |
| --- | --- |
| Hostname | `srv2293778.hstgr.cloud` |
| Public IPv4 | `191.215.58.114` on `eth0`, matching the hostname's DNS A record |
| Operating system | Ubuntu 26.04.1 LTS, Linux `7.0.0-48-generic` |
| Compute | KVM, x86_64, 4 vCPUs |
| Memory | 15 GiB visible to Ubuntu, no swap configured |
| Storage | 200 GiB virtual disk, 193 GiB ext4 root filesystem on `/dev/sda1`, 183 GiB available at the check |
| Server time zone | `Etc/UTC` (ERPNext uses `Asia/Colombo`) |
| Administration | SSH on TCP 22 with an authorized key |
| Docker | Active and enabled at boot |
| Container images | `newsis/erpnext:v16.64.0-hrms3`, `mariadb:11.8`, `redis:8.6-alpine` |
| Network controls | UFW inactive. Provider firewall rules were not verified. |

ERPNext publishes only the loopback frontend port. MariaDB and Redis have no published host ports. The Compose files are under `/opt/erpnext`, including the local override `private.yaml`. The Cloudflare Tunnel configuration is at `/etc/cloudflared/newsis.yml`. Keep SSH keys, tunnel credentials, environment files and site configuration out of Git.

## Access and service status

At the 21 December 2026 check, the ERPNext API returned `pong` and all nine long-running Compose services were running. Both public HTTPS hosts serve the same site.

| Component | Configuration |
| --- | --- |
| Site | `srv2293778.hstgr.cloud` |
| Compose directory | `/opt/erpnext` on the VPS |
| Private frontend | `127.0.0.1:8080` on the VPS |
| Local access | [ERPNext Home](http://127.0.0.1:18080/desk/setup/home) while the SSH tunnel is running |
| Built-in Administrator and designated System Manager | [erp.newsis.lk](https://erp.newsis.lk/login) |
| Other named accounts | [portal.newsis.lk](https://portal.newsis.lk/login) |
| Cloudflare | Both proxied CNAMEs use the same active `cloudflared-newsis` tunnel. |

The same database, roles and permissions apply to both hosts. The login and authentication hooks in `newsis_sidebar` check the authenticated identity. By default only Administrator uses the admin host. A site operator can set `newsis_erp_admin_user` in the private site configuration to the exact User ID of one enabled System User with the System Manager role. All other named users, including other System Managers, use the staff portal. Removing the setting or the role returns the named account to the portal. End existing sessions for the affected user when changing access. This setting routes logins and reset links without changing permissions or granting the built-in identity. Public sign-in pages, password recovery and product files remain accessible to guests. The private catalog bridge uses its Docker service address.

Use `https://portal.newsis.lk` as the site's default `host_name` for generated links. The User extension selects the correct host for password reset and welcome links. Deploy [the nginx template](deploy/erpnext/newsis-nginx.template) as `/opt/erpnext/newsis-nginx.template`, mounted by private.yaml. It normalizes forwarded host headers and checks realtime requests. Keep both explicit hostname entries pointing to `http://127.0.0.1:8080` before the tunnel's final 404 rule. Avoid overriding the incoming Host header.

### Newsis role dashboards

The default portal landing page is [My dashboard](https://portal.newsis.lk/newsis). The built-in Administrator and the designated System Manager use the original ERPNext Desk on the admin host. Assign roles in ERPNext under User and review the applicable Role Permission Manager and User Permission restrictions. The dashboard chooses the first available area in the [area definitions](newsis_sidebar/newsis_sidebar/www/newsis.py) and exposes other allowed areas as tabs. A requested area outside that set falls back to the first permitted area.

| Assigned roles | Dashboard |
| --- | --- |
| System Manager or Analytics | Management |
| Sales User or Manager, Sales Master Manager, Marketing Manager | Sales and/or Customer relations |
| Stock roles, Item Manager, QTS Catalog Reader | Inventory and/or Catalogue |
| Accounts roles, Auditor, Purchase roles | Accounts and/or Purchasing |
| Manufacturing, Quality, Delivery, Fleet or Fulfillment roles | Manufacturing, Quality and/or Delivery |
| HR Manager or HR User | People, Leave, Attendance and permitted Payroll documents |
| Leave Approver or Shift Request Approver | Leave or Attendance according to document permissions |
| Payroll roles | Payroll where permitted |
| Employee or Employee Self Service linked to an active Employee record | My HR with leave, attendance and payslips |
| Projects, Support, Maintenance or Website roles | Projects, Support and/or Website |
| Desk User or Employee with Desk access | My work |
| Customer or Supplier | Enabled role-specific links from Portal Settings |

Desk links require read access. Counts reflect the first three visible document types. Recent records come from the first nonempty one. My open tasks counts open assignments to the current user. Website accounts never receive Desk links. The fallback is My account. Native ERPNext permissions remain authoritative in Desk and on document routes. No role is granted automatically by this customization.

### Frappe HR

Frappe HR v16.61.0 runs on the same site as ERPNext. Staff sign in at https://portal.newsis.lk/newsis. To enable My HR, link each active Employee to their own user and verify the Employee or Employee Self Service role. Check employee-level permissions before issuing access. Assign approval roles and approvers separately.

Payroll Entry and Salary Structure default to Monthly for Newsis (NCH, LKR). Runs are manual. Automatic salary slip emails are disabled. Before using live payroll, review pay components, accounts, deductions, salary structures and effective assignments. Confirm weekly days off, holidays and hours before assigning calendars or shifts. Set leave types, policies, periods and allocations from approved company rules. Installation does not allocate leave or create staff records.

### Private administration

To establish private access, replace the SSH destination below with an authorized SSH alias and keep the terminal open.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18080:127.0.0.1:8080 YOUR_SSH_ALIAS
```

## Software

| Component | Version |
| --- | --- |
| ERPNext | 16.64.0 |
| Frappe | 16.67.1 |
| NEWSIS Sidebar | 1.1.0 |
| Docker Engine | 29.10.2 |
| Docker Compose | 5.8.1 |

The stack uses MariaDB and separate Redis services for cache and jobs. The [custom app](newsis_sidebar/README.md) styles the desktop sidebar, mobile module picker, Home onboarding modules and six shortcuts. Rebuild the custom image when upgrading ERPNext. Keep the app available in every Frappe container while installed.

[Home dashboard screenshot](preview/newsis-home.jpg) · [Sidebar screenshot](preview/newsis-live.jpg)

## Company configuration

| Setting | Recorded value |
| --- | --- |
| Company abbreviation | NCH |
| Primary billing address | 406/2 A, BATUGODA, KANDY, SRI LANKA |
| Contact | +94 76 7929085 · info@newsis.lk |
| Currency and time zone | LKR · Asia/Colombo |
| Active fiscal year | 2026-2027, 1 April 2026 through 31 March 2027 |
| Previous year | Calendar year 2026 retained and disabled |
| Accounting | Standard chart of accounts, perpetual inventory and FIFO |
| Sales | RETAIL and WHOLESALE customer groups, each linked to its own LKR selling price list |
| VAT | Company reported no VAT registration. Sales VAT template disabled. Purchase tax settings unchanged. |
| Banking | BANK OF CEYLON bank record created. Branch, company bank account and default bank ledger pending. |
| Staffing | 15 employees reported in the company note. Individual employee records pending. |

### Stock locations

| Warehouse | Purpose |
| --- | --- |
| FINISHED GOODS STORES - NCH | Company and finished goods default |
| RAW MATERIAL STORE - NCH | Manufacturing inputs |
| LORRY 1 DAG - NCH | Mobile stock |
| LORRY 2 LO - NCH | Mobile stock |
| Work In Progress - NCH | Manufacturing work in progress default |
| Goods In Transit - NCH | Stock transfers |

The original Stores and Finished Goods warehouses were disabled. The fiscal year was checked at both boundaries. Confirm the accounting start date separately before importing opening balances.

## Remaining work

1. After upgrades, recheck both sign-in pages, HTTPS redirects, realtime polling and the hostname access tests. Keep the origin bound to loopback.
2. Confirm company registration details, TIN if applicable, logo, invoice format and outgoing email. Review tax settings with the company's accountant.
3. Configure the bank account and default ledger to clear the bank balance chart warning. Confirm opening balances, outstanding invoices and opening stock by location.
4. Import items, prices, customers and suppliers. Confirm batch and expiry tracking, bills of materials, production yields and quality checks.
5. Configure staff roles and verify access. The initial named Desk account has basic access only. Its interactive sign-in remains unverified.
6. Verify scheduled off-site backups and test a restore in an isolated environment. A successful backup alone does not establish recoverability.

## Read-only service checks

Run from the Compose directory on the VPS.

```sh
docker compose ps
docker compose exec -T backend bench --site srv2293778.hstgr.cloud list-apps
docker compose exec -T backend bench doctor
curl -fsS http://127.0.0.1:8080/api/method/ping
```
