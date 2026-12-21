import {
  CartLineItem,
  CartSummary,
  CartEmpty,
  CartPromo,
} from "@/components/cart"
import ProductCard from "@/components/product-card"
import { Loading } from "@/components/ui/loading"
import { useCart, useCreateCart } from "@/lib/hooks/use-cart"
import { useProducts } from "@/lib/hooks/use-products"
import { sortCartItems } from "@/lib/utils/cart"
import { useLoaderData } from "@tanstack/react-router"
import { useState, useEffect } from "react"

const DEFAULT_CART_FIELDS =
  "id, *items, total, currency_code, subtotal, shipping_total, discount_total, tax_total, *promotions, metadata"

/**
 * Enhanced Cart Page
 *
 * Features:
 * - Cart notes/special instructions
 * - Cross-sell product suggestions
 * - Promo code application
 * - Order summary
 */
const Cart = () => {
  const { region, countryCode } = useLoaderData({
    from: "/$countryCode/cart",
  })
  const baseHref = countryCode ? `/${countryCode}` : ""

  const { data: cart, isLoading: cartLoading } = useCart({
    fields: DEFAULT_CART_FIELDS,
  })
  const createCartMutation = useCreateCart()

  const [cartNotes, setCartNotes] = useState("")

  // Sync cart notes when cart data loads
  useEffect(() => {
    if (cart?.metadata?.notes) {
      setCartNotes(cart.metadata.notes as string)
    }
  }, [cart?.metadata?.notes])

  // Fetch cross-sell products
  const { data: crossSellData } = useProducts({
    query_params: {
      limit: 4,
      fields: "id,title,handle,thumbnail,*variants.calculated_price",
    },
    region_id: region.id,
  })

  const crossSellProducts = crossSellData?.pages.flatMap((page) => page.products) || []

  // Auto-create cart if none exists
  if (!cart && !cartLoading && !createCartMutation.isPending) {
    createCartMutation.mutate({ region_id: region.id })
  }

  const cartItems = sortCartItems(cart?.items || [])

  return (
    <div className="shop-width cart-page pt-32 pb-12">
      {cartLoading ? (
        <Loading />
      ) : cartItems.length === 0 ? (
        <CartEmpty />
      ) : (
        <>
          <div className="flex flex-col xl:flex-row gap-12">
            {/* Left: Cart Items */}
            <div className="flex-1">
              <div className="flex items-center justify-between mb-8">
                <h1 className="text-3xl font-display font-semibold text-neutral-900 tracking-tight">
                  Shopping Cart
                </h1>
                {cartItems.length > 0 && (
                  <a
                    href={`${baseHref}/store`}
                    className="text-neutral-600 hover:text-neutral-900 text-sm underline"
                  >
                    Continue shopping
                  </a>
                )}
              </div>

              <div className="space-y-6 mb-8">
                {cartItems.map((item, index) => (
                  <div key={item.id}>
                    <CartLineItem
                      item={item}
                      cart={cart!}
                      fields={DEFAULT_CART_FIELDS}
                    />
                    {index < cartItems.length - 1 && (
                      <hr className="bg-neutral-200 mt-6" />
                    )}
                  </div>
                ))}
              </div>

              {/* Cart Notes */}
              <div className="mb-8">
                <label
                  htmlFor="cart-notes"
                  className="block text-sm font-semibold text-neutral-900 mb-2 uppercase tracking-wide"
                >
                  Order Notes (Optional)
                </label>
                <textarea
                  id="cart-notes"
                  value={cartNotes}
                  onChange={(e) => setCartNotes(e.target.value)}
                  placeholder="Special instructions for your order..."
                  className="w-full px-4 py-3 border border-neutral-300 bg-white focus:outline-none focus:border-neutral-900 transition-colors resize-none"
                  rows={4}
                />
                <p className="text-xs text-neutral-500 mt-2">
                  Add any special requests or delivery instructions
                </p>
              </div>
            </div>

            {/* Right: Order Summary */}
            {cart && (
              <div className="xl:w-96 flex-shrink-0">
                <div className="cart-summary p-5 md:p-8 sticky top-36">
                  <h2 className="text-lg font-display font-semibold text-neutral-900 mb-6 uppercase tracking-wide">
                    Order Summary
                  </h2>

                  <div className="mb-6">
                    <CartSummary cart={cart} />
                  </div>

                  <div className="mb-6">
                    <CartPromo cart={cart} />
                  </div>

                  <a className="shop-link" href={`${baseHref}/checkout`}>Proceed to checkout</a>

                  <p className="text-xs text-neutral-600 mt-4 text-center">
                    Delivery options are shown at checkout.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Cross-Sell Products */}
          {crossSellProducts.length > 0 && (
            <section className="mt-14 pt-12 border-t border-neutral-200">
              <h2 className="text-2xl font-display font-semibold text-neutral-900 mb-8 tracking-tight">
                More from Newsis
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 lg:gap-5">
                {crossSellProducts.slice(0, 4).map((product) => (
                  <ProductCard key={product.id} product={product}/>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

export default Cart
