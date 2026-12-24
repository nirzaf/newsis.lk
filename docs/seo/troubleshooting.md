# Troubleshooting

| Problem | Likely cause | What to do |
| --- | --- | --- |
| A list says "Loading products…" in the page source | The route no longer waits for `loadListing` | Restore the loader. `pnpm test:seo` covers it. |
| The browser requests products again after loading a list | The loader and the component build different queries | Use `listingQuery` in both. |
| A list answers 500 | Medusa failed or timed out | Check the API health, then the storefront log. Do not turn the error into an empty list. |
| A product answers 404 | It is unpublished, or is not in the sales channel | Check the product in Commerce Admin, then the catalogue bridge. |
| An old price is still shown after 5 minutes | The new price has not reached Medusa | Compare the Medusa price with ERPNext and check the bridge. |
| Categories are missing from the sitemap or `llms.txt` | A query asks for `categories.id` | Ask for `*categories`. Medusa ignores the short form. |
| `sitemap.xml` or `llms.txt` answers 503 | The catalogue could not be read | It recovers by itself when Medusa answers. |
| The page and Markdown show different prices | An older Markdown copy is cached | Wait one hour, or request it with `Cache-Control: no-cache`. |
| Search results show an old title | The engine has not crawled the page again | Request indexing in Search Console. The time is the engine's choice. |
| A crawler gets 403 | A Cloudflare rule | See [Crawler access](crawler-accessibility.md). GPTBot is blocked on purpose. |
| React reports a hydration error | Server and browser rendered different values, often a date or a random value | Move the value into the loader. |
| `pnpm test:seo` cannot start | Port 9100 or 5190 is in use, or the build used another backend address | Stop the other process and build with the address in the [test commands](README.md#test-commands). |
