# Implementation checklist

Status on 24 December 2026, before release.

- **Verified** means a recorded check passed on the release candidate: the built shop with the test catalogue, the live catalogue, or both. It does not mean production.
- **Implemented** means the work is done and one named check is still open.
- **Blocked** means the check needs a release or an account.

| ID | Requirement | Status | Evidence or open point |
| --- | --- | --- | --- |
| SEO-001 | Homepage hero unchanged | Verified | Same position, markup and pixels at 1440, 768 and 390 px. `pages/home.tsx` has no changes. |
| SEO-002 | Hair products in the first HTML | Verified | 11 of 11 live products |
| SEO-003 | All populated categories work without scripts | Verified | All 4 live categories in the crawl, and the browser check with scripts off |
| SEO-004 | Product links are normal links | Verified | `test:seo`, browser check |
| SEO-005 | Page links reach every product | Verified | 27-product test category over 2 pages |
| SEO-006 | Filters, order and search still work | Verified | `verify-shop.py` and `verify-seo.py` |
| SEO-007 | Clothing or generic shop description removed | Verified | Crawl rule for every page and `llms.txt` |
| SEO-008 | `llms.txt` accurate | Verified | Every link answers 200 and is canonical |
| SEO-009 | Markdown matches the catalogue | Verified | Every test product and all 20 live products |
| SEO-010 | Shop canonical | Verified | `test:seo` |
| SEO-011 | Category canonicals | Verified | `test:seo` |
| SEO-012 | Grooming Tips metadata | Verified | Crawl |
| SEO-013 | Gallery metadata | Verified | Crawl |
| SEO-014 | Homepage description | Verified | Crawl |
| SEO-015 | Structured data valid | Implemented | Our own rules pass on every page. Google's Rich Results Test needs the public address. |
| SEO-016 | Sitemap has every eligible page | Verified | 36 pages. The crawl reports any linked indexable page that is missing. |
| SEO-017 | Sitemap addresses are canonical | Verified | Crawl |
| SEO-018 | Private pages not indexed | Verified | Page tag and header |
| SEO-019 | Price and stock changes replace cached values | Verified | Test shop, within one minute |
| SEO-020 | No personal data in shared caches | Verified | No cookies on public pages, `no-store` on private ones |
| SEO-021 | No hydration errors or repeated product requests | Verified | Browser check |
| SEO-022 | Regression checks pass | Verified | Type check, build, shop, policy and container checks |
| SEO-023 | Automated SEO tests | Verified | 28 tests and one browser check in CI |
| SEO-024 | Documentation and release notes | Verified | Handbook check |
| SEO-025 | Crawler access in production | Blocked | Names checked before release. Confirm verified crawlers in Cloudflare after release. |
| SEO-026 | Search Console | Blocked | Needs the owner's account |
| SEO-027 | Performance measured and documented | Verified | [Performance](performance-benchmarks.md). The homepage score and LCP targets are not met. |
| SEO-028 | No invented claims | Verified | Every fact comes from the catalogue, existing pages or measurements. Existing product claims were not reviewed medically. |

Implemented: 26 of 28 (93%). Verified on the release candidate: 25 of 28 (89%). Verified in production: 0 of 28 until the release.

## Information needed from the business

| Finding | Why it matters |
| --- | --- |
| All 20 products have no stock | Lists, structured data and Markdown say "Out of stock", because that is what the catalogue says. |
| The FAQ says products are sold only through the Daraz store | It contradicts the shop's own checkout. |
| Solid Nivaran is described as "fast-acting pain relief" for headaches | It is a health claim. Confirm that the company may make it. |
| The styling tip names "Styling Partner Wax 04" | It is not in the catalogue, so it has no link. |
| Shipping rates and return periods are not set on the Medusa region | Exact terms cannot appear in structured data. |
| No barcodes in ERPNext | Google uses them to match products. |
| No category descriptions in Medusa | The shop uses its own short text. |
| Ingredients are hidden | An earlier decision. Shoppers and assistants ask for them. |

## Optional next steps

- Generate smaller product photos.
- Split the shop's script by page.
- Cache anonymous HTML at Cloudflare.
- Give each grooming tip its own address, author and date. Article markup would then be accurate.
