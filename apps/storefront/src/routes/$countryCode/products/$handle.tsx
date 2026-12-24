import { toCatalogProduct } from "@/lib/catalog/product"
import { SEO, SHOP } from "@/lib/seo/config"
import { buildHead, describe, homeCrumb, pageCache, unavailableHead } from "@/lib/seo/head"
import { breadcrumbs, productData } from "@/lib/seo/structured-data"
import { findProduct } from "@/lib/data/catalog"
import { getRegion, listRegions } from "@/lib/data/regions"
import { relatedProductsOptions } from "@/lib/hooks/use-products"
import {
  buildReturnPolicy,
  buildShippingDetails,
  getRegionPolicies,
} from "@/lib/utils/store-policies"
import ProductDetails from "@/pages/product"
import { HttpTypes } from "@medusajs/types"
import { createFileRoute, notFound } from "@tanstack/react-router"
import { sanitize } from "@/lib/utils/sanitize"
import { getSiteUrl, listCountryCodes } from "@/lib/utils/site"

export const Route = createFileRoute("/$countryCode/products/$handle")({
  validateSearch: (search: Record<string, unknown>): { variant?: string } => ({
    variant: typeof search.variant === "string" ? search.variant : undefined,
  }),
  loader: async ({ params, context }) => {
    const { countryCode, handle } = params
    const { queryClient } = context

    const region = await queryClient.ensureQueryData({
      queryKey: ["region", countryCode],
      queryFn: () => getRegion({ country_code: countryCode }),
    })

    if (!region || !handle) {
      throw notFound()
    }

    const [product, regions] = await Promise.all([
      queryClient.ensureQueryData({
        queryKey: ["product", handle, region.id],
        queryFn: () => findProduct({ handle, region_id: region.id }),
      }),
      listRegions({ fields: "id,*countries" }),
    ])

    if (!product) {
      throw notFound()
    }

    // The links belong in the first response. The page still works when they cannot be loaded.
    const related = queryClient.prefetchQuery(relatedProductsOptions({ product, region_id: region.id }))
    if (typeof window === "undefined") await related

    return sanitize({
      countryCode,
      region,
      product,
      countryCodes: listCountryCodes(regions),
    })
  },
  headers: context => ({ ...pageCache(context), Vary: "Accept" }),
  head: ({ loaderData }) => {
    if (!loaderData) return unavailableHead()

    const siteUrl = getSiteUrl()
    const countryCode: string = loaderData.countryCode.toLowerCase()
    const base = `${siteUrl}/${countryCode}`
    const source: HttpTypes.StoreProduct = loaderData.product
    const product = toCatalogProduct(source, `${base}/products/${source.handle}`)
    const policies = getRegionPolicies(loaderData.region)
    const currency: string = loaderData.region.currency_code.toUpperCase()
    const cheapest = product.variants.filter(v => v.price != null).sort((a, b) => a.price! - b.price!)[0]
    // The first gallery image is the largest element of the page, so fetch it early.
    const firstImage = source.images?.[0]?.url || source.thumbnail

    return buildHead({
      siteUrl,
      title: `${product.title} | ${SEO.titleSuffix}`,
      description: describe(product.description, `${product.title} from NEWSIS, with sizes, price and availability in Sri Lanka.`),
      canonical: product.url,
      countryCodes: loaderData.countryCodes,
      path: `/products/${product.handle}`,
      type: "product",
      image: product.images[0] ? { path: source.thumbnail || product.images[0], alt: product.title } : undefined,
      meta: [
        ...(cheapest ? [
          { property: "product:price:amount", content: cheapest.price!.toFixed(2) },
          { property: "product:price:currency", content: cheapest.currency ?? currency },
        ] : []),
        { property: "product:availability", content: product.inStock ? "in stock" : "out of stock" },
      ],
      links: [
        { rel: "alternate", type: "text/markdown", href: `${product.url}.md` },
        ...(firstImage ? [{ rel: "preload", href: firstImage, as: "image", fetchPriority: "high" }] : []),
      ],
      structuredData: [
        productData(product, siteUrl, policies ? {
          shippingDetails: buildShippingDetails(policies, countryCode, currency),
          hasMerchantReturnPolicy: buildReturnPolicy(policies, countryCode),
        } : {}),
        breadcrumbs([
          homeCrumb(siteUrl, countryCode),
          { name: SHOP.name, url: `${base}/store` },
          ...(product.category ? [{ name: product.category.name, url: `${base}/categories/${product.category.handle}` }] : []),
          { name: product.title, url: product.url },
        ]),
      ],
    })
  },
  component: ProductDetails,
})
