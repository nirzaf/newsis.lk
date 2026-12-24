import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import About from "@/pages/about"

export const Route = createFileRoute("/$countryCode/about")({
  head: ({ params }) => pageHead("about", getSiteUrl(), params.countryCode),
  component: About,
})
