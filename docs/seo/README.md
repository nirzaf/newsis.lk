# Search and AI discovery

How NEWSIS.lk presents its shop to search engines and AI assistants, how to change it and how to check it.

The shop now sends its products, page links, metadata and structured data in the first response. Pages, Markdown copies, structured data, the sitemap and `llms.txt` read one catalogue record, so they agree on names, prices and stock.

## Find what you need

| Task | Page |
| --- | --- |
| See what was wrong and what was measured | [Baseline audit](baseline-audit.md) |
| Understand how the parts fit together | [Architecture](seo-architecture.md) |
| Change how product lists load or paginate | [Server-side rendering](server-side-rendering.md) |
| Change a title, description or canonical rule | [Metadata](metadata-management.md) |
| Change or extend JSON-LD | [Structured data](structured-data.md) |
| Change what the sitemap contains | [Sitemap](sitemap-management.md) |
| Change `llms.txt` or the Markdown pages | [AI search](ai-search-optimisation.md) |
| Review `robots.txt` and crawler access | [Crawler access](crawler-accessibility.md) |
| Find out how old a price can be | [Caching](caching-and-invalidation.md) |
| Compare speed before and after | [Performance](performance-benchmarks.md) |
| Check a release or roll it back | [Production verification](production-verification.md) |
| Solve a problem | [Troubleshooting](troubleshooting.md) |
| See the status of each requirement | [Implementation checklist](implementation-checklist.md) |

## Test commands

Run these in `apps/storefront`. The test shop is a small local server with a fixed catalogue. No command here contacts production except the crawl, which only reads.

```sh
export VITE_MEDUSA_BACKEND_URL=http://127.0.0.1:9100 VITE_STOREFRONT_URL=https://newsis.lk VITE_MEDUSA_PUBLISHABLE_KEY=pk_test_only
pnpm build
pnpm test          # rules for metadata, listings, the sitemap and structured data
pnpm test:seo      # every crawler-facing response of the built shop
```

The browser check needs Chrome and [uv](https://docs.astral.sh/uv/). Start the test shop in one terminal and run the check from the repository root in another.

```sh
pnpm test:seo:serve
uv run --with playwright python scripts/verify-seo.py http://127.0.0.1:5190
```

Read a running shop the way a crawler does:

```sh
pnpm seo:crawl https://newsis.lk report.json
```

## What runs where

| Check | When | Blocks a release |
| --- | --- | --- |
| Rules, responses and browser check with the test shop | Every pull request and push, in the `storefront` job of [NEWSIS delivery](../../.github/workflows/newsis.yml) | Yes |
| Crawl of the live shop and three Lighthouse reports | Mondays, or by hand, in [Storefront SEO audit](../../.github/workflows/storefront-seo-audit.yml) | No |

[Release Notes](../release-notes/README.md)
