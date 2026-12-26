import { createFileRoute, Link } from "@tanstack/react-router"
import { useCustomer } from "@/lib/hooks/use-customer"
import { CustomerOrders } from "@/components/customer-orders"
import { Auth } from "@/pages/auth"

export const Route = createFileRoute("/$countryCode/account/orders/")({
  component: OrdersPage,
})

function OrdersPage() {
  const { data: customer, isLoading: customerLoading } = useCustomer()
  const { countryCode } = Route.useParams()

  if (customerLoading) {
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-md mx-auto">
          <p>Loading...</p>
        </div>
      </div>
    )
  }

  if (!customer) {
    return <Auth />
  }

  return (
    <div className="container mx-auto px-4 py-12 pt-40">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">My Orders</h1>
          <Link
            to="/$countryCode/account"
            params={{ countryCode }}
            className="text-neutral-600 hover:text-neutral-900 text-sm mt-2 inline-block"
          >
            Back to Account
          </Link>
        </div>

        <div>
          <CustomerOrders countryCode={countryCode} />
        </div>
      </div>
    </div>
  )
}
