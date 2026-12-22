import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  DrawerFooter,
} from "@/components/ui/drawer"
import { Minus, Plus, ShoppingBag, Trash, XMark } from "@medusajs/icons"
import { Input } from "@/components/ui/input"
import { Price } from "@/components/ui/price"
import { Thumbnail } from "@/components/ui/thumbnail"
import {
  useCart,
  useDeleteLineItem,
  useUpdateLineItem,
  useApplyPromoCode,
  useRemovePromoCode,
} from "@/lib/hooks/use-cart"
import { sortCartItems } from "@/lib/utils/cart"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { formatPrice, getPricePercentageDiff } from "@/lib/utils/price"
import { useCartDrawer } from "@/lib/hooks/use-cart-drawer"
import { HttpTypes } from "@medusajs/types"
import { Link, useLocation } from "@tanstack/react-router"
import { clsx } from "clsx"
import { useState } from "react"
import { useIsMutating } from "@tanstack/react-query"
import { CheckoutStepKey } from "@/lib/types/global"
import "../styles/purchase.css"


type LineItemPriceProps = {
  item: HttpTypes.StoreCartLineItem | HttpTypes.StoreOrderLineItem
  currencyCode: string
  className?: string
}

export const LineItemPrice = ({ item, currencyCode, className }: LineItemPriceProps) => {
  const { total, original_total } = item
  const originalPrice = original_total
  const currentPrice = total
  const hasReducedPrice = currentPrice && originalPrice && currentPrice < originalPrice

  return (
    <Price
      price={currentPrice || 0}
      currencyCode={currencyCode}
      originalPrice={
        hasReducedPrice
          ? {
              price: originalPrice || 0,
              percentage: getPricePercentageDiff(originalPrice || 0, currentPrice || 0),
            }
          : undefined
      }
      className={className}
    />
  )
}


type CartDeleteItemProps = {
  item: HttpTypes.StoreCartLineItem
  fields?: string
}

export const CartDeleteItem = ({ item, fields }: CartDeleteItemProps) => {
  const deleteLineItemMutation = useDeleteLineItem({ fields })
  return (
    <Button
      aria-label={"Remove " + item.title}
      onClick={() => deleteLineItemMutation.mutate({ line_id: item.id })}
      disabled={deleteLineItemMutation.isPending}
      className="text-zinc-600 hover:text-zinc-500 transition-colors ml-2"
      variant="transparent"
      size="fit"
    >
      <Trash />
    </Button>
  )
}


type CartItemQuantitySelectorProps = {
  item: HttpTypes.StoreCartLineItem
  type?: "default" | "compact"
  fields?: string
}

export const CartItemQuantitySelector = ({
  item,
  type = "default",
  fields,
}: CartItemQuantitySelectorProps) => {
  const updateLineItemMutation = useUpdateLineItem({ fields })
  const deleteLineItemMutation = useDeleteLineItem({ fields })

  const handleQuantityChange = (newQuantity: number) => {
    if (newQuantity === 0) {
      deleteLineItemMutation.mutate({ line_id: item.id })
    } else {
      updateLineItemMutation.mutate({
        line_id: item.id,
        quantity: newQuantity,
      })
    }
  }

  return (
    <div className="flex items-center">
      <Button
        aria-label={"Decrease quantity of " + item.title}
        disabled={updateLineItemMutation.isPending || deleteLineItemMutation.isPending}
        onClick={() => handleQuantityChange(item.quantity - 1)}
        className={clsx(
          type === "compact" &&
            "text-zinc-600 hover:text-zinc-500 transition-colors p-1 ml-2"
        )}
        variant="transparent"
        size="fit"
      >
        <Minus />
      </Button>
      <span
        className={clsx(
          type === "compact"
            ? "text-sm text-zinc-900 text-center px-3"
            : "text-center text-sm px-6"
        )}
      >
        {item.quantity}
      </span>
      <Button
        aria-label={"Increase quantity of " + item.title}
        disabled={updateLineItemMutation.isPending || deleteLineItemMutation.isPending}
        onClick={() => handleQuantityChange(item.quantity + 1)}
        className={clsx(
          type === "compact" &&
            "text-zinc-600 hover:text-zinc-500 transition-colors p-1 ml-2"
        )}
        variant="transparent"
        size="fit"
      >
        <Plus />
      </Button>
    </div>
  )
}


interface CartLineItemProps {
  item: HttpTypes.StoreCartLineItem
  cart: HttpTypes.StoreCart
  type?: "default" | "compact" | "display"
  fields?: string
  className?: string
}

const CompactCartLineItem = ({ item, cart, fields }: CartLineItemProps) => {
  return (
    <div className="flex items-start gap-x-4" data-testid="cart-item">
      <Thumbnail thumbnail={item.thumbnail} alt={item.product_title || item.title} />
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <h4 className="text-base font-medium text-zinc-900">
              {item.product_title || item.title}
            </h4>
            <div className="text-sm text-zinc-600">
              {item.variant_title && item.variant_title !== "Default Variant" && (
                <span>{item.variant_title}</span>
              )}
            </div>
          </div>
          <CartDeleteItem item={item} fields={fields} />
        </div>

        <UnitPrice item={item} cart={cart} />
        <div className="bag-line-tools flex items-center justify-between mt-2">
          <CartItemQuantitySelector item={item} fields={fields} />
          <Price price={item.total || 0} currencyCode={cart.currency_code} textSize="small" />
        </div>
      </div>
    </div>
  )
}

const DisplayCartLineItem = ({ item, cart, className }: CartLineItemProps) => {
  return (
    <div
      className={clsx(
        "flex items-center gap-4 py-3 border-b border-zinc-300 last:border-b-0",
        className
      )}
    >
      <Thumbnail
        thumbnail={item.thumbnail}
        alt={item.product_title || item.title}
        className="w-16 h-16"
      />
      <div className="flex-1">
        <p className="text-base font-semibold text-zinc-900">{item.product_title || item.title}</p>
        {item.variant_title && item.variant_title !== "Default Variant" && (
          <p className="text-sm text-zinc-600">{item.variant_title}</p>
        )}
        <p className="text-sm text-zinc-600">Quantity: {item.quantity}</p>
      </div>
      <div className="text-right">
        <Price price={item.total || 0} currencyCode={cart.currency_code} textWeight="plus" />
      </div>
    </div>
  )
}

export const CartLineItem = ({
  item,
  cart,
  type = "default",
  fields,
  className,
}: CartLineItemProps) => {
  if (type === "compact") {
    return <CompactCartLineItem item={item} cart={cart} fields={fields} className={className} />
  }

  if (type === "display") {
    return <DisplayCartLineItem item={item} cart={cart} className={className} />
  }

  return (
    <div className="cart-line flex items-center gap-6 py-4">
      <div className="flex-shrink-0">
        <Thumbnail thumbnail={item.thumbnail} alt={item.product_title || item.title} />
      </div>

      <div className="flex-1 min-w-0 flex flex-col gap-y-1">
        <span className="text-zinc-900 text-base font-semibold">{item.product_title || item.title}</span>
        {item.variant_title && item.variant_title !== "Default Variant" && (
          <span className="text-zinc-600 text-sm">{item.variant_title}</span>
        )}
      </div>

      <UnitPrice item={item} cart={cart} />
      <div className="flex items-center gap-4">
        <CartItemQuantitySelector item={item} fields={fields} />

        <div className="text-right">
          <LineItemPrice item={item} currencyCode={cart.currency_code} />
        </div>

        <CartDeleteItem item={item} fields={fields} />
      </div>
    </div>
  )
}


function UnitPrice({item,cart}: CartLineItemProps) {
  if (item.unit_price == null) return null
  return <div className="unit-price"><Price price={item.unit_price} currencyCode={cart.currency_code} /> each</div>
}

type CartProps = { cart: HttpTypes.StoreCart }

export const CartSummary = ({ cart }: CartProps) => {
  if ("isOptimistic" in cart && cart.isOptimistic) return <p role="status">Updating totals…</p>
  const delivery = cart.shipping_methods?.[0]
  return <div className="purchase-totals" aria-live="polite">
    <div>Subtotal <Price price={cart.item_subtotal ?? cart.subtotal} currencyCode={cart.currency_code}/></div>
    {!!cart.discount_total && <div>Discount <Price price={cart.discount_total} type="discount" currencyCode={cart.currency_code}/></div>}
    <div><span>{delivery?.name || "Delivery"}</span>
      {delivery || cart.shipping_total ? <Price price={cart.shipping_total} currencyCode={cart.currency_code}/> : <small>Calculated at checkout</small>}
    </div>
    {!!cart.tax_total && <div>Tax <Price price={cart.tax_total} currencyCode={cart.currency_code}/></div>}
    <div>{delivery ? "Total" : "Estimated total"} <Price price={cart.total} currencyCode={cart.currency_code}/></div>
  </div>
}

export function CartPromo({ cart }: CartProps) {
  const [code,setCode] = useState("")
  const [message,setMessage] = useState("")
  const apply = useApplyPromoCode()
  const remove = useRemovePromoCode()
  const busy = apply.isPending || remove.isPending
  return <div className="purchase-coupon">
    {cart.promotions?.filter(p=>p.code && !p.is_automatic).map(p=>
      <button type="button" className="coupon-tag" key={p.id} disabled={busy}
        aria-label={"Remove coupon "+p.code} onClick={()=>{setMessage("");remove.mutate({code:p.code!})}}>
        {p.code} <XMark/>
      </button>)}
    <details>
      <summary>Have a promo code?</summary>
      <form className="cart-promo flex gap-2" onSubmit={async e=>{
        e.preventDefault()
        if (!code.trim() || busy) return
        setMessage("")
        try {
          const result=await apply.mutateAsync({code:code.trim()})
          if (!result.promotions?.some(p=>p.code?.toLowerCase()===code.trim().toLowerCase())) {
            setMessage("This code doesn’t apply to your cart.")
            return
          }
          setCode("")
          setMessage("Coupon applied.")
        } catch { setMessage("Couldn’t apply the code. Check it and try again.") }
      }}>
        <Input aria-label="Coupon code" placeholder="Coupon code" value={code} disabled={busy} onChange={e=>setCode(e.target.value)}/>
        <button type="submit" disabled={!code.trim() || busy}>Apply</button>
      </form>
    </details>
    <small role="status">{remove.isError ? "Couldn’t remove the coupon. Try again." : message}</small>
  </div>
}

export function CartActions({cart, close}: CartProps & {close?:()=>void}) {
  const countryCode = getCountryCodeFromPath(useLocation().pathname) || "lk"
  const [confirm,setConfirm] = useState(false)
  const [clearing,setClearing] = useState(false)
  const [failed,setFailed] = useState(false)
  const deletion = useDeleteLineItem({fields:DEFAULT_CART_DROPDOWN_FIELDS})
  const busy = useIsMutating({mutationKey:["basket"]}) > 0 || clearing || Boolean("isOptimistic" in cart && cart.isOptimistic)
  async function clear() {
    setClearing(true)
    setFailed(false)
    try {
      for (const item of cart.items || []) await deletion.mutateAsync({line_id:item.id})
      setConfirm(false)
    } catch {setFailed(true)}
    finally {setClearing(false)}
  }
  return <div className="purchase-actions">
    <Link className="shop-link purchase-checkout" to="/$countryCode/checkout"
      search={{step:CheckoutStepKey.ADDRESSES}} params={{countryCode}} disabled={busy}
      onClick={close}>{close ? "Checkout" : "Proceed to checkout"} <b>{formatPrice({amount:cart.total,currency_code:cart.currency_code})}</b></Link>
    <div className="purchase-links">
      {close && <Link to="/$countryCode/cart" params={{countryCode}} onClick={close}>Go to cart</Link>}
      {close && <button type="button" onClick={close}>Continue shopping</button>}
      {!confirm && <button type="button" disabled={busy} onClick={()=>setConfirm(true)}>Empty cart</button>}
    </div>
    {confirm && <div className="purchase-links">Remove all items?
      <button type="button" disabled={busy} onClick={clear}>Yes, empty cart</button>
      <button type="button" disabled={busy} onClick={()=>{setConfirm(false);setFailed(false)}}>Cancel</button>
    </div>}
    {failed && <small role="alert">Some items couldn’t be removed. Please try again.</small>}
  </div>
}

export const CartEmpty = () => {
  const location = useLocation()
  const countryCode = getCountryCodeFromPath(location.pathname)

  return (
    <div className="text-center py-16 flex flex-col items-center justify-center gap-4">
      <h2 className="text-2xl text-[var(--plum)]" style={{ fontFamily: "Georgia,serif" }}>Your cart is empty</h2>
      <p className="text-zinc-600 text-base font-medium">Start by adding some products</p>
      <Link className="shop-link" to="/$countryCode/store" params={{ countryCode: countryCode || "lk" }}>
        Continue shopping
      </Link>
    </div>
  )
}


export const DEFAULT_CART_DROPDOWN_FIELDS = "id, *items, total, currency_code, item_subtotal, subtotal, shipping_total, discount_total, tax_total, *shipping_methods, *promotions, metadata"

export const CartDropdown = () => {
  const { isOpen, openCart, closeCart } = useCartDrawer()
  const { data: cart } = useCart({
    fields: DEFAULT_CART_DROPDOWN_FIELDS,
  })
  const location = useLocation()
  const countryCode = getCountryCodeFromPath(location.pathname)

  const sortedItems = sortCartItems(cart?.items || [])
  const itemCount = sortedItems?.reduce((total, item) => total + item.quantity, 0) || 0

  return (
    <Drawer open={isOpen} onOpenChange={(open) => (open ? openCart() : closeCart())}>
      <DrawerTrigger asChild>
        <button
          aria-label={`Cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}`}
          className="relative flex items-center justify-center text-neutral-700 hover:text-neutral-900 transition-colors"
        >
          <ShoppingBag className="w-5 h-5" />
          <span aria-live="polite" className="saved-count">{itemCount}</span>
        </button>
      </DrawerTrigger>

      <DrawerContent className="shop-bag flex flex-col">
        <DrawerHeader>
          <DrawerTitle>Shopping Cart <small>({itemCount})</small></DrawerTitle>
        </DrawerHeader>

        {/* Empty Cart */}
        {(!cart || itemCount === 0) && (
          <div className="flex flex-col items-center justify-center flex-1 p-6">
            <span className="text-base font-medium text-zinc-600 mb-4">
              Your cart is empty
            </span>
            <Link className="shop-link" to="/$countryCode/store" params={{ countryCode: countryCode || "lk" }} onClick={closeCart}>
              Explore products
            </Link>
          </div>
        )}

        {/* Cart Items */}
        {cart && itemCount > 0 && (
          <>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {sortedItems?.map((item) => (
                <CartLineItem
                  key={item.id}
                  item={item}
                  cart={cart}
                  type="compact"
                  fields={DEFAULT_CART_DROPDOWN_FIELDS}
                />
              ))}
              <CartPromo cart={cart}/>
            </div>
            <DrawerFooter>
              <CartSummary cart={cart}/>
              <CartActions cart={cart} close={closeCart}/>
            </DrawerFooter>
          </>
        )}
      </DrawerContent>
    </Drawer>
  )
}

// Default export for backwards compatibility
export default CartLineItem
