import { createFileRoute } from "@tanstack/react-router"
import { pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import OurStory from "@/pages/our-story"

export const Route = createFileRoute("/$countryCode/our-story")({
  // This address shows the About page, so it names that page as the canonical one.
  head: ({ params }) => pageHead("about", getSiteUrl(), params.countryCode),
  component: OurStory,
})
