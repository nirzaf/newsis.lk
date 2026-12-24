# Sitemap

`https://newsis.lk/sitemap.xml` is generated from the live catalogue. There is no file to edit.

## What it contains

The homepage, the shop, each category and collection that has products, every published product, and the information pages in `PAGES`.

It leaves out cart, checkout, account, order and search pages, filters, later list pages, empty categories, Markdown copies and `/lk/our-story`. Later list pages can still be indexed. Crawlers find them through the page links.

## Dates

`lastmod` is the date Medusa records for a product. A list uses the newest date among its products. Information pages have no recorded date, so they have no `lastmod`.

## Behaviour

- A new or removed product appears after the server cache and the one-hour browser and proxy cache expire. See [Caching](caching-and-invalidation.md).
- If Medusa cannot be read, the answer is 503 with `Retry-After`. A partial sitemap would tell crawlers that products were removed.
- One file holds up to 50,000 addresses. Split it before the catalogue gets near that size.

## Check it

```sh
pnpm seo:crawl https://newsis.lk
```

The crawl opens each address and fails when one is not a complete canonical page. It also reports any indexable page that the shop links to but the sitemap leaves out.
