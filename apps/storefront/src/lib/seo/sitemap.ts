import { PAGES } from "@/lib/seo/config"

type Stamp = string | Date | null | undefined
export type SitemapEntry = { loc: string; lastmod?: string }

const latest = (stamps: Stamp[]) => {
  const times = stamps.filter(stamp => stamp != null).map(stamp => new Date(stamp).getTime()).filter(Number.isFinite)
  return times.length ? new Date(Math.max(...times)).toISOString() : undefined
}

/**
 * Lists canonical, indexable pages only. A list page changes when one of its products does.
 * Written pages have no recorded change date, so they carry no lastmod instead of a guess.
 */
export function sitemapEntries({ origin, countryCode, products, categories, collections }: {
  origin: string
  countryCode: string
  products: { handle?: string | null; updated_at?: Stamp; collection_id?: string | null; categories?: { id: string }[] | null }[]
  categories: { id: string; handle: string; updated_at?: Stamp }[]
  collections: { id: string; handle: string; updated_at?: Stamp }[]
}): SitemapEntry[] {
  const base = `${origin}/${countryCode}`
  const list = (path: string, item: { updated_at?: Stamp }, members: typeof products) => members.length
    ? [{ loc: `${base}/${path}`, lastmod: latest([item.updated_at, ...members.map(product => product.updated_at)]) }] : []
  return [
    { loc: base },
    ...list("store", {}, products),
    ...categories.flatMap(category => list(`categories/${category.handle}`, category,
      products.filter(product => product.categories?.some(({ id }) => id === category.id)))),
    ...collections.flatMap(collection => list(`collections/${collection.handle}`, collection,
      products.filter(product => product.collection_id === collection.id))),
    ...products.flatMap(product => product.handle
      ? [{ loc: `${base}/products/${product.handle}`, lastmod: latest([product.updated_at]) }] : []),
    ...Object.keys(PAGES).map(path => ({ loc: `${base}/${path}` })),
  ]
}

const escapeXml = (value: string) => value.replace(/[<>&'"]/g, character => `&#${character.charCodeAt(0)};`)

export const renderSitemap = (entries: SitemapEntry[]) => [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
  ...entries.map(({ loc, lastmod }) =>
    `<url><loc>${escapeXml(encodeURI(loc))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`),
  `</urlset>`,
].join("\n")
