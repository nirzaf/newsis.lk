import { sdk } from "@/lib/utils/sdk"
import { HttpTypes } from "@medusajs/types"

export const listCategories = async (options?: {
  fields?: string;
  queryParams?: HttpTypes.StoreProductCategoryListParams;
}): Promise<HttpTypes.StoreProductCategory[]> => {
  const { product_categories } = await sdk.store.category.list({
    fields: options?.fields,
    ...options?.queryParams,
  })

  return product_categories
}
