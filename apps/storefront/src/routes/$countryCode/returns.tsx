import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Returns from "@/pages/returns"

export const Route = createFileRoute("/$countryCode/returns")({
  head: ({ params }) => pageHead("returns", getSiteUrl(), params.countryCode),
  component: Returns,
})
