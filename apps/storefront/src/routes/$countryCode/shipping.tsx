import { createFileRoute } from "@tanstack/react-router"
import { getStorePolicies } from "@/lib/data/store-policies"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Shipping from "@/pages/shipping"

export const Route = createFileRoute("/$countryCode/shipping")({
  loader: ({ params }) => getStorePolicies(params.countryCode),
  head: ({ params }) => pageHead("shipping", getSiteUrl(), params.countryCode),
  component: Shipping,
})
