import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import FAQ from "@/pages/faq"

export const Route = createFileRoute("/$countryCode/faq")({
  head: ({ params }) => pageHead("faq", getSiteUrl(), params.countryCode),
  component: FAQ,
})
