import { createFileRoute } from "@tanstack/react-router"
import Returns from "@/pages/returns"

export const Route = createFileRoute("/$countryCode/returns")({
  head: () => ({
    meta: [
      { title: "Return & Refund Policy | Newsis" },
      { name: "description", content: "How to return unopened products within 7 days, report a problem, cancel an order or request a refund from Newsis." },
    ],
  }),
  component: Returns,
})
