import ProductCard from "@/components/product-card"
import { listings } from "@/lib/utils/catalog"
import { HttpTypes } from "@medusajs/types"

interface RelatedProductsProps {
  products: HttpTypes.StoreProduct[]
  countryCode: string
  title?: string
}

export const RelatedProducts = ({
  products,
  title = "You May Also Like",
}: RelatedProductsProps) => {
  if (!products || products.length === 0) {
    return null
  }

  return (
    <section className="py-24 bg-neutral-50">
      <div className="content-container">
        <h2 className="text-2xl md:text-3xl font-display font-semibold text-neutral-900 mb-12 tracking-tight">
          {title}
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-8">
          {listings(products).slice(0, 4).map(({ product, variant }) => (
            <ProductCard key={variant.id} product={product} variant={variant} quickAdd />
          ))}
        </div>
      </div>
    </section>
  )
}
