import { createFileRoute, notFound } from "@tanstack/react-router"
import { CatalogueError } from "@/components/search/product-search"
import { listingHead, listingQuery, readListing, type ListingSearch } from "@/lib/catalog/listing"
import { loadListing } from "@/lib/data/listing"
import { getRegion, listRegions } from "@/lib/data/regions"
import { pageCache, unavailableHead } from "@/lib/seo/head"
import { sanitize } from "@/lib/utils/sanitize"
import { getSiteUrl, listCountryCodes } from "@/lib/utils/site"
import Store from "@/pages/store"

export const Route = createFileRoute("/$countryCode/store")({
  validateSearch: (search: Record<string, unknown>): ListingSearch => search,
  loaderDeps: ({ search }) => {
    const { sort, page } = readListing(search)
    return { sort, page }
  },
  loader: async ({ params, context, deps }) => {
    const { countryCode } = params
    const { queryClient } = context

    const [region, regions] = await Promise.all([
      queryClient.ensureQueryData({
        queryKey: ["region", countryCode],
        queryFn: () => getRegion({ country_code: countryCode }),
      }),
      listRegions({ fields: "id,*countries" }),
    ])

    if (!region) {
      throw notFound()
    }

    const results = await loadListing(queryClient, listingQuery({ regionId: region.id, search: deps }))
    return sanitize({ countryCode, region, results, countryCodes: listCountryCodes(regions) })
  },
  headers: pageCache,
  head: ({ loaderData, match }) => loaderData ? listingHead({
    listing: { kind: "shop" },
    siteUrl: getSiteUrl(),
    countryCode: loaderData.countryCode,
    countryCodes: loaderData.countryCodes,
    search: match.search,
    results: loaderData.results,
  }) : unavailableHead(),
  errorComponent: () => <CatalogueError heading="All products"/>,
  component: Store,
})
