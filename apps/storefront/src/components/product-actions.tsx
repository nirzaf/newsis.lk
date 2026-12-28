import { DEFAULT_CART_DROPDOWN_FIELDS } from "@/components/cart"
import ProductPrice from "@/components/product-price"
import { Button } from "@/components/ui/button"
import { useCartDrawer } from "@/lib/hooks/use-cart-drawer"
import { useAddToCart } from "@/lib/hooks/use-cart"
import { isVariantInStock } from "@/lib/utils/product"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { webMcpTool } from "@/lib/utils/webmcp"
import { HttpTypes } from "@medusajs/types"
import { useLocation } from "@tanstack/react-router"
import { useRef, useState, memo } from "react"

type ProductActionsProps = {
  product: HttpTypes.StoreProduct;
  region: HttpTypes.StoreRegion;
  disabled?: boolean;
  selectedVariant?: HttpTypes.StoreProductVariant
};

const ProductActions = memo(function ProductActions({
  product, region, disabled, selectedVariant,
}: ProductActionsProps) {
  const [quantity, setQuantity] = useState(1)
  const location = useLocation()
  const countryCode = getCountryCodeFromPath(location.pathname) || "lk"

  const addToCartMutation = useAddToCart({
    fields: DEFAULT_CART_DROPDOWN_FIELDS,
  })
  const { openCart } = useCartDrawer()

  const actionsRef = useRef<HTMLFormElement>(null)

  const inStock = !!selectedVariant && isVariantInStock(selectedVariant) &&
    Number.isFinite(selectedVariant.calculated_price?.calculated_amount)

  // add the selected variant to the cart
  const handleAddToCart = () => {
    if (!selectedVariant?.id || !inStock || addToCartMutation.isPending) return

    addToCartMutation.mutate(
      {
        variant_id: selectedVariant.id,
        quantity: quantity,
        country_code: countryCode,
        product,
        variant: selectedVariant,
        region,
      },
      {
        onSuccess: () => {
          openCart()
        },
      }
    )
  }

  const marketplace = selectedVariant?.metadata?.darazLink ?? product.metadata?.darazLink
  return (
    <form
      method="post"
      action={`/${countryCode}/cart/add`}
      onSubmit={(event) => {
        event.preventDefault()
        handleAddToCart()
      }}
      className="flex flex-col gap-y-6"
      ref={actionsRef}
      {...webMcpTool("add_to_cart", "Add the selected product variant and quantity to the shopping cart")}
    >
      <input type="hidden" name="product_id" value={product.id} />
      {selectedVariant && (
        <input type="hidden" name="variant_id" value={selectedVariant.id} />
      )}
      <input type="hidden" name="quantity" value={quantity} />

      <div className="flex flex-col gap-y-1">
        <ProductPrice
          product={product as HttpTypes.StoreProduct}
          variant={selectedVariant}
          priceProps={{
            textSize: "large",
          }}
        />
        {selectedVariant && (
          <p
            className={inStock ? "text-sm text-zinc-600" : "text-sm text-red-600"}
            data-testid="product-availability"
          >
            {inStock ? "In stock" : "Out of stock"}
          </p>
        )}
      </div>

      {/* Quantity selector */}
      <div className="flex flex-col gap-y-2">
        <span className="text-sm font-medium" id="quantity-label">Quantity</span>
        <div className="flex items-center gap-x-4" role="group" aria-labelledby="quantity-label">
          <button
            onClick={() => setQuantity(Math.max(1, quantity - 1))}
            disabled={quantity <= 1 || !!disabled}
            className="w-10 h-10 flex items-center justify-center border border-gray-300 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
            type="button"
            aria-label="Decrease quantity"
          >
            -
          </button>
          <span className="w-12 text-center font-medium" aria-live="polite">{quantity}</span>
          <button
            onClick={() => setQuantity(quantity + 1)}
            disabled={!!disabled}
            className="w-10 h-10 flex items-center justify-center border border-gray-300 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
            type="button"
            aria-label="Increase quantity"
          >
            +
          </button>
        </div>
      </div>

      {/* Add to cart button */}
      <Button
        type="submit"
        disabled={!inStock || !selectedVariant || !!disabled || addToCartMutation.isPending}
        variant="primary"
        className="w-full"
        data-testid="add-product-button"
      >
        {!selectedVariant
          ? "Select variant"
          : !inStock
            ? "Out of stock"
            : addToCartMutation.isPending ? "Adding…" : "Add to cart"}
      </Button>
      {addToCartMutation.isError && <p role="alert">Couldn’t add this item. Check the quantity and try again.</p>}
      {!inStock && typeof marketplace === "string" && /^https:\/\/(www\.)?daraz\.lk\//.test(marketplace) && (
        <a className="w-full rounded-md border border-[#102f2e] text-center p-3 text-sm font-medium hover:bg-[#eff1e9]" href={marketplace} rel="noopener noreferrer" target="_blank">
          Check availability on Daraz ↗
        </a>
      )}
    </form>
  )
})

export default ProductActions
