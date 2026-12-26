export const formatOrderId = (orderId: string): string => {
  return `#${orderId.padStart(6, "0")}`
}

// Medusa keeps order, payment and delivery progress independent. A manual
// authorization does not mean money was collected, nor does packing imply delivery.
type OrderState = {
  status?: string
  payment_status?: string
  fulfillment_status?: string
}

const deliveryLabels: Record<string, string> = {
  not_fulfilled: "Awaiting fulfilment",
  partially_fulfilled: "Partially prepared",
  fulfilled: "Preparing for dispatch",
  partially_shipped: "Partially dispatched",
  shipped: "Dispatched",
  partially_delivered: "Partially delivered",
  delivered: "Delivered",
  canceled: "Fulfilment cancelled",
}

const paymentLabels: Record<string, string> = {
  not_paid: "Unpaid",
  awaiting: "Awaiting payment",
  authorized: "Awaiting payment confirmation",
  partially_authorized: "Partially authorized",
  captured: "Paid",
  partially_captured: "Partially paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  canceled: "Cancelled",
  requires_action: "Action required",
}

export const deliveryStatus = (order: OrderState) =>
  order.status === "canceled" ? "Order cancelled" :
    deliveryLabels[order.fulfillment_status ?? ""] ?? "Delivery status unavailable"

export const paymentStatus = (order: OrderState) =>
  paymentLabels[order.payment_status ?? ""] ?? "Payment status unavailable"
