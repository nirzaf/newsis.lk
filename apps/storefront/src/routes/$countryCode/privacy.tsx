import { createFileRoute } from "@tanstack/react-router"
import Privacy from "@/pages/privacy"

export const Route = createFileRoute("/$countryCode/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | Newsis" },
      { name: "description", content: "How Newsis handles personal information, orders, payments and cookies, and how to exercise your privacy choices." },
    ],
  }),
  component: Privacy,
})
