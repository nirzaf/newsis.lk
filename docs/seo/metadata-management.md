# Metadata

All page copy is in `apps/storefront/src/lib/seo/config.ts`.

| Page | Title pattern | Source |
| --- | --- | --- |
| Homepage | NEWSIS \| Personal Care & Grooming in Sri Lanka | `HOME` |
| Shop | Shop Personal Care & Grooming Products \| NEWSIS Sri Lanka | `SHOP` |
| Known category | Hair Care Products in Sri Lanka \| NEWSIS | `CATEGORY_COPY` |
| Other category | {Name} Products \| NEWSIS Sri Lanka | `lib/catalog/listing.ts` |
| Collection | {Name} Collection \| NEWSIS Sri Lanka | `lib/catalog/listing.ts` |
| Page 2 and later | {Title} – Page 2 \| … | `lib/catalog/listing.ts` |
| Product | {Product} \| NEWSIS Sri Lanka | Medusa title |
| Information page | One entry each | `PAGES` |

## Change a title or description

1. Edit the entry in `config.ts`. Describe what is on the page and nothing more.
2. Run `pnpm test:seo`. It rejects duplicate titles and descriptions, titles over 75 characters and descriptions over 165.

A description entered on the category in Medusa takes priority over `CATEGORY_COPY`.

## Add an information page

Add the route, then an entry in `PAGES` with the same key as its path. The head tags, sitemap and `llms.txt` use that entry. Use `pageHead` in the route.

## Canonical and robots rules

- Each indexable page names itself as canonical, with the production origin.
- Product sizes (`?variant=`) share the product's canonical.
- `/lk/our-story` shows the About page, so its canonical is `/lk/about`.
- Cart, checkout, account and order pages send `noindex, nofollow` in the page and in the `X-Robots-Tag` header.
- Search results are `noindex, follow`.
- hreflang appears only when a page exists for two or more countries. Today there is one country, `lk`, so there is none.

## Link previews

Every indexable page has Open Graph and X tags. Products use their own photo, categories and some pages use an existing photo, and the rest use `/images/social.jpg`, which is cropped from the existing brand banner.
