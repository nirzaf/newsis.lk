import { useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { useCustomer, useLogout } from "@/lib/hooks/use-customer"
import { CustomerOrders } from "@/components/customer-orders"
import { Auth, Recovery, useRecoveryToken } from "@/pages/auth"

export const Route = createFileRoute("/$countryCode/account/")({
  validateSearch: (search): { mode?: "register" } =>
    search.mode === "register" ? { mode: "register" } : {},
  component: AccountPage,
})

function AccountPage() {
  const { mode } = Route.useSearch()
  const [recover, setRecover] = useState(false)
  const token = useRecoveryToken()
  const logout = useLogout()
  const { data: customer, isLoading: customerLoading } = useCustomer()
  const { countryCode } = Route.useParams()

  if (token) return <Recovery token={token} onBack={() => location.reload()} />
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
    return <Auth register={mode === "register"} />
  }

  if (recover) {
    return <Recovery initialEmail={customer.email} onBack={() => setRecover(false)} />
  }

  return (
    <div className="container mx-auto px-4 py-12 pt-40">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">My Account</h1>
        </div>

        <div className="mb-8 p-6 bg-neutral-50 rounded-lg">
          <h2 className="text-xl font-semibold mb-4">Account Details</h2>
          <div className="space-y-2 break-words">
            <p>
              <span className="font-medium">Name:</span> {customer.first_name}{" "}
              {customer.last_name}
            </p>
            <p>
              <span className="font-medium">Email:</span> {customer.email}
            </p>
            <div className="flex flex-wrap gap-x-6">
              <button type="button" className="underline py-3" onClick={() => setRecover(true)}>
                Reset password
              </button>
              <button
                type="button"
                className="underline py-3"
                disabled={logout.isPending}
                onClick={() => logout.mutate(undefined, {
                  onSuccess: () => window.location.replace("/" + countryCode + "/account"),
                })}
              >
                Sign out
              </button>
            </div>
            {logout.isError && <p role="alert">Couldn’t sign out. Please try again.</p>}
          </div>
        </div>

        <div>
          <h2 className="text-xl font-semibold mb-4">Order History</h2>
          <CustomerOrders countryCode={countryCode} />
        </div>
      </div>
    </div>
  )
}
