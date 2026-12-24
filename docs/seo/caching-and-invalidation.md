# Caching and invalidation

```mermaid
flowchart LR
  M[Medusa] --> S["Server memory<br/>15 s fresh, 60 s at most"]
  S --> H["Shared cache, if one is enabled<br/>60 s, then 60 s while it refreshes"]
  H --> B[Browser<br/>checks each time]
```

| Response | `Cache-Control` |
| --- | --- |
| Shop, category, product and information pages | `public, max-age=0, s-maxage=60, stale-while-revalidate=60` |
| Markdown, `llms.txt`, `sitemap.xml`, `robots.txt` | `public, max-age=3600` |
| Cart, checkout, account, order | `private, no-store` |
| Errors and missing pages | `private, no-store` |
| Files under `/assets/` from the build | `public, max-age=31536000, immutable` |
| Browser requests to `/commerce/` | `no-store` |

## How old can a price be?

Catalogue entries on the server expire on time. Nothing has to be cleared after a change.

- Page: up to 1 minute after Medusa has the new value. Cloudflare does not store HTML today (`cf-cache-status: DYNAMIC`). If it is configured to, allow up to 3 minutes.
- Category and collection names: up to 5 minutes.
- Markdown copy: a client or proxy may keep it for 1 hour. The page has the current value.
- Checkout: always current. Medusa and the stock service check the price and stock again before an order is accepted.

A test changes a price, sells out a product and removes another, then checks that the page, list and Markdown follow within a minute.

## Private data

Public pages set no cookie and contain nothing about the visitor. The server does not read a cart or customer when it renders. Cached functions in `lib/data/catalog.ts` take only a handle and a region. Do not use them for anything that depends on a shopper.

## Clear everything

Restart the storefront container to empty its memory. If an edge rule for HTML is added later, purge that zone in Cloudflare as well.

## Option for later

A Cloudflare rule that caches anonymous HTML would shorten the first response. It must skip `/lk/cart`, `/lk/checkout`, `/lk/account`, `/lk/order` and `/commerce/`, respect the origin's `Cache-Control`, and vary on `Accept` because product pages can answer in Markdown. This is a change to production infrastructure and needs the owner's approval.
