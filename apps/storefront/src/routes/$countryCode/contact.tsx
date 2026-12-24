import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Contact from "@/pages/contact"

export const Route = createFileRoute("/$countryCode/contact")({
  head: ({ params }) => pageHead("contact", getSiteUrl(), params.countryCode),
  component: Contact,
})
