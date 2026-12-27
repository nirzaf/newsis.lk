import { CACHE, PAGES, SEO, type PageKey, type SocialImage } from "@/lib/seo/config"
import { breadcrumbs, serializeJsonLd, webPage, type Crumb, type JsonLd } from "@/lib/seo/structured-data"

const MAX_DESCRIPTION = 160

/** Search results cut long descriptions, so stop at a word and never mid-sentence without a marker. */
export function describe(text: string | null | undefined, fallback: string) {
  const clean = (text || fallback).replace(/\s+/g, " ").trim()
  if (clean.length <= MAX_DESCRIPTION) return clean
  return clean.slice(0, MAX_DESCRIPTION - 1).replace(/\s+\S*$/, "").replace(/[\s,;:.–-]+$/, "") + "…"
}

export const absolute = (siteUrl: string, path: string) =>
  /^https?:\/\//.test(path) ? path : siteUrl + encodeURI(path)

export type HeadOptions = {
  siteUrl: string
  title: string
  description: string
  /** Absolute canonical URL. Leave it out only for pages that are not indexable. */
  canonical?: string
  /** Defaults to an indexable page. */
  robots?: "noindex, follow" | "noindex, nofollow"
  type?: "website" | "product" | "article"
  image?: SocialImage
  structuredData?: JsonLd[]
  /** Country codes that serve this page. Alternates are published only when there is a real choice. */
  countryCodes?: string[]
  /** Path after the country code, for alternates. */
  path?: string
  meta?: { property?: string; name?: string; content?: string }[]
  links?: Record<string, string>[]
}

export function buildHead(options: HeadOptions) {
  const { siteUrl, title, description, canonical, robots, structuredData, countryCodes = [], path = "" } = options
  const image = options.image ?? SEO.socialImage
  const imageUrl = absolute(siteUrl, image.path)
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: robots ?? "index, follow, max-image-preview:large" },
      { property: "og:site_name", content: SEO.brand },
      { property: "og:locale", content: SEO.locale },
      { property: "og:type", content: options.type ?? "website" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      ...(canonical ? [{ property: "og:url", content: canonical }] : []),
      { property: "og:image", content: imageUrl },
      ...(image.width ? [{ property: "og:image:width", content: String(image.width) }] : []),
      ...(image.height ? [{ property: "og:image:height", content: String(image.height) }] : []),
      { property: "og:image:alt", content: image.alt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: imageUrl },
      { name: "twitter:image:alt", content: image.alt },
      ...(options.meta ?? []),
    ],
    links: [
      ...(canonical ? [{ rel: "canonical", href: canonical }] : []),
      ...(canonical && countryCodes.length > 1 ? countryCodes.map(code => ({
        rel: "alternate", hrefLang: `en-${code.toUpperCase()}`, href: `${siteUrl}/${code}${path}`,
      })) : []),
      ...(options.links ?? []),
    ],
    scripts: structuredData?.length ? [{
      type: "application/ld+json",
      children: serializeJsonLd(structuredData),
    }] : [],
  }
}

/** For URLs that return 404 or 500. The status is the signal. The tag protects against a cached copy. */
export const unavailableHead = () => ({
  meta: [{ title: `Page not found | ${SEO.titleSuffix}` }, { name: "robots", content: "noindex, follow" }],
})

export const privateHead = (name: string) => ({
  meta: [{ title: `${name} | ${SEO.titleSuffix}` }, { name: "robots", content: "noindex, nofollow" }],
})

export const homeCrumb = (siteUrl: string, countryCode: string): Crumb =>
  ({ name: "Home", url: `${siteUrl}/${countryCode}` })

type PageDetails = { name: string; description: string; url: string; siteUrl: string }

export function pageHead(
  key: PageKey, siteUrl: string, countryCode: string, describePage?: (page: PageDetails) => JsonLd
) {
  const page = PAGES[key]
  const canonical = `${siteUrl}/${countryCode.toLowerCase()}/${key}`
  const type = key === "about" ? "AboutPage" : key === "contact" ? "ContactPage" : "WebPage"
  const details = { name: page.title, description: page.description, url: canonical, siteUrl }
  return buildHead({
    siteUrl, canonical,
    title: page.title,
    description: page.description,
    image: "image" in page ? page.image : undefined,
    structuredData: [
      describePage?.(details) ?? webPage({ type, ...details }),
      breadcrumbs([homeCrumb(siteUrl, countryCode.toLowerCase()), { name: page.name, url: canonical }]),
    ],
  })
}

/** Response headers for anonymous pages. Missing loader data means a 404 or an error, which must not be stored. */
export function pageCache({ loaderData, matches }: {
  loaderData?: unknown
  matches?: { loaderData?: unknown }[]
}): Record<string, string> {
  const root = matches?.[0]?.loaderData as { centreCache?: string } | undefined
  return { "Cache-Control": loaderData ? root?.centreCache ?? CACHE.page : CACHE.none }
}
