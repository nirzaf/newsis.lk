import Layout from "@/components/layout"
import { listRegions } from "@/lib/data/regions"
import { resolveFestive } from "@/lib/utils/festive"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router"
import { lazy } from "react"
import appCss from "@/styles/app.css?url"

const NotFound = lazy(() => import("@/components/not-found"))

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
  head: () => ({
    links: [
      { rel: "icon", href: "/images/newsis.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "ucp", href: "/.well-known/ucp" },
    ],
    meta: [
      { title: "Newsis" },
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
