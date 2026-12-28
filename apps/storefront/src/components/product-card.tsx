import { Heart } from "@/components/saved"
import ProductPrice from "@/components/product-price"
import { DEFAULT_CART_DROPDOWN_FIELDS } from "@/components/cart"
import { useAddToCart } from "@/lib/hooks/use-cart"
import { useCartDrawer } from "@/lib/hooks/use-cart-drawer"
import { isVariantInStock } from "@/lib/utils/product"
import { listingImage, listingTitle, listingVariant, price } from "@/lib/utils/catalog"
import { ShoppingBag } from "@medusajs/icons"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { HttpTypes } from "@medusajs/types"
import { Link, useLocation } from "@tanstack/react-router"


interface ProductCardProps {
  product: HttpTypes.StoreProduct
  variant?: HttpTypes.StoreProductVariant
  quickAdd?: boolean
  /** Load at once when the card is expected in the first view. Only one card should be "high". */
  priority?: "high" | "eager"
}

const ProductCard = ({ product, variant, quickAdd, priority }: ProductCardProps) => {
  const location = useLocation()
  const countryCode = getCountryCodeFromPath(location.pathname)
  const add = useAddToCart({ fields: DEFAULT_CART_DROPDOWN_FIELDS })
  const { openCart } = useCartDrawer()
  const single = variant ?? product.variants?.[0]
  const primaryImage = listingImage(product, single)
  const title = listingTitle(product, single)
  const variantId = listingVariant(product, single)
  const priced = !!single && Number.isFinite(price(single))
  const stock = single?.manage_inventory == null ? undefined : isVariantInStock(single) ? "In stock" : "Out of stock"
  const canAdd = quickAdd && single && priced && stock === "In stock"

  return (
    <article className="catalog-card">
      <Link
        to="/$countryCode/products/$handle"
        params={{ countryCode: countryCode || "lk", handle: product.handle || "" }}
        search={variantId ? { variant: variantId } : {}}
      >
        <div className="catalog-photo">
          {primaryImage ? <img src={primaryImage}
            alt={title} decoding="async"
            loading={priority ? "eager" : "lazy"} fetchPriority={priority === "high" ? "high" : undefined}/> : <span>No image</span>}
        </div>
        <div className="catalog-info">
          <h3>{title}</h3>
          {stock && <small>{stock}</small>}
          {priced ? <ProductPrice product={product} variant={variant || single} className="catalog-price"/>
            : <small>Price unavailable</small>}
        </div>
        {!canAdd && <span className="card-action">View product</span>}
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
      <Heart item={{ handle: product.handle || "", title, variantId, thumbnail: primaryImage }}/>
    </article>
  )
}

export default ProductCard
