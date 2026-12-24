import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Payments from "@/pages/payments"

export const Route = createFileRoute("/$countryCode/payments")({
  head: ({ params }) => pageHead("payments", getSiteUrl(), params.countryCode),
  component: Payments,
})
