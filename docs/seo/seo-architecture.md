# Architecture

ERPNext owns products, prices and stock. Medusa serves them to the shop. The storefront reads Medusa once and renders every format from the same record.

```mermaid
flowchart LR
  E[ERPNext] -->|catalogue bridge| M[Medusa Store API]
  M --> C[Catalogue reads<br/>lib/data/catalog.ts]
  C --> V[Product view<br/>lib/catalog/product.ts]
  C --> L[Listing rules<br/>lib/catalog/listing.ts]
  V --> P[Product page]
  V --> J[Structured data]
  V --> D[Markdown page]
  L --> S[Shop, category and collection pages]
  C --> X[sitemap.xml]
  C --> T[llms.txt]
  G[SEO rules and page copy<br/>lib/seo/config.ts] --> P & S & J & X & T
```

## Where things live

Paths are relative to `apps/storefront/src`.

| File | Responsibility |
| --- | --- |
| `lib/seo/config.ts` | Brand facts, page titles and descriptions, category copy, cache values, private paths |
| `lib/seo/head.ts` | Builds head tags: title, description, canonical, robots, hreflang, link previews |
| `lib/seo/structured-data.ts` | Builds and escapes JSON-LD |
| `lib/seo/sitemap.ts`, `lib/seo/llms.ts` | Render the discovery files |
| `lib/catalog/product.ts` | The one product view used by the page, JSON-LD and Markdown |
| `lib/catalog/listing.ts` | What a list address means: page, order, filters, canonical |
| `lib/catalog/markdown.ts` | Renders the Markdown page |
| `lib/data/catalog.ts` | Cached public catalogue reads |
| `lib/content/tips.ts` | Grooming tips and the products they mention |
| `start.ts` | Headers for private pages and errors, Markdown by `Accept` header |
| `../server.mjs` | One spelling per address, long caching for built files |

## Rules the code keeps

- An API failure is an error. Only a confirmed absence is a 404.
- Product metadata passes through a list of allowed fields: benefits, directions, details and the Daraz link. Anything else from the ERP stays on the server.
- The server never renders a cart, account or order for a shopper. Those load in the browser after sign-in.
- The homepage hero in `pages/home.tsx` is outside this work and is unchanged.
- Medusa, Frappe and ERPNext source, the database and the integration were not changed.
