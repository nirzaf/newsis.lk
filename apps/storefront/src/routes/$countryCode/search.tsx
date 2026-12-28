import { listCatalogIndex } from "@/lib/data/catalog"
import { listings, listingTitle } from "@/lib/utils/catalog"
import { getRegion } from "@/lib/data/regions"
import { buildHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import { sanitize } from "@/lib/utils/sanitize"
import Search from "@/pages/search"
import { createFileRoute, notFound } from "@tanstack/react-router"

const SEARCH_PAGE_SIZE = 24

export const Route = createFileRoute("/$countryCode/search")({
  validateSearch: (search: Record<string, unknown>): { q?: string; page?: number } => ({
    q: typeof search.q === "string" ? search.q.slice(0, 200) : undefined,
    page: Number(search.page) > 1 ? Math.floor(Number(search.page)) : undefined,
  }),
  loaderDeps: ({ search }) => ({ q: search.q?.trim() ?? "", page: search.page ?? 1 }),
  loader: async ({ params, context, deps }) => {
    const { countryCode } = params
    const { queryClient } = context

    const region = await queryClient.ensureQueryData({
      queryKey: ["region", countryCode],
      queryFn: () => getRegion({ country_code: countryCode }),
    })

    if (!region) {
      throw notFound()
    }

    const words = deps.q.toLowerCase().split(/\s+/)
    const matches = deps.q ? listings(await listCatalogIndex(region.id)).filter(({product, variant}) => {
      const text = [listingTitle(product, variant), product.handle, product.description,
        ...product.categories?.map(c => c.name) ?? []].join(" ").toLowerCase()
      return words.every(word => text.includes(word))
    }) : []
    const start = (deps.page - 1) * SEARCH_PAGE_SIZE
    const results = {
      products: matches.slice(start, start + SEARCH_PAGE_SIZE),
      count: matches.length,
      next_page: start + SEARCH_PAGE_SIZE < matches.length ? deps.page + 1 : null,
    }

    return sanitize({
      countryCode,
      region,
      query: deps.q,
      page: deps.page,
      ...results,
    })
  },
  head: ({ loaderData }) => {
    const query = loaderData?.query
    return buildHead({
      siteUrl: getSiteUrl(),
      title: query ? `Search results for "${query}" | NEWSIS Sri Lanka` : "Search | NEWSIS Sri Lanka",
      description: "Search NEWSIS personal care and grooming products.",
      robots: "noindex, follow",
    })
  },
  component: Search,
})
