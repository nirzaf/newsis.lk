# Server-side rendering

## How a list reaches the reader

```mermaid
sequenceDiagram
  participant R as Browser or crawler
  participant S as Storefront server
  participant M as Medusa
  R->>S: GET /lk/categories/hair?page=2
  S->>M: Category, then products 25 to 48
  alt Products found
    S-->>R: 200 with cards, page links and the query result
    Note over R: React reuses the result. No second product request.
  else Page is past the end, or the category does not exist
    S-->>R: 404
  else Medusa fails
    S-->>R: 500, not stored in any cache
  end
```

`loadListing` in `lib/data/listing.ts` waits for the products on the server. In the browser it starts the same request without waiting, so moving between lists still shows the loading message.

The loader and the component must build the same query. Both call `listingQuery`. If you change the query in one place only, the browser fetches the list again and the browser check fails.

## Page addresses

| Address | Answer |
| --- | --- |
| `/lk/store` | Page 1, its own canonical |
| `/lk/store?page=2` | Page 2, its own canonical |
| `?page=1`, `?page=abc`, `?page=0`, `?page=1.5` | Page 1, canonical without the parameter |
| A page past the end | 404 |
| `?sort=title`, `?utm_source=…` | Canonical without the parameter |
| Any filter or other order | 200, `noindex, follow`, no canonical |
| An empty category | 200, `noindex, follow`, left out of the sitemap |

Lists show 24 products. "Load more" is a link to the next page. With scripts it adds the products to the current list. Without scripts it opens the next page. Numbered links below it reach every page.

## What a card contains

Name, image with descriptive text, size, stock, price, the old price when there is a sale, and a normal link. The category is in the page heading and breadcrumb. The short description is on the product page and in `llms.txt`, not on the card, because the card design has no place for it.

## Requested fields

`LISTING_FIELDS` names each field a card needs. Medusa has two behaviours to remember:

- `*variants` returns every field, including ERP metadata. Name the fields instead.
- `categories.id` returns nothing. Only `*categories` returns a product's categories.

The test shop copies both behaviours.
