import { Heart } from "@/components/saved"
import ProductPrice from "@/components/product-price"
import { DEFAULT_CART_DROPDOWN_FIELDS } from "@/components/cart"
import { useAddToCart } from "@/lib/hooks/use-cart"
import { useCartDrawer } from "@/lib/hooks/use-cart-drawer"
import { isVariantInStock } from "@/lib/utils/product"
import { pack, price } from "@/lib/utils/catalog"
import { ShoppingBag } from "@medusajs/icons"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { HttpTypes } from "@medusajs/types"
import { Link, useLocation } from "@tanstack/react-router"
import { useState } from "react"

interface ProductCardProps {
  product: HttpTypes.StoreProduct
  variant?: HttpTypes.StoreProductVariant
  selectedColor?: string
  quickAdd?: boolean
  /** Load at once when the card is expected in the first view. Only one card should be "high". */
  priority?: "high" | "eager"
}

const ProductCard = ({ product, variant, selectedColor, quickAdd, priority }: ProductCardProps) => {
  const location = useLocation()
  const countryCode = getCountryCodeFromPath(location.pathname)
  const add = useAddToCart({ fields: DEFAULT_CART_DROPDOWN_FIELDS })
  const { openCart } = useCartDrawer()
  const [isHovered, setIsHovered] = useState(false)

  // If a specific variant is provided, use its images
  let primaryImage = product.thumbnail || product.images?.[0]?.url
  let hoverImage = product.images?.[1]?.url

  if (variant) {
    // First priority: Use variant-linked images if available
    if (variant.images && variant.images.length > 0) {
      primaryImage = variant.images[0].url
      hoverImage = variant.images[1]?.url || variant.images[0].url
    }
    // Second priority: Use variant thumbnail
    else if (variant.thumbnail) {
      primaryImage = variant.thumbnail
    }
    // Third priority: Match by color using image index mapping
    else {
      // Get color from variant options
      const colorOption = variant.options?.find((opt) => {
        const optionTitle = opt.option?.title?.toLowerCase() || ""
        return optionTitle === "color" || optionTitle === "colour"
      })

      const variantColor = colorOption?.value

      // Map colors to their starting image indices per product
      if (variantColor && product.images) {
        const productColorMaps: Record<string, Record<string, number>> = {
          "Crewneck Sweatshirt": {
            "Sand": 0,
            "Charcoal": 3,
            "Olive": 6,
          },
          "Ribbed Long Sleeve Top": {
            "Sand": 0,
            "Charcoal": 3,
          },
          "Minimal Tee": {
            "White": 0,
            "Olive": 3,
            "Black": 6,
          },
          "Lightweight Training Short": {
            "Black": 0,
            "Grey": 3,
          },
          "Ribbed Sports Bra": {
            "Sand": 0,
            "Olive": 3,
          },
          "Performance Legging": {
            "Charcoal": 0,
            "Olive": 3,
          },
          "Studio Zip Jacket": {
            "Black": 0,
            "Olive": 3,
          },
          "Movement Windbreaker": {
            "Sand": 0,
            "Olive": 3,
          },
        }

        const colorImageMap = productColorMaps[product.title] || {}

        const startIndex = colorImageMap[variantColor]
        if (startIndex !== undefined && product.images[startIndex]) {
          primaryImage = product.images[startIndex].url
          hoverImage = product.images[startIndex + 1]?.url || product.images[startIndex].url
        }
      }
    }
  } else if (selectedColor && product.images) {
    // Legacy: If a color is selected, try to find images with matching color metadata
    const colorImages = product.images.filter((img) => {
      const metadata = img.metadata as Record<string, string> | undefined
      const imgColor = metadata?.color?.toLowerCase()
      const selColor = selectedColor.toLowerCase()
      return imgColor === selColor || imgColor?.includes(selColor) || selColor.includes(imgColor || "")
    })

    if (colorImages.length > 0) {
      primaryImage = colorImages[0].url
      hoverImage = colorImages[1]?.url || colorImages[0].url
    }
  }

  const variants = product.variants ?? []
  const single = variants.length === 1 ? variants[0] : undefined
  const priced = variants.some(v => Number.isFinite(price(v)))
  const canAdd = quickAdd && single && single.manage_inventory != null &&
    isVariantInStock(single) && Number.isFinite(price(single))
  const sizes = Array.from(new Set(variants.map(pack).filter(Boolean)))
  const size = variant ? pack(variant) : sizes.length > 1 ? sizes.length + " sizes" : sizes[0]
  // Lists that did not ask Medusa for inventory must not guess it.
  const counted = (variant ? [variant] : variants).filter(v => v.manage_inventory != null)
  const stock = counted.length ? counted.some(isVariantInStock) ? "In stock" : "Out of stock" : undefined
  const details = [size, stock].filter(Boolean).join(" · ")

  return (
    <article className="catalog-card">
      <Link
        to="/$countryCode/products/$handle"
        params={{ countryCode: countryCode || "lk", handle: product.handle || "" }}
        search={variant ? { variant: variant.id } : {}}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <div className="catalog-photo">
          {primaryImage ? <img src={isHovered && hoverImage && !variant ? hoverImage : primaryImage}
            alt={product.title + (size ? ", " + size : " product photo")} decoding="async"
            loading={priority ? "eager" : "lazy"} fetchPriority={priority === "high" ? "high" : undefined}/> : <span>No image</span>}
        </div>
        <div className="catalog-info">
          <h3>{product.title}</h3>
          {details && <small>{details}</small>}
          {priced ? <ProductPrice product={product} variant={variant || single} className="catalog-price"/>
            : <small>Price unavailable</small>}
        </div>
        {!canAdd && <span className="card-action">{variants.length > 1 && !variant ? "Choose size" : "View product"}</span>}
      </Link>
      {canAdd && <form method="post" action={"/" + countryCode + "/cart/add"} onSubmit={event => {
        event.preventDefault()
        if (!add.isPending) add.mutate({ variant_id: single.id, country_code: countryCode || "lk", quantity: 1 },
          { onSuccess: openCart })
      }}>
        <input type="hidden" name="variant_id" value={single.id}/>
        <input type="hidden" name="quantity" value="1"/>
        <button type="submit" disabled={add.isPending} className="card-action">
          <ShoppingBag aria-hidden/>{add.isPending ? "Adding…" : "Add to cart"}
        </button>
        {add.isError && <p role="alert">Couldn’t add this item. Check availability and try again.</p>}
      </form>}
      <Heart item={{ handle: product.handle || "", title: product.title, thumbnail: product.thumbnail }}/>
    </article>
  )
}

export default ProductCard
