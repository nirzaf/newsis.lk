# AI search

## llms.txt

`https://newsis.lk/llms.txt` introduces the brand as "NEWSIS is a Sri Lankan personal care and grooming brand." and links to the shop, categories, products, Grooming Tips, Gallery, About, Contact, Shipping, Returns, FAQ and the sitemap. It is generated from the catalogue. It leaves out prices and stock, because those change and the product pages carry them.

`llms.txt` is a proposed convention. No search engine has said that it affects ranking.

## Markdown product pages

Add `.md` to a product address, or request the normal address with `Accept: text/markdown`.

A Markdown page has the title, description, canonical address, brand, category, price, currency, stock, each size with its SKU, benefits, directions, details, images, related products and the date of the last change. It uses the same product record as the page.

- `.md` addresses send `X-Robots-Tag: noindex`, so they do not compete with the page. The canonical address is in the text.
- A removed product answers 404. A failed catalogue read answers 503.
- Ingredients and safety information are not in the store's public data, so they are not shown.

## Write content that can be quoted

- State the size, use and price in the product record in ERPNext. The shop repeats it everywhere.
- Avoid claims that the company cannot support. An assistant may repeat them without the context.
- Fill in the missing facts listed in the [checklist](implementation-checklist.md#information-needed-from-the-business).

## What is not promised

These changes make the shop readable. They do not prove that an assistant has read it or will recommend it. Check server or Cloudflare logs before reporting visits by a crawler.
