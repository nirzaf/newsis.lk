import { createFileRoute, notFound } from "@tanstack/react-router"
import { CatalogueError } from "@/components/search/product-search"
import { listingHead, listingQuery, readListing, type ListingSearch } from "@/lib/catalog/listing"
import { findCategory } from "@/lib/data/catalog"
import { loadListing } from "@/lib/data/listing"
import { getRegion, listRegions } from "@/lib/data/regions"
import { pageCache, unavailableHead } from "@/lib/seo/head"
import { sanitize } from "@/lib/utils/sanitize"
import { getSiteUrl, listCountryCodes } from "@/lib/utils/site"
import Category from "@/pages/category"

export const Route = createFileRoute("/$countryCode/categories/$handle")({
  validateSearch: (search: Record<string, unknown>): ListingSearch => search,
  loaderDeps: ({ search }) => {
    const { sort, page } = readListing(search)
    return { sort, page }
  },
  loader: async ({ params, context, deps }) => {
    const { countryCode, handle } = params
    const { queryClient } = context

    const [region, category, regions] = await Promise.all([
      queryClient.ensureQueryData({
        queryKey: ["region", countryCode],
        queryFn: () => getRegion({ country_code: countryCode }),
      }),
      queryClient.ensureQueryData({
        queryKey: ["category", handle],
        queryFn: () => findCategory(handle),
      }),
      listRegions({ fields: "id,*countries" }),
    ])

    if (!region || !category) {
      throw notFound()
    }

    const results = await loadListing(queryClient,
      listingQuery({ regionId: region.id, categoryId: category.id, search: deps }))
    return sanitize({ countryCode, region, category, results, countryCodes: listCountryCodes(regions) })
  },
  headers: pageCache,
  head: ({ loaderData, match }) => loaderData ? listingHead({
    listing: {
      kind: "category",
      name: loaderData.category.name,
      handle: loaderData.category.handle,
      description: loaderData.category.description,
    },
    siteUrl: getSiteUrl(),
    countryCode: loaderData.countryCode,
    countryCodes: loaderData.countryCodes,
    search: match.search,
    results: loaderData.results,
  }) : unavailableHead(),
  errorComponent: () => <CatalogueError heading="Products"/>,
  component: Category,
})
