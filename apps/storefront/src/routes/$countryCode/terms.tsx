import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Terms from "@/pages/terms"

export const Route = createFileRoute("/$countryCode/terms")({
  head: ({ params }) => pageHead("terms", getSiteUrl(), params.countryCode),
  component: Terms,
})
