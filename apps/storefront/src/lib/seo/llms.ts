import { department } from "@/lib/utils/catalog"
import { PAGES, SEO } from "@/lib/seo/config"
import { describe } from "@/lib/seo/head"

type Product = { title: string; handle?: string | null; description?: string | null; categories?: { id: string }[] | null }

const inline = (text: string) => text.replace(/\s+/g, " ").replace(/([[\]])/g, "\\$1").trim()

/** A map of the shop for language models. It repeats published facts and leaves prices and stock to the product pages. */
export function renderLlms({ origin, countryCode, currency, products, categories, collections }: {
  origin: string
  countryCode: string
  currency: string
  products: Product[]
  categories: { id: string; name: string; handle: string }[]
  collections: { title: string; handle: string }[]
}) {
  const base = `${origin}/${countryCode}`
  const line = (product: Product) =>
    `- [${inline(product.title)}](${base}/products/${product.handle}): ${inline(describe(product.description, product.title))}`
  const linked = products.filter(product => product.handle)
  const groups = categories.map(category => ({
    ...category, items: linked.filter(product => product.categories?.[0]?.id === category.id),
  })).filter(group => group.items.length)
  const loose = linked.filter(product => !groups.some(group => group.items.includes(product)))
  const page = (key: keyof typeof PAGES) => `- [${PAGES[key].name}](${base}/${key}): ${PAGES[key].description}`

  return `# ${SEO.brand}

> ${SEO.tagline}

The products are made in Sri Lanka by ${SEO.organization.legalName}. The online shop delivers within Sri Lanka. Prices are in ${currency}.

- [Homepage](${base})
- [Shop all products](${base}/store): the full catalogue, ${linked.length} products
- [Sitemap](${origin}/sitemap.xml)

## Categories

${groups.map(group => `- [${department(group.name)}](${base}/categories/${group.handle}): ${group.items.length} ${group.items.length === 1 ? "product" : "products"}`).join("\n")}
${collections.map(collection => `- [${inline(collection.title)}](${base}/collections/${collection.handle})\n`).join("")}
## Products

Current price, stock, sizes and directions are on each product page. Add \`.md\` to a product address for a Markdown version, for example ${base}/products/${linked[0]?.handle ?? "{handle}"}.md

${groups.map(group => `### ${department(group.name)}\n\n${group.items.map(line).join("\n")}`).join("\n\n")}
${loose.length ? `\n### More products\n\n${loose.map(line).join("\n")}\n` : ""}
## Guides and brand

${page("blog")}
${page("gallery")}
${page("about")}

## Help and policies

${(["contact", "shipping", "returns", "payments", "faq", "terms", "privacy"] as const).map(page).join("\n")}

## Buying

- Search: ${base}/search?q={query}
- Select a size with \`?variant={variant_id}\` on a product address.
- The price and stock shown at checkout are final.
`
}
