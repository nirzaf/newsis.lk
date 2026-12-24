import { createFileRoute, notFound } from "@tanstack/react-router"
import { CatalogueError } from "@/components/search/product-search"
import { listingHead, listingQuery, readListing, type ListingSearch } from "@/lib/catalog/listing"
import { findCollection } from "@/lib/data/catalog"
import { loadListing } from "@/lib/data/listing"
import { getRegion, listRegions } from "@/lib/data/regions"
import { pageCache, unavailableHead } from "@/lib/seo/head"
import { sanitize } from "@/lib/utils/sanitize"
import { getSiteUrl, listCountryCodes } from "@/lib/utils/site"
import Collection from "@/pages/collection"

export const Route = createFileRoute("/$countryCode/collections/$handle")({
  validateSearch: (search: Record<string, unknown>): ListingSearch => search,
  loaderDeps: ({ search }) => {
    const { sort, page } = readListing(search)
    return { sort, page }
  },
  loader: async ({ params, context, deps }) => {
    const { countryCode, handle } = params
    const { queryClient } = context

    const [region, collection, regions] = await Promise.all([
      queryClient.ensureQueryData({
        queryKey: ["region", countryCode],
        queryFn: () => getRegion({ country_code: countryCode }),
      }),
      queryClient.ensureQueryData({
        queryKey: ["collection", handle],
        queryFn: () => findCollection(handle),
      }),
      listRegions({ fields: "id,*countries" }),
    ])

    if (!region || !collection) {
      throw notFound()
    }

    const results = await loadListing(queryClient,
      listingQuery({ regionId: region.id, collectionId: collection.id, search: deps }))
    return sanitize({ countryCode, region, collection, results, countryCodes: listCountryCodes(regions) })
  },
  headers: pageCache,
  head: ({ loaderData, match }) => loaderData ? listingHead({
    listing: { kind: "collection", name: loaderData.collection.title, handle: loaderData.collection.handle },
    siteUrl: getSiteUrl(),
    countryCode: loaderData.countryCode,
    countryCodes: loaderData.countryCodes,
    search: match.search,
    results: loaderData.results,
  }) : unavailableHead(),
  errorComponent: () => <CatalogueError heading="Products"/>,
  component: Collection,
})
