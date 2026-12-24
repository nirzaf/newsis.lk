import Home from "@/pages/home"
import { categoryOptions } from "@/lib/hooks/use-categories"
import { createFileRoute } from "@tanstack/react-router"
import { getRegion, listRegions } from "@/lib/data/regions"
import { buildRegionsReturnPolicies } from "@/lib/utils/store-policies"
import { homeProductsQuery, productsInfiniteQueryOptions } from "@/lib/hooks/use-products"
import { HOME } from "@/lib/seo/config"
import { buildHead, pageCache } from "@/lib/seo/head"
import { onlineStore, webSite } from "@/lib/seo/structured-data"
import { getSiteUrl, listCountryCodes } from "@/lib/utils/site"

export const Route = createFileRoute("/$countryCode/")({
  loader: async ({ params, context }) => {
    const { countryCode } = params
    const { queryClient } = context

    // Fetch region for the country code
    const region = await queryClient.ensureQueryData({
      queryKey: ["region", countryCode],
      queryFn: () => getRegion({ country_code: countryCode }),
    })

    const regions = await listRegions({ fields: "id,metadata,*countries" })
    const countryCodes = listCountryCodes(regions)
    const returnPolicies = buildRegionsReturnPolicies(regions)

    if (!region) {
      return { countryCode, region: null, countryCodes, returnPolicies }
    }

    // A missing shelf should not take down the campaign and navigation.
    await Promise.all([
      queryClient.prefetchQuery(categoryOptions()),
      queryClient.prefetchInfiniteQuery(productsInfiniteQueryOptions(homeProductsQuery(region.id))),
    ])

    return {
      countryCode,
      region,
      countryCodes,
      returnPolicies,
    }
  },
  headers: pageCache,
  head: ({ loaderData, params }) => {
    const siteUrl = getSiteUrl()
    const countryCode = params.countryCode.toLowerCase()
    return buildHead({
      siteUrl,
      title: HOME.title,
      description: HOME.description,
      canonical: `${siteUrl}/${countryCode}`,
      countryCodes: loaderData?.countryCodes,
      structuredData: [
        onlineStore({ siteUrl, countryCode, returnPolicies: loaderData?.returnPolicies }),
        webSite({ siteUrl, countryCode }),
      ],
    })
  },
  component: Home,
})
