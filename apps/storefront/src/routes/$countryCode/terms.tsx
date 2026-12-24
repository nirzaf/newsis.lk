import { createFileRoute } from "@tanstack/react-router"
import Terms from "@/pages/terms"

export const Route = createFileRoute("/$countryCode/terms")({
  head: () => ({
    meta: [
      { title: "Business Terms & Conditions | Newsis" },
      { name: "description", content: "Read the terms for shopping on newsis.lk, including prices, payments, delivery, cancellations and disputes." },
    ],
  }),
  component: Terms,
})
