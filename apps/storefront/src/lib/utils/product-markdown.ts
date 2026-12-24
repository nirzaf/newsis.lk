import { renderProduct } from "@/lib/catalog/markdown"
import { toCatalogProduct } from "@/lib/catalog/product"
import { findProduct, listRelated } from "@/lib/data/catalog"
import { getRegion } from "@/lib/data/regions"
import { CACHE } from "@/lib/seo/config"
import { formatPrice } from "@/lib/utils/price"
import { getRequestOrigin } from "@/lib/utils/site"
import { getRegionPolicies } from "@/lib/utils/store-policies"

export const renderProductMarkdown = async (
  request: Request,
  countryCode: string,
  handle: string
): Promise<Response> => {
  const reply = (body: string, status: number, headers: Record<string, string> = {}) => new Response(body, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": status === 200 ? CACHE.page : CACHE.none,
      Vary: "Accept",
      // The .md address must not compete with the page it copies. The page address itself stays indexable,
      // because it can also answer in Markdown when a client asks for that format.
      ...(new URL(request.url).pathname.endsWith(".md") ? { "X-Robots-Tag": "noindex" } : {}),
      ...headers,
    },
  })

  try {
    const region = await getRegion({ country_code: countryCode })
    const source = region ? await findProduct({ handle, region_id: region.id }) : null
    if (!region || !source) return reply("# Product not found\n", 404)

    const origin = getRequestOrigin(request)
    const base = `${origin}/${countryCode.toLowerCase()}`
    const related = await listRelated({ product: source, region_id: region.id }).catch(() => [])
    return reply(renderProduct({
      product: toCatalogProduct(source, `${base}/products/${source.handle}`),
      origin, base, countryCode,
      currency: region.currency_code.toUpperCase(),
      policies: getRegionPolicies(region),
      related: related.map(item => ({ title: item.title, handle: item.handle ?? "" })),
      formatPrice: amount => formatPrice({ amount, currency_code: region.currency_code }).replace(/\u00a0/g, " "),
    }), 200)
  } catch (error) {
    console.error("Product Markdown failed:", error instanceof Error ? error.message : error)
    return reply("# Temporarily unavailable\n", 503, { "Retry-After": "120" })
  }
}
