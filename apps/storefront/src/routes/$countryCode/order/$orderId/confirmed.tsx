import { createFileRoute, notFound } from "@tanstack/react-router"
import OrderConfirmationPage from "@/pages/order-confirmation"
import { retrieveOrder } from "@/lib/data/order"
import { queryKeys } from "@/lib/utils/query-keys"
import { privateHead } from "@/lib/seo/head"
import { sanitize } from "@/lib/utils/sanitize"

export const Route = createFileRoute("/$countryCode/order/$orderId/confirmed")({
  loader: async ({ params, context }) => {
    const { countryCode, orderId } = params
    const { queryClient } = context

    const order = await queryClient.ensureQueryData({
      queryKey: queryKeys.orders.detail(orderId),
      queryFn: () => retrieveOrder({
        order_id: orderId,
        fields: "id, display_id, created_at, currency_code, status, payment_status, fulfillment_status, email, *items, *shipping_address, *billing_address, *shipping_methods, *payment_collections.payment_sessions, subtotal, shipping_total, discount_total, tax_total, total"
      }),
    })

    if (!order) {
      throw notFound()
    }

    return sanitize({
      countryCode,
      order,
    })
  },
  head: () => privateHead("Order confirmation"),
  component: OrderConfirmationPage,
})
