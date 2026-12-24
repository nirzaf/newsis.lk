import { SEO } from "@/lib/seo/config"
import type { StorePolicies } from "@/lib/utils/store-policies"
import type { CatalogProduct } from "@/lib/catalog/product"

const inline = (text: string) => text.replace(/\s+/g, " ").trim()
const cell = (text: string) => inline(text).replace(/\|/g, "\\|")
const label = (text: string) => inline(text).replace(/([[\]])/g, "\\$1")
const section = (title: string, body?: string | false) => body ? `\n## ${title}\n\n${body}\n` : ""

/** The Markdown version of a product page. Every value comes from the same record as the page and its structured data. */
export function renderProduct({ product, base, origin, countryCode, currency, policies, related, formatPrice }: {
  product: CatalogProduct
  base: string
  origin: string
  countryCode: string
  currency: string
  policies: StorePolicies | null
  related: { title: string; handle: string }[]
  formatPrice: (amount: number) => string
}) {
  const priced = product.variants.filter(variant => variant.price != null)
  const prices = priced.map(variant => variant.price!)
  const range = prices.length === 0 ? "Not available"
    : Math.min(...prices) === Math.max(...prices) ? formatPrice(prices[0])
      : `${formatPrice(Math.min(...prices))} to ${formatPrice(Math.max(...prices))}`
  const only = priced.length === 1 ? priced[0] : undefined
  const stock = (inStock: boolean) => inStock ? "In stock" : "Out of stock"
  const onSale = priced.some(variant => variant.originalPrice != null)
  const facts = [
    `Canonical URL: ${product.url}`,
    `Brand: ${SEO.brand}`,
    product.category && `Category: [${product.category.name}](${base}/categories/${product.category.handle})`,
    only?.sku && `SKU: ${only.sku}`,
    only?.size && `Size: ${only.size}`,
    `Price: ${range}${only?.originalPrice != null ? ` (was ${formatPrice(only.originalPrice)})` : ""}`,
    `Currency: ${currency}`,
    `Availability: ${stock(product.inStock)}`,
    policies && `Shipping: ${policies.shippingRate === 0 ? "free" : formatPrice(policies.shippingRate)}, ships in ${policies.handlingDays.min}-${policies.handlingDays.max} business days, delivery ${policies.transitDays.min}-${policies.transitDays.max} business days`,
    policies && `Returns: within ${policies.returnWindowDays} days of delivery, ${policies.freeReturns ? "free return shipping" : "return shipping paid by the customer"}`,
    product.updatedAt && `Product details last updated: ${product.updatedAt.slice(0, 10)}`,
  ].filter(Boolean)

  const header = ["Options", "SKU", "Price", ...(onSale ? ["Original price"] : []), "Availability", "Variant ID"]
  const rows = priced.map(variant => [
    cell(variant.options.map(option => `${option.name}: ${option.value}`).join(", ") || variant.title),
    cell(variant.sku ?? ""),
    formatPrice(variant.price!),
    ...(onSale ? [variant.originalPrice != null ? formatPrice(variant.originalPrice) : ""] : []),
    stock(variant.inStock),
    `\`${variant.id}\``,
  ])
  const table = [header, header.map(() => "---"), ...rows].map(row => `| ${row.join(" | ")} |`).join("\n")

  return `# ${inline(product.title)}

${product.description}

${facts.map(fact => `- ${fact}`).join("\n")}
${section("Variants", rows.length > 0 && table)}${section("Benefits", product.benefits.map(item => `- ${inline(item)}`).join("\n"))}${
  section("How to use", product.directions)}${section("More about this product", product.details)}${
  section("Images", product.images.map((url, index) => `- [${label(product.title)}, image ${index + 1}](${url})`).join("\n"))}${
  section("Related products", related.map(item => `- [${label(item.title)}](${base}/products/${item.handle})`).join("\n"))}
## Buy

- Add to cart: POST \`product_id=${product.id}&variant_id={variant_id}&quantity={n}\` to ${base}/cart/add
- Checkout link: ${origin}/buy/{variant_id}:{quantity}?context/address_country=${countryCode.toUpperCase()}
- The price and stock shown at checkout are final.

## Policies

- [Shipping information](${base}/shipping)
- [Return policy](${base}/returns)
- [Terms of service](${base}/terms)
- [Privacy policy](${base}/privacy)
- [Contact](${base}/contact)
`
}
