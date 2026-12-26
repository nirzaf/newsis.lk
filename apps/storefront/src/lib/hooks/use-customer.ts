import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { removeStoredCart } from "@/lib/utils/cart"
import { sdk } from "@/lib/utils/sdk"
import { queryKeys } from "@/lib/utils/query-keys"

export function useCustomer() {
  return useQuery({
    queryKey: queryKeys.customer.current(),
    queryFn: async () => {
      try {
        const token = localStorage.getItem("medusa_auth_token")

        if (!token) {
          return null
        }

        const { customer } = await sdk.store.customer.retrieve()
        return customer
      } catch {
        return null
      }
    },
    retry: false,
  })
}

export function useLogin() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      email,
      password,
    }: {
      email: string
      password: string
    }) => {
      const token = await sdk.auth.login("customer", "emailpass", {
        email: email.trim(),
        password,
      })

      // Small delay to ensure SDK has stored the token
      await new Promise(resolve => setTimeout(resolve, 100))

      const { customer } = await sdk.store.customer.retrieve(
        {},
        {
          Authorization: `Bearer ${token}`
        }
      )
      return customer
    },
    onSuccess: (customer) => {
      queryClient.setQueryData(queryKeys.customer.current(), customer)
      queryClient.invalidateQueries({ queryKey: ["customer", "orders"] })
    },
  })
}

export function useRegister() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      email,
      password,
      first_name,
      last_name,
    }: {
      email: string
      password: string
      first_name?: string
      last_name?: string
    }) => {
      // Keep the emailpass identity and the new customer record identical.
      email = email.trim().toLowerCase()
      let token: string
      try {
        token = await sdk.auth.register("customer", "emailpass", {
          email,
          password,
        })
      } catch (error: unknown) {
        const err = error as { statusText?: string; message?: string }
        if (
          err.statusText === "Unauthorized" &&
          err.message?.includes("already exists")
        ) {
          throw new Error(
            "An account with this email already exists. Please login instead.",
            { cause: error }
          )
        }
        throw error
      }

      const { customer } = await sdk.store.customer.create(
        {
          email,
          first_name,
          last_name,
        },
        {},
        {
          Authorization: `Bearer ${token}`,
        }
      )

      await sdk.auth.login("customer", "emailpass", {
        email,
        password,
      })

      return customer
    },
    onSuccess: (customer) => {
      queryClient.setQueryData(queryKeys.customer.current(), customer)
      queryClient.invalidateQueries({ queryKey: ["customer", "orders"] })
    },
  })
}

export function useLogout() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      await sdk.auth.logout()
    },
    onSuccess: () => {
      queryClient.setQueryData(queryKeys.customer.current(), null)
      // An open cart can contain addresses. Leave it on the server and
      // detach this browser so the next login cannot inherit it.
      removeStoredCart()
      queryClient.removeQueries({ queryKey: queryKeys.cart.all })
      queryClient.removeQueries({ queryKey: queryKeys.customer.orders() })
      queryClient.removeQueries({ queryKey: queryKeys.orders.all })
    },
  })
}
