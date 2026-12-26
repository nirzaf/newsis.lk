import { useCustomerOrders } from "@/lib/hooks/use-customer-orders"
import { deliveryStatus, paymentStatus } from "@/lib/utils/order"
import { formatPrice } from "@/lib/utils/price"
import { Link } from "@tanstack/react-router"

export function CustomerOrders({ countryCode }: { countryCode: string }) {
  const { data: orders, isLoading, isError, refetch } = useCustomerOrders()
  if (isLoading) return <p>Loading orders...</p>
  if (isError) {
    return (
      <p role="alert">
        Couldn’t load your orders.{" "}
        <button type="button" className="underline" onClick={() => refetch()}>Try again</button>
      </p>
    )
  }
  if (!orders?.length) return <p className="text-neutral-600">No orders yet.</p>

  return (
    <div className="space-y-4">
      {orders.map(order => (
        <Link
          key={order.id}
          to="/$countryCode/account/orders/$orderId"
          params={{ countryCode, orderId: order.id }}
          className="block p-5 border border-neutral-200 rounded-lg hover:border-neutral-400 transition-colors"
        >
          <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
            <div>
              <p className="font-semibold">Order #{order.display_id}</p>
              <p className="text-sm text-neutral-600">
                {new Date(order.created_at).toLocaleDateString("en-US", {
                  year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Colombo",
                })}
              </p>
            </div>
            <p className="font-bold">
              {formatPrice({ amount: order.total, currency_code: order.currency_code })}
            </p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span>Delivery: {deliveryStatus(order)}</span>
            <span>Payment: {paymentStatus(order)}</span>
          </div>
        </Link>
      ))}
    </div>
  )
}
