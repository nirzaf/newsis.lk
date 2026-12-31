# NEWSIS.lk changelog

[Release Notes](README.md) › [User Guide](user-guide/README.md) › NEWSIS.lk changelog

[User Guide](user-guide/README.md) · [Coverage and limitations](coverage.md)

The entries below use Git author dates and abbreviated commit IDs. The audited main history has no release tags or published GitHub Releases. Component numbers are recorded only where the repository names them. Dates do not certify a production cutover.

## 31 December 2026

### Empty bottle returns in Field Sales

`03e805f`, `53ae0c4`, merged as `1afd290` in pull request #74. Merged in source; the [production schema handoff](../../deploy/ci/bottle-schema-handoff.md) is required before installation is confirmed. Once installed, it remains off until a System Manager completes the [switch-on steps](user-guide/15-field-sales/README.md#switch-on-bottle-returns).

| Change | Operational effect |
| --- | --- |
| Representatives [record empty bottles at checkout](user-guide/15-field-sales/README.md#record-bottles-at-checkout) by size, with a base value they can change for one invoice. The invoice shows gross total, bottle credit and net amount payable. | Collect only the net amount. Offline entries sync with the invoice and never post twice. The base value changes only when a manager edits it. |
| Bottles join the vehicle's own empty bottle stock, separate from saleable stock. Representatives [send them to the Bottle Store](user-guide/15-field-sales/README.md#send-bottles-to-the-bottle-store) from **More → Empty bottles**. | Shift stock counts and sales availability are unchanged. Transfers wait for the storekeeper and show their status on the device. |
| Storekeepers [count and inspect bottles](user-guide/15-field-sales/README.md#receive-and-inspect-bottles) on the new **Bottle returns** management page. | Only counted bottles are received. Shortage and excess are recorded. Only approved bottles can be issued to production. |
| Managers [reverse a bottle return](user-guide/15-field-sales/README.md#reverse-a-bottle-return) once, and cancelling the invoice does the same. Six [bottle reports](user-guide/15-field-sales/README.md#bottle-reports) cover vehicles, customers, transfers, the Bottle Store, value overrides and manufacturing issues. | Posted bottle records cannot be edited or cancelled outside the reversal. |

Before go-live, NEWSIS must confirm bottle item codes, valuation and accounts, the tax treatment of the credit, who inspects, shortage handling and base values. See the [decisions list](user-guide/15-field-sales/README.md#decisions-before-go-live) and the [design notes](../../newsis-field-sales/docs/BOTTLE_RETURNS.md). The new bottle records need a database migration that the automatic delivery does not apply.

## 28 December 2026

### Field Sales 2.6

[Choose a transaction](user-guide/15-field-sales/README.md) covers direct invoicing, Pre Order confirmation printing and the credit switch. Special Orders are retired for new work. Previous records remain available for review. Thermal invoices retain the centered 2.5 format without the QR or extra local reference.

## 27 December 2026

### Storefront management in QTS Commerce

Open **Storefront** to edit banners, offers, flash sales, announcements, seasonal themes, media and the homepage. Review the current draft at three sizes, schedule it in Colombo time or publish immediately. The [illustrated guide](../storefront-centre.md) covers access, previews, publishing and restoring an earlier version.

The shop keeps the original Rose and Earth campaigns until an administrator publishes a change. Medusa applies eligible discounts at checkout. ERPNext remains responsible for retail prices and inventory. The [operator runbook](../../deploy/ci/README.md) describes the two additive migrations, verification and initial access.

### ERPNext Desk startup incident

The launcher opened, but selecting ERPNext left Home showing loading placeholders. Login and API health checks still passed. Chrome traced the failure to the balance SMS script reading the first route segment during `app_ready`, before Frappe had resolved the initial route. The exception interrupted Desk startup and caused a second error when the sidebar opened.

The script now waits for a route and checks again on `page-change`. Its asset version changed so browsers fetch the fix. The [startup regression test](../../newsis_sidebar/tests/customer-sms.test.mjs) runs in the policy checks. It covers a missing route, unrelated pages, permissions, duplicate buttons and leaving the report.

For future Desk script changes, check a fresh signed-in launch and a direct Home reload in Chrome. Open Stock, then Accounts Receivable. Verify that the sidebar works, the console has no startup errors and only authorised users get one **Send balance SMS** button. No customer message is needed for this check.

## 24 December 2026

| Record | Change | Operational effect |
| --- | --- | --- |
| Made-to-order sales | A size with **Allow Negative Stock** ticked in ERPNext stays on sale at zero stock. Other sizes keep the stock limit. | Tick the size, not the template, and set its valuation rate first. Watch negative balances and plan production from them. See the [sync guide](../../qts-sync/README.md). |
| `72f0d5f`, `93cae5a`, `b5ad707` | Shop, category and collection pages send their products in the first response. Longer lists have numbered pages. Page titles, link previews, structured data, sitemap, `llms.txt` and Markdown product pages use one catalogue record. | Product cards now show stock. A sold-out catalogue says "Out of stock" in every list. A catalogue outage shows an error page. See [Search and AI discovery](../seo/README.md). |
| `0068637` | Tests for the content that search engines and assistants receive, and a weekly read-only audit of the live shop | Delivery stops when a list loses its products or an address loses its canonical. See [production verification](../seo/production-verification.md). |

## 21 December 2026

| Record | Change | Operational effect |
| --- | --- | --- |
| `6fcf455`, `eb74baa`, `306e543`, `6ba393a` | Delivery checks, readiness fixes, same-run Field Sales builds and server acknowledgement | [Deployment administrators](user-guide/18-maintenance-and-backup/README.md) must match commit, run and attempt. Schema and infrastructure changes need separate handling. |
| `80e15ce`, `2901aec` | Checkout holds, inventory validation, payment and delivery checks, discrepancy detection | Review [stock conflicts](user-guide/06-inventory-management/README.md) and [unposted finance](user-guide/09-payment-management/README.md). Stale stock can now block checkout. Existing review-only orders stay manual. |
| `faf60ec` | Store design, pack units, short codes, workspace tiles, Field Sales 1.2 and app 0.3.0 | [Product codes](user-guide/04-product-management/README.md) affect labels and integrations. Coordinate both systems and mappings before any rename. [Field Sales](user-guide/15-field-sales/README.md) separates production from training. |
| `7985d88` through `eed5cdf` | Field Sales 1.1 added offline history, paid and free lines and discount checks. Fixes preserve earlier credits and prevent double use of vehicle stock. | Newer clients request pricing version 2. [Check the queue](user-guide/15-field-sales/README.md) before upgrading. Test app migrations on a disposable site. |
| `30576a5`, `a70ef17`, `ce7c4e4`, `3660f85` | Original Field Sales pilot, device registration, receipt printing and local storage | The original pilot notes are historical. Use the [current workspace list](user-guide/01-getting-started/README.md). Printer and Android hardware acceptance remain separate. |
| `45aa790`, `103c2c7`, `23694c8` | Searchable [Admin guides](user-guide/admin-reference.md), contextual help and order reconciliation | Check existing records before manual posting. |
| `be5b405`, `089ea13`, `19aa5d1` | Separate login hosts, role-aware portal and people functions | Use the [correct sign-in](user-guide/01-getting-started/README.md). HR functions require installed HRMS and assigned rights. |
| `fd7eb65`, `f35bea5`, `fe9e448`, `c583ad5` | Integrated shop, product search, campaigns, category photos, transactional mail and recovery | Use [account recovery](user-guide/03-storefront/README.md) and verify delivery independently of mail acceptance. |

## Earlier storefront history

- 15 July 2026 · `7dbad85` added Charcoal Shampoo to the earlier catalogue. [Current products](user-guide/04-product-management/README.md) come from ERPNext.
- 10 July 2026 · `7587068` and `8629da0` added structured data and canonical links. [Current discovery routes](user-guide/22-technical-documentation/README.md) belong to the integrated shop.
- 2–7 July 2026 · `3a81fb6`, `f3c754c`, `5644f0a` and `ef46c8f` record the original site, basket and product pages. Earlier receipt screens are historical. Follow [current checkout](user-guide/03-storefront/README.md).

## Documentation update on this branch

**Guides → Release Notes** adds the handbook, index and history. No database migration, changes to roles or posting rules. The Admin links target main and become available there when published. The separate performance branch is outside this history.

---

[← Previous · NEWSIS.lk Release Notes](README.md) | [Back to User Guide](user-guide/README.md) | [Next · NEWSIS.lk User Guide →](user-guide/README.md)

[Back to Release Notes](README.md) · [Feature index](user-guide/feature-index.md) · [Glossary](user-guide/glossary.md)
