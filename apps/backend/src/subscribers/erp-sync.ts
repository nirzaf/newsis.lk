import type { SubscriberConfig } from "@medusajs/framework"
import { begin, emit } from "../lib/telemetry"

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
  const span = begin()
  try {
    const response = await fetch("http://qts-sync-bridge-1:3100/orders-changed", {
      method: "POST", signal: AbortSignal.timeout(2000), redirect: "error",
      headers: span ? { traceparent: span.context } : {},
    })
    if (!response.ok) throw new Error("Wake-up rejected")
    emit("medusa", "subscriber", response.status, 0, span)
  } catch {
    emit("medusa", "subscriber", 503, 0, span)
    console.warn("QTS sync wake-up unavailable. Scheduled reconciliation will retry.")
  }
}
