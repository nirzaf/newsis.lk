# Structured data

Each page has one JSON-LD script. The builders are in `apps/storefront/src/lib/seo/structured-data.ts`.

| Page | Types |
| --- | --- |
| Homepage | `OnlineStore`, `WebSite` |
| Shop, category, collection | `CollectionPage` with `ItemList`, `BreadcrumbList` |
| Product with one size | `Product` with `Offer`, `BreadcrumbList` |
| Product with several sizes | `ProductGroup` with one `Product` and `Offer` per size, `BreadcrumbList` |
| Gallery | `ImageGallery` with `ImageObject` |
| About, Contact, other pages | `AboutPage`, `ContactPage` or `WebPage`, `BreadcrumbList` |

## Decisions

| Item | Decision |
| --- | --- |
| Reviews and ratings | Not published. The shop has none. |
| Barcode (`gtin`) | Published only when the ERP value has a valid length and check digit. No live product has one yet. |
| Sale price | The old price is added as a strikethrough price only during a real sale. |
| Return and shipping terms | The organisation links to the returns page. Exact terms appear only when they are recorded on the Medusa region. |
| `FAQPage` | Left out. Google no longer shows FAQ results. |
| `Article` | Left out. The tips have no address, author or date of their own. |
| Prices in lists | Left out. The product page carries them, so two places cannot disagree. |

## Safety

Names and descriptions come from the ERP. `serializeJsonLd` escapes `<` and line separators so that no value can close the script. A test product with `</script>` in its name covers this.

## Check a change

`pnpm test:seo` checks required fields, price format, currency, availability, positions and absolute addresses, and compares every offer with the store. After a release, test a product address in the [Rich Results Test](https://search.google.com/test/rich-results) and the [Schema Markup Validator](https://validator.schema.org/).
