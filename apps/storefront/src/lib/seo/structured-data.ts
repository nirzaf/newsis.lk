import { SEO } from "@/lib/seo/config"
import type { CatalogProduct, CatalogVariant } from "@/lib/catalog/product"

export type JsonLd = { "@type": string; [key: string]: unknown }
export type Crumb = { name: string; url: string }

/** Product names come from ERPNext, so close every route from text to markup. */
export const serializeJsonLd = (items: JsonLd[]) =>
  JSON.stringify({ "@context": "https://schema.org", "@graph": items })
    .replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")

export const organizationId = (siteUrl: string) => `${siteUrl}/#organization`
const websiteId = (siteUrl: string) => `${siteUrl}/#website`

export function onlineStore({ siteUrl, countryCode, returnPolicies }: {
  siteUrl: string; countryCode: string; returnPolicies?: JsonLd[] | Record<string, unknown>[]
}): JsonLd {
  const org = SEO.organization
  return {
    "@type": "OnlineStore",
    "@id": organizationId(siteUrl),
    name: SEO.brand,
    legalName: org.legalName,
    url: `${siteUrl}/${countryCode}`,
    logo: siteUrl + org.logo,
    email: org.email,
    telephone: org.telephone,
    address: {
      "@type": "PostalAddress",
      streetAddress: org.street,
      addressLocality: org.city,
      addressCountry: org.countryCode,
    },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      email: org.email,
      telephone: org.telephone,
      areaServed: org.countryCode,
    },
    // Exact terms are published only when the region has them. Otherwise point to the policy page.
    hasMerchantReturnPolicy: returnPolicies?.length ? returnPolicies : {
      "@type": "MerchantReturnPolicy",
      merchantReturnLink: `${siteUrl}/${countryCode}/returns`,
    },
  }
}

export const webSite = ({ siteUrl, countryCode }: { siteUrl: string; countryCode: string }): JsonLd => ({
  "@type": "WebSite",
  "@id": websiteId(siteUrl),
  name: SEO.brand,
  alternateName: "NEWSIS.lk",
  url: `${siteUrl}/${countryCode}`,
  inLanguage: SEO.language,
  publisher: { "@id": organizationId(siteUrl) },
  potentialAction: {
    "@type": "SearchAction",
    target: {
      "@type": "EntryPoint",
      urlTemplate: `${siteUrl}/${countryCode}/search?q={search_term_string}`,
    },
    "query-input": "required name=search_term_string",
  },
})

export const breadcrumbs = (items: Crumb[]): JsonLd => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) => ({
    "@type": "ListItem", position: index + 1, name: item.name, item: item.url,
  })),
})

export const webPage = ({ type = "WebPage", name, description, url, siteUrl, ...rest }: {
  type?: "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage"
  name: string; description: string; url: string; siteUrl: string; [key: string]: unknown
}): JsonLd => ({
  "@type": type,
  "@id": url,
  name, description, url,
  inLanguage: SEO.language,
  isPartOf: { "@id": websiteId(siteUrl) },
  ...rest,
})

export const imageGallery = ({ images, ...page }: {
  name: string; description: string; url: string; siteUrl: string
  images: { url: string; name: string; caption: string }[]
}): JsonLd => ({
  ...webPage(page),
  "@type": "ImageGallery",
  associatedMedia: images.map(image => ({
    "@type": "ImageObject", contentUrl: image.url, name: image.name, caption: image.caption,
  })),
})

/** A listing links to product pages, which carry the prices. Repeating offers here could disagree with them. */
export const collectionPage = ({ products, offset, total, ...page }: {
  name: string; description: string; url: string; siteUrl: string
  products: { name: string; url: string }[]; offset: number; total: number
}): JsonLd => webPage({
  ...page,
  type: "CollectionPage",
  mainEntity: {
    "@type": "ItemList",
    numberOfItems: total,
    itemListElement: products.map((product, index) => ({
      "@type": "ListItem", position: offset + index + 1, name: product.name, url: product.url,
    })),
  },
})

// Google accepts only these schema.org properties as variant axes.
const VARIANT_AXES: Record<string, "size" | "color" | "material" | "pattern"> = {
  size: "size", color: "color", colour: "color", material: "material", pattern: "pattern",
}

type OfferExtras = { shippingDetails?: unknown; hasMerchantReturnPolicy?: unknown }

function offer(variant: CatalogVariant, url: string, siteUrl: string, extras: OfferExtras) {
  if (variant.price == null || !variant.currency) return undefined
  const price = variant.price.toFixed(2)
  return {
    "@type": "Offer",
    url,
    sku: variant.sku,
    price,
    priceCurrency: variant.currency,
    ...(variant.originalPrice != null ? {
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        priceType: "https://schema.org/StrikethroughPrice",
        price: variant.originalPrice.toFixed(2),
        priceCurrency: variant.currency,
      },
    } : {}),
    availability: `https://schema.org/${variant.inStock ? "InStock" : "OutOfStock"}`,
    itemCondition: "https://schema.org/NewCondition",
    seller: { "@id": organizationId(siteUrl) },
    ...extras,
  }
}

function variantAttributes(variant: CatalogVariant) {
  const known: Record<string, string> = {}
  const other: { "@type": "PropertyValue"; name: string; value: string }[] = []
  for (const { name, value } of variant.options) {
    const axis = VARIANT_AXES[name.toLowerCase()]
    if (axis) known[axis] = value
    else other.push({ "@type": "PropertyValue", name, value })
  }
  return { ...known, ...(other.length ? { additionalProperty: other } : {}) }
}

export function productData(product: CatalogProduct, siteUrl: string, extras: OfferExtras = {}): JsonLd {
  const shared = {
    name: product.title,
    description: product.description || product.title,
    ...(product.images.length ? { image: product.images } : {}),
    brand: { "@type": "Brand", name: SEO.brand },
    ...(product.category ? { category: product.category.name } : {}),
    url: product.url,
  }
  const identify = (variant: CatalogVariant) => ({
    sku: variant.sku,
    ...(variant.gtin ? { gtin: variant.gtin } : {}),
  })
  const priced = product.variants.filter(variant => variant.price != null)

  if (priced.length > 1) {
    const axes = Array.from(new Set(priced.flatMap(v => v.options.map(o => VARIANT_AXES[o.name.toLowerCase()])).filter(Boolean)))
    return {
      "@type": "ProductGroup",
      "@id": `${product.url}#product`,
      ...shared,
      productGroupID: product.id,
      ...(axes.length ? { variesBy: axes.map(axis => `https://schema.org/${axis}`) } : {}),
      hasVariant: priced.map(variant => ({
        "@type": "Product",
        name: `${product.title} - ${variant.title}`,
        description: shared.description,
        ...identify(variant),
        ...(variant.image || product.images[0] ? { image: variant.image || product.images[0] } : {}),
        ...variantAttributes(variant),
        offers: offer(variant, variant.url, siteUrl, extras),
      })),
    }
  }
  const only = priced[0] ?? product.variants[0]
  return {
    "@type": "Product",
    "@id": `${product.url}#product`,
    ...shared,
    ...(only ? { ...identify(only), ...variantAttributes(only), offers: offer(only, product.url, siteUrl, extras) } : {}),
  }
}
