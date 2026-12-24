import { createFileRoute } from "@tanstack/react-router"
import { tips } from "@/lib/content/tips"
import { findProductLinks } from "@/lib/data/product-links"
import { pageCache, pageHead } from "@/lib/seo/head"
import { getSiteUrl } from "@/lib/utils/site"
import Blog from "@/pages/blog"

export const Route = createFileRoute("/$countryCode/blog")({
  loader: async ({ params }) => ({
    products: await findProductLinks(params.countryCode, tips.flatMap(tip => tip.products)),
  }),
  headers: pageCache,
  head: ({ params }) => pageHead("blog", getSiteUrl(), params.countryCode),
  component: Blog,
})
