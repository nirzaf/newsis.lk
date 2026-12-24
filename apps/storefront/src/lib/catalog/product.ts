import type { HttpTypes } from "@medusajs/types"
import { department, pack } from "@/lib/utils/catalog"
import { isVariantInStock } from "@/lib/utils/product"

export type CatalogVariant = {
  id: string
  title: string
  size?: string
  sku?: string
  gtin?: string
  url: string
  image?: string
  options: { name: string; value: string }[]
  price?: number
  /** Set only while a sale price list makes the current price lower. */
  originalPrice?: number
  currency?: string
  inStock: boolean
}

export type CatalogProduct = {
  id: string
  handle: string
  title: string
  url: string
  description: string
  category?: { name: string; handle: string; id: string }
  images: string[]
  benefits: string[]
  directions?: string
  details?: string
  variants: CatalogVariant[]
  inStock: boolean
  updatedAt?: string
}

/** Accept a barcode as a GTIN only when its length and check digit are right. */
export function validGtin(value: string | null | undefined) {
  const digits = value?.trim() ?? ""
  if (!/^(\d{8}|\d{12,14})$/.test(digits)) return undefined
  const sum = digits.slice(0, -1).split("").reverse()
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 1 : 3), 0)
  return (10 - sum % 10) % 10 === Number(digits.at(-1)) ? digits : undefined
}

const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined

/**
 * The one description of a product used by its metadata, structured data and Markdown page.
 * Metadata keys are listed by name, so internal ERP fields cannot reach a public page.
 */
export function toCatalogProduct(product: HttpTypes.StoreProduct, productUrl: string): CatalogProduct {
  const metadata = product.metadata ?? {}
  const category = product.categories?.[0]
  const optionNames = new Map((product.options ?? []).map(option => [option.id, option.title]))
  const variants = (product.variants ?? []).map((variant): CatalogVariant => {
    const calculated = variant.calculated_price
    const price = calculated?.calculated_amount ?? undefined
    const original = calculated?.original_amount ?? undefined
    const onSale = calculated?.calculated_price?.price_list_type === "sale"
    return {
      id: variant.id,
      title: variant.title || product.title,
      size: pack(variant) || undefined,
      sku: variant.sku || undefined,
      gtin: validGtin(variant.ean) ?? validGtin(variant.upc) ?? validGtin(variant.barcode),
      url: `${productUrl}?variant=${variant.id}`,
      image: variant.images?.[0]?.url || variant.thumbnail || undefined,
      options: (variant.options ?? []).flatMap(option => {
        const name = optionNames.get(option.option_id ?? "") ?? option.option?.title
        return name && option.value ? [{ name, value: option.value }] : []
      }),
      price,
      originalPrice: onSale && price != null && original != null && original > price ? original : undefined,
      currency: calculated?.currency_code?.toUpperCase(),
      inStock: isVariantInStock(variant),
    }
  })
  return {
    id: product.id,
    handle: product.handle ?? "",
    title: product.title,
    url: productUrl,
    description: product.description?.trim() ?? "",
    category: category ? { name: department(category.name), handle: category.handle, id: category.id } : undefined,
    images: Array.from(new Set((product.images ?? []).map(image => image.url).concat(product.thumbnail ?? []).filter(Boolean))),
    benefits: Array.isArray(metadata.benefits) ? metadata.benefits.map(String) : [text(metadata.benefits)].filter(v => v != null),
    directions: text(metadata.howToUse),
    details: text(metadata.marketingDetails),
    variants,
    inStock: variants.some(variant => variant.inStock),
    updatedAt: product.updated_at ? new Date(product.updated_at).toISOString() : undefined,
  }
}
