import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Privacy from "@/pages/privacy"

export const Route = createFileRoute("/$countryCode/privacy")({
  head: ({ params }) => pageHead("privacy", getSiteUrl(), params.countryCode),
  component: Privacy,
})
