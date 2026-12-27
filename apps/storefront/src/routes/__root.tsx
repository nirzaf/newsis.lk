import Layout from "@/components/layout"
import { listRegions } from "@/lib/data/regions"
import { HOME } from "@/lib/seo/config"
import { unavailableHead } from "@/lib/seo/head"
import { resolveFestive } from "@/lib/utils/festive"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router"
import { lazy, useEffect } from "react"
import { observe } from "@/lib/observe"
import appCss from "@/styles/app.css?url"

const NotFound = lazy(() => import("@/components/not-found"))

/** The router marks either the page itself or the layout that shows the 404 message. */
const isMissing = (matches: { status: string }[]) =>
  matches.some(match => match.status === "notFound" || (match as { _notFound?: boolean })._notFound)

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  loader: async ({ context, location }) => {
    const { queryClient } = context

    // Pre-populate regions cache
    const regions = await queryClient.ensureQueryData({
      queryKey: ["regions"],
      queryFn: () => listRegions({ fields: "id, name, currency_code, metadata, *countries" }),
    })

    return { festive: resolveFestive(regions, (location.search as Record<string, unknown>).festive) }
  },
  head: ({ matches }) => ({
    links: [
      // Linked here, not imported by the stylesheet, so the browser asks for both at the same time.
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Inter:wght@400;500;600&display=swap" },
      { rel: "icon", type: "image/png", sizes: "96x96", href: "/images/icon-96.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/images/icon-180.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "ucp", href: "/.well-known/ucp" },
    ],
    meta: [
      ...(isMissing(matches) ? unavailableHead().meta : [{ title: HOME.title }]),
      { charSet: "UTF-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1.0",
      },
    ],
    scripts: [],
  }),
  notFoundComponent: NotFound,
  component: RootComponent,
})

function RootComponent() {
  useEffect(observe, [])
  const { queryClient } = Route.useRouteContext()

  return (
    <html lang="en">
      <head>
        <HeadContent />
        <script>{`
          window.dataLayer = window.dataLayer || [];
          function gtag(){window.dataLayer.push(arguments);}
          gtag('js', new Date());
          (function () {
            var tag = document.createElement('script');
            tag.async = true;
            tag.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-NJ6BMJFB';
            document.head.appendChild(tag);
          })();
        `}</script>
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <Layout />
        </QueryClientProvider>

        <Scripts />
      </body>
    </html>
  )
}
