import { listAllCategories, listAllCollections, listCatalogIndex } from "@/lib/data/catalog"
import { listRegions } from "@/lib/data/regions"
import { renderLlms } from "@/lib/seo/llms"
import { textFile } from "@/lib/seo/responses"
import { getDefaultCountryCode } from "@/lib/utils/region"
import { getRequestOrigin } from "@/lib/utils/site"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: ({ request }) => textFile("text/plain", async () => {
        const [regions, categories, collections] = await Promise.all([
          listRegions(), listAllCategories(), listAllCollections(),
        ])
        const countryCode = getDefaultCountryCode(regions)
        const region = regions.find(item => item.countries?.some(country => country.iso_2 === countryCode))
        if (!region || !countryCode) throw new Error("No region with a country")
        const products = await listCatalogIndex(region.id)
        return renderLlms({
          origin: getRequestOrigin(request), countryCode, currency: region.currency_code.toUpperCase(),
          products, categories,
          collections: collections.filter(collection => products.some(product => product.collection_id === collection.id)),
        })
      }),
    },
  },
})
