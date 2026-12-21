import { useQuery } from "@tanstack/react-query"
import { sdk } from "@/lib/utils/sdk"

import {useCustomer} from "./use-customer"

export const useCustomerOrders = () => {
  const {data:customer}=useCustomer()
  return useQuery({
    queryKey: ["customer", "orders",customer?.id],
    enabled: !!customer,
    queryFn: async () => {
      const { orders } = await sdk.store.order.list()
      return orders
    },
    retry: false,
  })
}
