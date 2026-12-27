import type { HttpTypes } from "@medusajs/types"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { queryKeys } from "@/lib/utils/query-keys"
import { sdk } from "@/lib/utils/sdk"
import { finishCheckout, getStoredCart } from "@/lib/utils/cart"

const DEFAULT_CART_FIELDS = "+items.total, shipping_methods.name"

// ============ ADDRESSES ============

export const useSetCartAddresses = (activeCart: HttpTypes.StoreCart, customerId?: string) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (addresses: Pick<HttpTypes.StoreUpdateCart, "shipping_address" | "billing_address" | "email" | "metadata">) => {
      const cartId = getStoredCart()
      if (!cartId) throw new Error("No cart found")

      if (activeCart.id !== cartId) throw new Error("Cart changed. Refresh checkout.")
      // A cart created before sign-in belongs to a guest. Email alone does
      // not associate its orders with the authenticated customer.
      if (customerId && activeCart.customer_id !== customerId) {
        const result = await sdk.store.cart.transferCart(cartId)
        if (result.cart.customer_id !== customerId) throw new Error("Cart transfer failed")
      }
      const { cart } = await sdk.store.cart.update(cartId, addresses, { fields: DEFAULT_CART_FIELDS })

      return cart
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ predicate: queryKeys.cart.predicate })
    },
  })
}

// ============ SHIPPING ============

export const useShippingOptions = ({ cart_id }: { cart_id?: string } = {}) => {
  return useQuery({
    queryKey: queryKeys.shipping.options(cart_id || ""),
    queryFn: async () => {
      const cartId = cart_id || getStoredCart()
      if (!cartId) throw new Error("No cart found")
      const { shipping_options } = await sdk.store.fulfillment.listCartOptions({
        cart_id: cartId,
      })
      return shipping_options
    },
    enabled: !!cart_id || !!getStoredCart(),
    staleTime: 0
  })
}

export const useSetCartShippingMethod = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      shipping_option_id,
      data,
    }: {
      shipping_option_id: string;
      data?: Record<string, unknown>;
    }) => {
      const cartId = getStoredCart()
      if (!cartId) throw new Error("No cart found")
      const { cart } = await sdk.store.cart.addShippingMethod(
        cartId,
        { option_id: shipping_option_id, data }
      )
      return cart
    },
    onSuccess: async (cart) => {
      await queryClient.invalidateQueries({ predicate: queryKeys.cart.predicate })
      queryClient.invalidateQueries({ queryKey: queryKeys.shipping.options(cart.id) })
    },
  })
}

// ============ PAYMENT ============

export const useCartPaymentMethods = ({
  region_id,
  fields,
}: {
  region_id?: string;
  fields?: string;
} = {}) => {
  return useQuery({
    queryKey: queryKeys.payments.sessions(region_id),
    queryFn: async () => {
      const { payment_providers } = await sdk.store.payment.listPaymentProviders({
        region_id: region_id!,
        fields
      })
      return payment_providers
    },
    enabled: !!region_id,
    staleTime: 0,
  })
}

export const useInitiateCartPaymentSession = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      provider_id,
      data,
    }: {
      provider_id: string;
      data?: Record<string, unknown>;
    }) => {
      const cartId = getStoredCart()
      if (!cartId) throw new Error("No cart found")

      const { cart } = await sdk.store.cart.retrieve(cartId, {
        fields: DEFAULT_CART_FIELDS,
      })
      if (!cart) throw new Error("Cart not found")

      const { payment_collection } = await sdk.store.payment.initiatePaymentSession(
        cart,
        { provider_id, data }
      )
      return payment_collection
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ predicate: queryKeys.cart.predicate })
    },
  })
}

// ============ COMPLETE ORDER ============

export const useCompleteCartOrder = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      const cartId = getStoredCart()
      if (!cartId) throw new Error("No cart found")

      const cartRes = await sdk.store.cart.complete(cartId, {})

      if (cartRes.type !== "order") {
        const message = cartRes.error?.message
        if (message === "Stock has changed. Review your cart." ||
            message === "Stock verification is unavailable. Please try again shortly.") {
          throw new Error(message)
        }
        throw new Error("Couldn’t place your order. Review your cart and try again.")
      }

      finishCheckout(cartRes.order.id, cartId)
      return cartRes.order
    },
    onSuccess: async (order) => {
      // Immediately set cart data to null to clear the UI
      queryClient.setQueriesData({
        predicate: queryKeys.cart.predicate,
      }, null)

      await queryClient.invalidateQueries({ queryKey: queryKeys.customer.orders() })

      // Clear payment methods cache
      queryClient.removeQueries({ predicate: queryKeys.payments.predicate })

      // Clear shipping options cache
      queryClient.removeQueries({ predicate: queryKeys.shipping.predicate })

      // Invalidate cart queries to trigger a fresh fetch with no cart ID
      queryClient.invalidateQueries({ predicate: queryKeys.cart.predicate })
      await queryClient.refetchQueries({ predicate: queryKeys.cart.predicate })

      return order
    },
  })
}
