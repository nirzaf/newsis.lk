# Baseline audit

Measured on 24 December 2026 against the live shop, before any change. The live shop ran the storefront at `877dd29` or earlier.

## What crawlers received

| Page | Status | Problem |
| --- | --- | --- |
| Shop and all four categories | 200 | "Loading products…", no product links, no canonical, no structured data |
| `/lk/store?page=99` | 200 | The same empty page, so any page number looked valid |
| About, Our story, Grooming Tips, Gallery, FAQ, Contact, Shipping, Payments, Cart, Account | 200 | Title "Newsis" and no description |
| Homepage | 200 | Generic description ("our curated collection of products") |
| Products | 200 | Correct product data, but no links to related products or the category |
| `/LK/store` | 200 | A second address for the shop page |
| Cart, account | 200 | Could be indexed |

The crawl in `apps/storefront/tests/seo/crawl.mjs` read 35 sitemap pages in 71 requests and reported 428 problems. The largest groups were missing link-preview tags on all 35 pages, no list linking to any of the 20 products, 14 pages without a canonical address and 14 without structured data. The number depends on the rules in that script. Use it to compare runs, not as a score.

## Root causes

1. Product lists were fetched only by the browser. The server sent a loading message.
2. Each route wrote its own head tags. Pages without any fell back to "Newsis".
3. A failed catalogue request and a missing product were handled the same way, so an outage could answer 404.
4. Lists had no addresses for later pages. "Load more" was a button.
5. The page data included complete ERP metadata for each product, including internal item codes that shoppers do not need.
6. `llms.txt`, the Markdown pages and the structured data each built their own product view.

## Facts about the catalogue

These come from the live store API on the same day. They limit what the shop can publish.

- 20 products in 4 categories, no collections.
- Every product had a stock level of 0, so every format says "Out of stock".
- No barcodes, sale prices, category descriptions, shipping rates or return periods are recorded.
- There are no reviews or ratings, so none are published.
- Ingredients were removed from the shop by an earlier decision (`6ae28ab`) and stay unpublished.
