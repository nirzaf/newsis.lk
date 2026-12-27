# MedusaJS v2 and ERPNext development

Before implementing or reviewing features, load the relevant installed skills
by reading their SKILL.md files. Check the installed framework versions and
verify that the proposed APIs and extension points are compatible.

| Area | Skills |
| --- | --- |
| Medusa v2 backend | `building-with-medusa` |
| Medusa Admin | `building-admin-dashboard-customizations` |
| Storefront | `building-storefronts`, `storefront-best-practices` |
| Medusa database changes | `db-generate`, `db-migrate` |
| Frappe applications and review | `frappe-app-dev`, `frappe-code-review` |
| ERPNext | `erpnext` |

## Architecture

- ERPNext owns products, RETAIL pricing, inventory and accounting. QTS Commerce
  uses Medusa v2 for e-commerce and checkout.
- Use native Medusa v2 modules, workflows, hooks and subscribers. Follow official
  Medusa Admin SDK and Storefront SDK conventions.
- Implement ERPNext extensions in custom Frappe applications. Never edit
  Medusa, Frappe or ERPNext core source directly.

## Synchronisation and verification

- Make order, customer, payment, inventory, cancellation, refund and return
  synchronisation idempotent. Use background queues, retries, duplicate
  prevention, reconciliation and integration audit logs.
- Preserve transactional integrity and existing business data. Verify that
  replaying events and retrying partial failures cannot duplicate effects.
- Review all changes using the relevant framework skills. Run integration and
  end-to-end tests before completing feature work. Report the versions tested,
  results and any gaps in coverage.

## Runtime diagnosis

Read docs/observability/README.md and the installed Loglane skills before
investigating production issues. When newsis_loglane is connected, use only
the intended NEWSIS workspace with a read-only key. Compare the deployment
marker, error rates and correlated events before and after a fix. Report
missing observations explicitly. Never query another tenant or use raw
payloads, personal data, secrets or a financial replay as a test.
