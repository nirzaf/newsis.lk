import { OrderDetails } from "@/components/order"
import { useCustomer } from "@/lib/hooks/use-customer"
import { Link, useLoaderData } from "@tanstack/react-router"

/**
 * Order Confirmation Page Pattern
 *
 * Demonstrates:
 * - useLoaderData for SSR-loaded order
 * - Displaying order after successful checkout
 * - OrderDetails component for order information
 */
const OrderConfirmation = () => {
  const { data: customer, isLoading } = useCustomer()
  const { order, countryCode } = useLoaderData({
    from: "/$countryCode/order/$orderId/confirmed",
  })

  return (
    <div className="content-container py-6 pt-40">
      <h1 className="text-xl mb-2">Thank you for your order</h1>
      <p className="text-secondary-text mb-6">Order #{order.display_id}</p>
      {customer && (
        <Link to="/$countryCode/account/orders" params={{ countryCode }} className="inline-block mb-6 underline">
          Track my orders
        </Link>
      )}
      {!isLoading && !customer && (
        <p className="mb-6 text-sm">
          Guest checkout does not create a login.{" "}
          <Link to="/$countryCode/account" params={{ countryCode }} search={{ mode: "register" }} className="underline">
            Create an account
          </Link>{" "}
          or <Link to="/$countryCode/account" params={{ countryCode }} className="underline">sign in</Link>.
        </p>
      )}
      <OrderDetails order={order} />
    </div>
  )
}

export default OrderConfirmation
