import Home from "@/pages/home"
import { categoryOptions } from "@/lib/hooks/use-categories"
import { createFileRoute } from "@tanstack/react-router"
import { getRegion, storefrontRegions } from "@/lib/data/regions"
import { buildRegionsReturnPolicies } from "@/lib/utils/store-policies"
import { centreQuery } from "@/lib/centre/context"
import { prefetchHome } from "@/lib/centre/home"
import { HOME } from "@/lib/seo/config"
import { buildHead, pageCache } from "@/lib/seo/head"
import { onlineStore, webSite } from "@/lib/seo/structured-data"
import { getSiteUrl, listCountryCodes } from "@/lib/utils/site"

export const Route = createFileRoute("/$countryCode/")({
  loader: async ({ params, context }) => {
    const { countryCode } = params
    const { queryClient } = context

    const [region, regions, { snapshot }] = await Promise.all([
      queryClient.ensureQueryData({
        queryKey: ["region", countryCode],
        queryFn: () => getRegion({ country_code: countryCode }),
      }),
      queryClient.ensureQueryData(storefrontRegions),
      queryClient.ensureQueryData(centreQuery),
    ])
    const countryCodes = listCountryCodes(regions)
    const returnPolicies = buildRegionsReturnPolicies(regions)

    if (!region) {
      return { countryCode, region: null, countryCodes, returnPolicies }
    }

    // A missing shelf should not take down the campaign and navigation.
    await Promise.all([
      queryClient.prefetchQuery(categoryOptions()),
      prefetchHome(queryClient, snapshot.document, region.id),
    ])

    return {
      countryCode,
      region,
      countryCodes,
      returnPolicies,
    }
  },
  headers: pageCache,
  head: ({ loaderData, params, match }) => {
    const siteUrl = getSiteUrl()
    const countryCode = params.countryCode.toLowerCase()
    return buildHead({
      siteUrl,
      robots: String((match.search as Record<string, unknown>).storefrontPreview) === "1" ? "noindex, nofollow" : undefined,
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
