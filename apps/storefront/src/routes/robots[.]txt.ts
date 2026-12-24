import { getRequestOrigin } from "@/lib/utils/site"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const origin = getRequestOrigin(request)
        // Cloudflare adds the crawler policy for AI training above these rules.
        const body = [
          "User-agent: *",
          "Allow: /",
          "# Cart, checkout, account, order and search pages answer with noindex.",
          "# They are not blocked here, because a blocked page cannot show that answer.",
          "# These addresses create or change a cart and have no page to read.",
          "Disallow: /buy/",
          "Disallow: /*/cart/add",
          "Disallow: /*/cart/resume/",
          "",
          `Sitemap: ${origin}/sitemap.xml`,
          "",
        ].join("\n")

        return new Response(body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        })
      },
    },
  },
})
