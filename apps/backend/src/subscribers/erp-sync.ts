import type { SubscriberConfig } from "@medusajs/framework"

export const config: SubscriberConfig = {
  event: [
    "customer.created", "customer.updated", "order.placed", "order.updated",
    "order.canceled", "order.completed", "order.fulfillment_created", "order.fulfillment_canceled",
    "fulfillment.created", "fulfillment.canceled", "payment.captured",
    "payment.refunded", "order.return_requested", "order.return_received",
    "return.received", "return.canceled",
  ],
}

// A wake-up contains no business data. The worker reads authoritative snapshots.
// A temporary outage must not cause a checkout failure or repeat a payment.
export default async function wakeCommerceSync() {
  try {
    const response = await fetch("http://qts-sync-bridge-1:3100/orders-changed", {
      method: "POST", signal: AbortSignal.timeout(2000), redirect: "error",
    })
    if (!response.ok) throw new Error("Wake-up rejected")
  } catch {
    console.warn("QTS sync wake-up unavailable. Scheduled reconciliation will retry.")
  }
}
