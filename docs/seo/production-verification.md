# Production verification

## Release

A merge to `main` releases automatically after the checks and server staging pass. See the [delivery runbook](../../deploy/ci/README.md). The change has no database migration, no new environment variable and no new service.

```mermaid
flowchart TD
  A[Pull request checks pass] --> B[Owner approves the merge]
  B --> C[Server stages and releases]
  C --> D[Release receipt matches the commit]
  D --> E[Run the crawl]
  E -->|No problems| F[Check by hand and in search tools]
  E -->|Problems| G{Shop usable?}
  G -->|Yes| H[Fix in a new pull request]
  G -->|No| I[Roll back]
```

## Check after release

1. Confirm the release receipt for the exact commit.
2. Run the crawl. It must report no problems.

   ```sh
   cd apps/storefront
   pnpm seo:crawl https://newsis.lk report.json
   ```

3. Open the homepage on a phone and a computer. The hero must look as before.
4. Open Hair care, sort it, filter it and open a product.
5. Add a product to the cart if one is in stock. Do not place a real order for this check.
6. Test one product in the [Rich Results Test](https://search.google.com/test/rich-results).
7. Run **Storefront SEO audit** in GitHub Actions and compare it with [Performance](performance-benchmarks.md).

## Search tools

These need the owner's accounts.

| Tool | Task |
| --- | --- |
| Google Search Console | Submit the sitemap. Inspect the homepage, Hair care and one product. Watch **Pages** and **Merchant listings** for two weeks. |
| Bing Webmaster Tools | Submit the sitemap and inspect the same pages. |
| Cloudflare | [Confirm the real crawlers](crawler-accessibility.md#confirm-the-real-crawlers). |

Search engines choose when to crawl and what to index. Report only what these tools show.

## Roll back

Revert the merge commit in a new pull request and release it. Nothing in the database has to be restored. The previous version ignores `?page=`, so links to later pages open the first page.
