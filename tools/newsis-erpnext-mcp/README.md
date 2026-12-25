# NEWSIS ERPNext MCP

The Codex server name is `newsis_erpnext`. Open a new Codex thread in the trusted NEWSIS
checkout after installation. A useful first request is “Show the RETAIL price and finished
goods balance for N080, without making any changes.”

## Access

This is a single-operator, single-site connection. Every call authenticates the dedicated
`codex-mcp@newsis.lk` System User and checks its current ERP roles. The initial assignment
includes System Manager, Accounts Manager, Stock Manager, Item Manager, Sales Manager,
Sales Master Manager and Field Sales Manager. The independent reviewer is
`admin@newsis.lk`. Frappe also checks document permissions on each API call.

All users with access to the same Mac login and authorized SSH transport would act as this
same service identity. Keep the launcher private to the authorized operator. For a second
operator, provision a separate identity, launcher and journal. The role checks use ERP
identities and cannot attribute a shared Mac login to individual humans.

| Tool | Required ERP role or condition |
| --- | --- |
| `connection_status` | Any supported role |
| `list_products`, `retail_prices` | Item Manager, Sales Manager, Sales Master Manager, Stock Manager or QTS Catalog Reader |
| `stock_balances` | Stock Manager or Item Manager |
| `list_warehouses`, `request_stock_count` | Stock Manager |
| `find_customers` | Sales Manager, Sales Master Manager, Accounts Manager or Field Sales Manager |
| `user_access`, `audit_history` | System Manager |
| `request_retail_price` | Item Manager or Sales Master Manager |
| `request_status`, `apply_approved_request` | Original operation role and same service identity and reviewer |

Product records indicate whether an ERP image exists. Website publication also depends
on commerce synchronization. Prices use integer LKR cents. Page sizes range from 1 to 50.
Customer search requires a name prefix and omits addresses, contact details and IDs.
User inspection returns role names, account type and enabled state. Tools accept no role,
host, credentials, OTP, raw document, arbitrary RPC or shell command.

## Approve a change

1. Ask Codex to propose one change with the current and desired value and a brief
   business reason. Keep private information out of the reason. The proposal creates
   one high-priority ERPNext ToDo assigned to the reviewer. Record its request ID.
2. Sign in independently as the reviewer in [ERPNext](https://erp.newsis.lk).
   Open **ToDo**, filter by **Allocated To**, and read the original request.
   Check the stock code, warehouse or price, values, and expiry. Treat the reason as
   requester-supplied text.
3. Leave the task open and unchanged. Add one new comment containing exactly
   `APPROVE <request_id>` or `REJECT <request_id> <reason>`, replacing the placeholders.
   A closed or edited task, edited decision, conflicting comments or expired request
   cannot authorize application. The window lasts 30 minutes from the proposal.
4. Ask Codex to check the request and apply that exact approved ID. Approval alone
   changes no business records. The service checks the reviewer, decision and ERP
   snapshot again. Verify the returned document in Desk and then close the ToDo.

A price change updates one active general RETAIL LKR price per Pcs. Frappe checks the
original modification timestamp on save. A stock count can produce only a **draft**
Stock Reconciliation for an existing untracked Pcs bin at its existing valuation.
Use Desk for batch, serial or special valuation requirements. Final submission and
the existing NEWSIS stock approval and OTP controls remain in ERPNext. There is no
MCP tool for self-approval, stock submission, changing users or posting payments.

## Audit and recovery

The server keeps a private SQLite journal under `/opt/newsis-erpnext-mcp/state`.
The append-only application event table contains a UTC timestamp, actor, tool, outcome
and request ID. It excludes credentials, raw parameters, ERP responses and exception
text. The separate requests table contains the approved scope, reason, ERP versions,
review reference and result needed for replay protection. Treat the entire file as
sensitive. The host administrator controls the database and backups.

- Check `request_status` before retrying. A completed ID returns the original receipt.
  Identical requests against an unchanged bin return the original draft.
- A pending request requires independent review. A rejected, invalidated or expired
  request cannot be applied. Recheck the source in Desk before a new proposal.
- For `uncertain`, or a persistent `creating` or `executing`, stop and reconcile the
  ToDo, item price version or stock draft in ERPNext against the request ID. The
  service deliberately holds that target. Escalate to the operator for a reviewed
  recovery. Never clear the journal or blindly repeat the write.
- Back up the journal with SQLite's online backup mechanism under the server's
  restricted backup policy. Restoring stale state requires reconciliation with ERPNext.
- To suspend new sessions create the root-owned `disabled` marker in the service
  directory. For immediate revocation disable the dedicated ERPNext User, end active
  MCP sessions and revoke its key. Preserve the journal and existing business records.

## Operator installation

The Mac launcher uses the existing authorized SSH connection with strict host checking
and forwarding disabled. The fixed remote command starts a disposable, unprivileged
container. It joins the ERP backend network namespace to reach Frappe on loopback.
No new listener is published. The container has a read-only root filesystem and
credential mount, a writable journal, and no Docker socket. The ERP token stays on
the VPS. The host SSH account is privileged and must remain under operator control.

1. In this directory run `stage=$(mktemp -d)` and `ops/package "$stage"`.
   The output is a build ID. Transfer only the staged files to a new mode-0700
   `/opt/newsis-erpnext-mcp/builds/<build_id>` on the verified NEWSIS host.
   Verify the SHA256SUMS digest against the local build ID and run `bash build`
   there. The Docker base and Python dependencies are pinned.
2. **First authorized installation only.** Review the site, image, versions, account
   and roles in `ops/bootstrap` and `ops/provision.py`. Run `bash bootstrap` from the
   staged directory once. It refuses to replace an existing account or service.
   A partial bootstrap needs operator reconciliation before retry. Never print or
   transfer the private identity file. Routine upgrades skip this step.
3. Run `bash activate` in the verified build directory. This pins the image by
   digest for new sessions. To roll back, activate the previous verified compatible
   build with the same private identity and journal. Reconnect after a backend
   container replacement.
4. Install `ops/launch` as `~/.local/bin/newsis-erpnext-mcp` with mode 0700.
   Merge the stanza below into the local trusted checkout's `.codex/config.toml`,
   using the absolute path for the authorized operator. Keep this file local.

```toml
[mcp_servers.newsis_erpnext]
command = "/absolute/path/to/.local/bin/newsis-erpnext-mcp"
enabled = true
startup_timeout_sec = 45
tool_timeout_sec = 60
default_tools_approval_mode = "writes"
```

Run `codex mcp get newsis_erpnext` in the checkout. With the authorized transport
available, `uv run --locked python ops/check_connection.py "$HOME/.local/bin/newsis-erpnext-mcp"`
performs only read calls. The live check assumes the NEWSIS N080 fixture is still
an active product with a RETAIL price and finished goods bin.

## Local verification

```sh
uv sync --locked
uv run --locked python -m unittest discover -s tests -v
ruff check .
ruff format --check .
shellcheck ops/activate ops/bootstrap ops/build ops/launch ops/package ops/run
```

For end-to-end writes use only a disposable NEWSIS training bench. The fixture
requires a mail-muted `sales-test.local` pilot with NEWSIS Training and synthetic
N045 stock in LORRY 1 DAG. Include this directory and the NEWSIS custom apps on
the bench Python path. From the bench sites directory run
`../env/bin/python "$MCP_DIR/tests/bench_integration.py"` with MCP_DIR set to this
directory. It uses separate temporary identities and the real Frappe HTTP endpoints.
It restores the test price in the successful path, disables the synthetic users on
teardown, and leaves review history and an unsubmitted test draft in the disposable
database. No interactive approval or OTP is needed for a draft.
