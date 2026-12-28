import type { HttpTypes } from "@medusajs/types"
import { CATEGORY_COPY, SEO, SHOP } from "@/lib/seo/config"
import { buildHead, homeCrumb } from "@/lib/seo/head"
import { breadcrumbs, collectionPage, type Crumb } from "@/lib/seo/structured-data"
import { department } from "@/lib/utils/catalog"

export const PAGE_SIZE = 24
export const DEFAULT_SORT = "title"
export const sorts = [
  ["title", "Name A–Z"], ["-title", "Name Z–A"], ["-created_at", "Newest"],
  ["low", "Price low to high"], ["high", "Price high to low"],
]

// Named fields keep ERP metadata out of the page and the response smaller. A card needs nothing else.
export const LISTING_FIELDS =
  "id,title,handle,thumbnail,images.id,images.url,variants.id,variants.title,variants.thumbnail,*variants.images,*variants.calculated_price,variants.inventory_quantity,variants.manage_inventory,variants.allow_backorder"

export type ListingSearch = Record<string, unknown>

/** What a listing URL asks for. Anything unknown falls back to the clean page. */
export function readListing(search: ListingSearch) {
  const value = (key: string) => search[key] == null ? "" : String(search[key])
  const sort = sorts.some(([key]) => key === value("sort")) ? value("sort") : DEFAULT_SORT
  const filtered = ["type", "size", "max"].some(key => value(key) !== "")
  const priceSort = sort === "low" || sort === "high"
  const requested = Number(value("page"))
  return {
    sort,
    filtered,
    priceSort,
    // Filters and price order work on the whole list, so they always start from its first page.
    page: Number.isInteger(requested) && requested > 1 && !filtered && !priceSort ? requested : 1,
    /** Only the default order of an unfiltered list is a page of its own. */
    clean: !filtered && sort === DEFAULT_SORT,
  }
}

/** The loader and the component must build the same query, or the browser would fetch the list again. */
export const listingQuery = ({ regionId, categoryId, collectionId, search }: {
  regionId?: string; categoryId?: string; collectionId?: string; search: ListingSearch
}) => {
  const { sort, priceSort, page } = readListing(search)
  return {
    region_id: regionId,
    startPage: page,
    query_params: {
      limit: PAGE_SIZE,
      order: priceSort ? DEFAULT_SORT : sort,
      ...(categoryId ? { category_id: [categoryId] } : {}),
      ...(collectionId ? { collection_id: [collectionId] } : {}),
      fields: LISTING_FIELDS,
    } as HttpTypes.StoreProductListParams,
  }
}

export const pageUrl = (path: string, page: number) => page > 1 ? `${path}?page=${page}` : path

export type ListingPage = { products: { title: string; handle: string; variantId?: string }[]; count: number }

type ListingKind =
  | { kind: "shop" }
  | { kind: "category"; name: string; handle: string; description?: string | null }
  | { kind: "collection"; name: string; handle: string }

function listingCopy(listing: ListingKind) {
  if (listing.kind === "shop") return { ...SHOP, path: "/store", image: undefined }
  if (listing.kind === "collection") return {
    name: listing.name,
    path: `/collections/${listing.handle}`,
    title: `${listing.name} Collection | ${SEO.titleSuffix}`,
    description: `Shop the ${listing.name} collection from NEWSIS, with sizes, prices and availability in Sri Lanka.`,
    image: undefined,
  }
  const name = department(listing.name)
  const copy = CATEGORY_COPY[listing.handle]
  return {
    name,
    path: `/categories/${listing.handle}`,
    title: copy?.title ?? `${name} Products | ${SEO.titleSuffix}`,
    description: listing.description?.trim() || copy?.description ||
      `Shop ${name} products from NEWSIS in Sri Lanka, with sizes, prices and availability.`,
    image: copy?.image,
  }
}

export function listingHead({ listing, siteUrl, countryCode, countryCodes, search, results }: {
  listing: ListingKind
  siteUrl: string
  countryCode: string
  countryCodes?: string[]
  search: ListingSearch
  results?: ListingPage | null
}) {
  const copy = listingCopy(listing)
  const { page, clean } = readListing(search)
  const country = countryCode.toLowerCase()
  const base = `${siteUrl}/${country}`
  const canonical = pageUrl(base + copy.path, page)
  // An empty list has nothing to offer a searcher. Its links can still be followed.
  const indexable = clean && results?.count !== 0
  const pageLabel = page > 1 ? ` – Page ${page}` : ""
  const title = copy.title.replace(" | ", `${pageLabel} | `)
  const description = page > 1 ? `Page ${page}. ${copy.description}` : copy.description
  const crumbs: Crumb[] = [homeCrumb(siteUrl, country)]
  if (listing.kind !== "shop") crumbs.push({ name: SHOP.name, url: `${base}/store` })
  crumbs.push({ name: copy.name, url: base + copy.path })
  return buildHead({
    siteUrl, title, description, countryCodes,
    path: pageUrl(copy.path, page),
    canonical: indexable ? canonical : undefined,
    robots: indexable ? undefined : "noindex, follow",
    image: copy.image,
    structuredData: indexable ? [
      ...(results ? [collectionPage({
        siteUrl, name: title, description, url: canonical,
        offset: (page - 1) * PAGE_SIZE,
        total: results.count,
        products: results.products.map(p => ({ name: p.title, url: `${base}/products/${p.handle}` + (p.variantId ? "?variant=" + encodeURIComponent(p.variantId) : "") })),
      })] : []),
      breadcrumbs(crumbs),
    ] : undefined,
  })
}
