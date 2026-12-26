import { useQuery } from "@tanstack/react-query"
import { sdk } from "@/lib/utils/sdk"
import { useCustomer } from "@/lib/hooks/use-customer"

export const useCustomerOrders = () => {
  const { data: customer } = useCustomer()
  return useQuery({
    queryKey: ["customer", "orders", customer?.id],
    enabled: !!customer,
    queryFn: async () => {
      const { orders } = await sdk.store.order.list({
        fields: "+payment_status,+fulfillment_status",
        order: "-created_at",
      })
      return orders
    },
    retry: false,
  })
}
