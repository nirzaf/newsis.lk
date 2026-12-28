import { listings, listingTitle, listingVariant } from "@/lib/utils/catalog"
import type { QueryClient } from "@tanstack/react-query"
import { notFound } from "@tanstack/react-router"
import type { ListingPage, listingQuery } from "@/lib/catalog/listing"
import { categoryOptions } from "@/lib/hooks/use-categories"
import { productsInfiniteQueryOptions } from "@/lib/hooks/use-products"

/**
 * Puts the first products of a listing into the server response. The browser reuses that result.
 * Later navigation starts the same query without waiting, so the loading message still appears.
 */
export async function loadListing(
  queryClient: QueryClient, query: ReturnType<typeof listingQuery>
): Promise<ListingPage | null> {
  const options = productsInfiniteQueryOptions(query)
  if (typeof window !== "undefined") {
    void queryClient.prefetchInfiniteQuery(options)
    return null
  }
  // A failed product request must reach the visitor as an error status, never as an empty shop.
  const [{ pages: [first] }] = await Promise.all([
    queryClient.fetchInfiniteQuery(options),
    queryClient.prefetchQuery(categoryOptions()),
  ])
  if (query.startPage > 1 && !first.products.length) throw notFound()
  const rows = listings(first.products)
  return {
    count: first.count + rows.length - first.products.length,
    products: rows.map(({ product, variant }) => ({
      title: listingTitle(product, variant), handle: product.handle ?? "",
      variantId: listingVariant(product, variant),
    })),
  }
}
