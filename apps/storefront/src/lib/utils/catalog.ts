import type { HttpTypes } from "@medusajs/types"

// The NEWSIS catalogue has sizes as variant titles but no consistent product type.
// These editorial groups also power the signature series links.
export const series = [
  { key: "tonics", short: "Tonics", name: "Hair tonics", pattern: /tonic/i },
  { key: "gels", short: "Gels", name: "Shave gels", pattern: /shav(?:ing|e) gel/i },
  { key: "oils", short: "Oils", name: "Hair oils", pattern: /hair oil|castor oil/i },
  { key: "face", short: "Face", name: "Face care", pattern: /scrub|facial/i },
  { key: "styling", short: "Styling", name: "Styling", pattern: /styling|hair wax/i },
  { key: "wellness", short: "Wellness", name: "Wellness oils", pattern: /nivaran/i },
] as const
export const productTypes = [
  ...series,
  { key: "wash", name: "Shampoo", pattern: /shampoo/i },
  { key: "creams", name: "Shave creams", pattern: /shav(?:ing|e) cream/i },
  { key: "after", name: "Aftershave", pattern: /after ?shave/i },
  { key: "talc", name: "Talc", pattern: /talc/i },
]

export function department(name: string) {
  switch (name.toLowerCase()) {
    case "hair": return "Hair care"
    case "shave": return "Shaving"
    case "skin": return "Skin & body"
    default: return name
  }
}

export function pack(variant: HttpTypes.StoreProductVariant) {
  const size = variant.title?.match(/^(\d+(?:\.\d+)?)\s*(ml|l|g|kg)$/i)
  return size ? size[1] + (size[2].toLowerCase() === "l" ? "L" : size[2].toLowerCase()) : ""
}

export function price(variant: HttpTypes.StoreProductVariant) {
  const amount = variant.calculated_price?.calculated_amount
  return typeof amount === "number" ? amount : Infinity
}

type Product = HttpTypes.StoreProduct
type Variant = HttpTypes.StoreProductVariant

/** The listing identity is the sellable SKU. Keep the parent id for Medusa. */
export function listings(products: Product[]) {
  return products.flatMap(product => (product.variants ?? []).map(variant => ({ product, variant })))
}

export function listingTitle(product: Product, variant?: Variant) {
  const size = variant && pack(variant)
  return size && !product.title.toLowerCase().endsWith(size.toLowerCase())
    ? product.title + " – " + size : product.title
}

export function listingVariant(product: Product, variant?: Variant) {
  return (product.variants?.length ?? 0) > 1 ? variant?.id : undefined
}

export function listingImage(product: Product, variant?: Variant) {
  return variant?.thumbnail || variant?.images?.[0]?.url || product.thumbnail || product.images?.[0]?.url
}
