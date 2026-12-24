import { createFileRoute, notFound } from "@tanstack/react-router"
import Cart from "@/pages/cart"
import { privateHead } from "@/lib/seo/head"
import { getRegion } from "@/lib/data/regions"

export const Route = createFileRoute("/$countryCode/cart")({
  loader: async ({ params, context }) => {
    const { countryCode } = params
    const { queryClient } = context

    const region = await queryClient.ensureQueryData({
      queryKey: ["region", countryCode],
      queryFn: () => getRegion({ country_code: countryCode }),
    })

    if (!region) {
      throw notFound()
    }

    return {
      region,
      countryCode,
    }
  },
  head: () => privateHead("Shopping cart"),
  component: Cart,
})
