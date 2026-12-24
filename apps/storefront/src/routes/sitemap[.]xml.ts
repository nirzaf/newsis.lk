import { listAllCategories, listAllCollections, listCatalogIndex } from "@/lib/data/catalog"
import { listRegions } from "@/lib/data/regions"
import { textFile } from "@/lib/seo/responses"
import { renderSitemap, sitemapEntries } from "@/lib/seo/sitemap"
import { getRequestOrigin, listCountryCodes } from "@/lib/utils/site"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: ({ request }) => textFile("application/xml", async () => {
        const origin = getRequestOrigin(request)
        const [regions, categories, collections] = await Promise.all([
          listRegions({ fields: "id,*countries" }), listAllCategories(), listAllCollections(),
        ])
        const entries = await Promise.all(regions.map(async region => {
          const products = await listCatalogIndex(region.id)
          return listCountryCodes([region]).flatMap(countryCode =>
            sitemapEntries({ origin, countryCode, products, categories, collections }))
        }))
        return renderSitemap(entries.flat())
      }),
    },
  },
})
