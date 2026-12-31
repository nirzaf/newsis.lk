import Layout from "@/components/layout"
import PromotionPopup from "@/components/centre-popup"
import { storefrontRegions } from "@/lib/data/regions"
import { adminOrigin, CentreContext, centreQuery, useCentreReading } from "@/lib/centre/context"
import { mediaLink, nextBoundary, themeStyle } from "@/lib/centre/snapshot"
import { CACHE, HOME } from "@/lib/seo/config"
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

    const [regions, { snapshot }] = await Promise.all([
      queryClient.ensureQueryData(storefrontRegions),
      queryClient.ensureQueryData(centreQuery),
    ])
    const search = location.search as Record<string, unknown>
    const festive = resolveFestive(regions, search.festive)
    const preview = String(search.storefrontPreview) === "1"
    const timed = Number.isFinite(nextBoundary(snapshot)) || snapshot.document.offers.length > 0
    return {
      festive,
      festiveDisabled: regions.some(region => region.metadata?.festive_theme === "off"),
      festivePreview: import.meta.env.DEV && typeof search.festive === "string" ? festive : undefined,
      preview,
      centreCache: preview || timed ? CACHE.none : snapshot.revision >= 0
        ? "public, max-age=0, s-maxage=15, must-revalidate" : undefined,
    }
  },
  headers: ({ loaderData }): Record<string, string> | undefined => {
    if (!loaderData?.preview) return loaderData?.centreCache === CACHE.none ? { "Cache-Control": CACHE.none } : undefined
    return {
      "Cache-Control": CACHE.none,
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "frame-ancestors " + adminOrigin,
    }
  },
  head: ({ matches }) => ({
    links: [
      // Linked here, not imported by the stylesheet, so the browser asks for both at the same time.
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Inter:wght@400;500;600&display=swap" },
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
  const { queryClient } = Route.useRouteContext()
  const preview = !!Route.useLoaderData()?.preview
  const reading = useCentreReading(queryClient, preview)
  const { themes, seasonals } = reading.snapshot.document
  const theme = themes[0]
  const icon = mediaLink(theme?.favicon)
  const variables = themeStyle(theme)
  const activeTokens = variables && Object.keys(variables).filter(name => name.startsWith("--centre-"))
    .map(name => name.slice("--centre-".length)).join(" ")
  useEffect(() => { if (!preview) observe() }, [preview])

  return (
    <html lang="en" style={variables} data-centre-theme={activeTokens}
      data-motion={theme?.motion === false ? "off" : undefined}
      data-seasonal-motion={seasonals[0]?.animation === false ? "off" : undefined}>
      <head>
        <HeadContent />
        {icon ? <link rel="icon" href={icon} /> : <link rel="icon" type="image/png" sizes="96x96" href="/images/icon-96.png" />}
        {!preview && <script>{`
          window.dataLayer = window.dataLayer || [];
          function gtag(){window.dataLayer.push(arguments);}
          gtag('js', new Date());
          (function () {
            var tag = document.createElement('script');
            tag.async = true;
            tag.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-NJ6BMJFB';
            document.head.appendChild(tag);
          })();
        `}</script>}
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <CentreContext.Provider value={reading}>
            <Layout />
            <PromotionPopup preview={preview} />
          </CentreContext.Provider>
        </QueryClientProvider>

        <Scripts />
      </body>
    </html>
  )
}
