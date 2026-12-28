import { listings } from "@/lib/utils/catalog"
import { LISTING_FIELDS } from "@/lib/catalog/listing"
import Offers from "@/components/centre-offers"
import {
  CartLineItem,
  CartSummary,
  CartEmpty,
  CartPromo, CartActions, DEFAULT_CART_DROPDOWN_FIELDS,
} from "@/components/cart"
import ProductCard from "@/components/product-card"
import { Loading } from "@/components/ui/loading"
import { useCart } from "@/lib/hooks/use-cart"
import { useProducts } from "@/lib/hooks/use-products"
import { sortCartItems } from "@/lib/utils/cart"
import { ClientOnly, useLoaderData } from "@tanstack/react-router"


const DEFAULT_CART_FIELDS = DEFAULT_CART_DROPDOWN_FIELDS

const Cart = () => {
  const { region, countryCode } = useLoaderData({
    from: "/$countryCode/cart",
  })
  const baseHref = countryCode ? `/${countryCode}` : ""

  const { data: cart, isLoading: cartLoading } = useCart({
    fields: DEFAULT_CART_FIELDS,
  })
  // Fetch cross-sell products
  const { data: crossSellData } = useProducts({
    query_params: {
      limit: 4,
      fields: LISTING_FIELDS,
    },
    region_id: region.id,
  })



  const cartItems = sortCartItems(cart?.items || [])
  const crossSellProducts = (crossSellData?.pages.flatMap(page => page.products) || [])
    .filter(product => !cartItems.some(item => item.product_id === product.id)).slice(0, 4)

  return (
    <div className="shop-width cart-page pt-32 pb-12">
      <Offers location="cart" />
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

            </div>

            {/* Right: Cart totals */}
            {cart && (
              <div className="xl:w-96 flex-shrink-0">
                <div className="cart-summary p-5 md:p-8 sticky top-36">
                  <h2 className="text-lg font-display font-semibold text-neutral-900 mb-6 uppercase tracking-wide">
                    Cart totals
                  </h2>

                  <div className="mb-6">
                    <CartSummary cart={cart} />
                  </div>

                  <div className="mb-6">
                    <CartPromo cart={cart} />
                  </div>

                  <CartActions cart={cart}/>

                  <p className="text-xs text-neutral-600 mt-4 text-center">
                    Quantities update automatically. Delivery is confirmed at checkout.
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
                {listings(crossSellProducts).slice(0, 4).map(({product, variant}) => (
                  <ProductCard key={variant.id} product={product} variant={variant} quickAdd/>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

// The basket belongs to this browser. The header may finish fetching it before
// this lazy route hydrates, so use the same fallback until the client mounts.
export default function CartPage() {
  return <ClientOnly fallback={<Loading />}><Cart /></ClientOnly>
}
