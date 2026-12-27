import type { OrderDetailDTO } from "@medusajs/framework/types"
import { render, type Row } from "./email-layout"

const account = "https://newsis.lk/lk/account"
const admin = "https://admin.newsis.lk/app"

export function dateInColombo(value?: Date | string) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return ""
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value)) + " (Sri Lanka)"
}

function short(value?: string | null, limit = 80) {
  const text = value?.replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").trim() || ""
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text
}

export function welcome(firstName?: string) {
  return render({
    subject: "Welcome to Newsis", section: "My account", title: "Welcome to NEWSIS",
    greeting: firstName?.trim() ? `Hello ${short(firstName, 32)},` : undefined,
    intro: "Your account is ready. Sign in to review orders, save delivery addresses and update your contact details.",
    next: "Check your delivery details before your first order. If you didn’t create this account, contact our team.",
    action: { label: "Open my account", url: account },
  })
}

export function verification(code: string, expires?: string) {
  const expiry = dateInColombo(expires)
  return render({
    subject: "Newsis email verification", section: "Account security", title: "Verify your email",
    intro: "Enter this code on the screen where you requested it. Keep it private, even if someone asks you to share it.",
    code, facts: expiry ? [["Expires", expiry]] : [],
    next: "If the code expires, request a new one. If you didn’t request a code, ignore this email.",
  })
}

export function reset(token: string, staff: boolean) {
  const url = (staff ? admin + "/reset-password?token=" : account + "#reset=") + encodeURIComponent(token)
  return render({
    subject: staff ? "Reset your Newsis admin password" : "Reset your Newsis password",
    section: staff ? "Commerce admin" : "Account security", title: "Choose a new password",
    intro: `We received a request to reset the password for your ${staff ? "NEWSIS Commerce admin" : "NEWSIS shopping"} account. Use the private link below to choose a new password.`,
    next: "Use only the most recent reset email. If you didn’t request this, ignore this email. Your password stays the same.",
    action: { url, label: "Reset password", fallback: true },
  })
}

export function invitation(token: string, expires: Date | undefined, resent: boolean) {
  const expiry = dateInColombo(expires)
  return render({
    subject: resent ? "Your new Newsis team invitation" : "Newsis team invitation",
    section: "Commerce admin", title: "Join the NEWSIS team",
    intro: "You’ve been invited to manage the NEWSIS store in QTS Commerce. Accept with the email address that received this invitation.",
    facts: expiry ? [["Accept by", expiry]] : [],
    next: (resent ? "Use this latest invitation. " : "") + "Keep the link private. If you weren’t expecting it, check with your administrator first.",
    action: { label: "Accept invitation", url: admin + "/invite?token=" + encodeURIComponent(token), fallback: true },
  })
}

export const orderMessages: Record<string, [title: string, intro: string, next: string]> = {
  "order.placed": ["Order received", "Thank you for shopping with NEWSIS. We’ve received your order.",
    "Check the items and delivery details below. If anything needs changing, contact us before dispatch."],
  "order.canceled": ["Order cancelled", "Your order has been cancelled.",
    "If you’ve already paid, look for a separate refund confirmation. Contact us if you didn’t request this cancellation."],
  "order.completed": ["Order complete", "Your order is now complete. Thank you for choosing NEWSIS.",
    "Keep this summary for your records. If you need help with an item, include your order number when you contact us."],
  "order.fulfillment_created": ["Preparing your order", "We’re preparing items from your order for dispatch.",
    "This is a packing update. Look for shipment details once your parcel is on its way."],
  "order.fulfillment_canceled": ["Packing cancelled", "We’ve cancelled a packing request for this order. This update applies to that shipment only.",
    "Please contact us to check whether a replacement shipment is needed."],
  "order.return_requested": ["Return requested", "We’ve received your return request. It’s awaiting review.",
    "Keep the items and packaging together. Please wait for return instructions before sending anything back."],
  "order.return_received": ["Return received", "We’ve received returned items from this order.",
    "Any refund will be confirmed separately. Keep your return receipt until the review is complete."],
  "order.claim_created": ["Claim opened", "We’ve opened a claim for this order.",
    "Keep the affected item, packaging and any photos until the claim is resolved. Include your order number in follow-ups."],
  "order.exchange_created": ["Exchange recorded", "We’ve recorded an exchange for this order.",
    "Keep the original items together and wait for exchange instructions. Replacement dispatch will be confirmed separately."],
  "order.transfer_requested": ["Order transfer requested", "Someone requested a change to the account linked to this order.",
    "If you didn’t request this transfer, contact NEWSIS immediately. Never share a password or verification code."],
  "order-edit.requested": ["Order change requested", "A change has been requested. The summary shows the current order before any pending changes.",
    "Contact us if you don’t recognise this request or need to check the proposed changes."],
  "order-edit.confirmed": ["Order updated", "The requested changes have been confirmed. The summary reflects your updated order.",
    "Check the updated quantities and total. Contact us if anything looks wrong."],
  "order-edit.canceled": ["Order change cancelled", "The requested edit was cancelled without being applied. This action did not cancel your order.",
    "No action is needed if the current order is correct. If you still need a change, contact us with your order number."],
  "shipment.created": ["Order dispatched", "A shipment from your order is on its way.",
    "Your order may arrive in separate parcels. Keep the tracking reference if one is shown."],
  "delivery.created": ["Delivery confirmed", "A shipment from this order was marked as delivered.",
    "If you haven’t received it, check with others at the delivery address and contact us with your order number."],
  "payment.captured": ["Payment received", "Thank you. We’ve received a payment towards your order.",
    "Keep this confirmation for your records. A partial payment may leave a balance due."],
  "payment.refunded": ["Refund issued", "We’ve issued a refund against your order.",
    "Processing time depends on your payment provider. Keep this confirmation if you need to follow up."],
}

const statuses: Record<string, string> = {
  pending: "Pending", completed: "Complete", canceled: "Cancelled", requires_action: "Action needed",
  not_paid: "Unpaid", awaiting: "Awaiting payment", authorized: "Authorised", captured: "Paid",
  partially_authorized: "Partly authorised", partially_captured: "Partly paid",
  refunded: "Refunded", partially_refunded: "Partly refunded",
  not_fulfilled: "Awaiting packing", fulfilled: "Packed", partially_fulfilled: "Partly packed",
  shipped: "Dispatched", partially_shipped: "Partly dispatched", delivered: "Delivered",
  partially_delivered: "Partly delivered",
}

export function amount(value: unknown, currency: string) {
  if (value == null || !String(value).trim() || !Number.isFinite(Number(value)) || !/^[a-z]{3}$/i.test(currency)) return ""
  // Medusa amounts are in major currency units.
  return currency.toUpperCase() + " " + Number(value).toLocaleString("en-US", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })
}

const changes = new Map([
  ["ITEM_ADD", "Item addition"], ["ITEM_REMOVE", "Item removal"], ["ITEM_UPDATE", "Item update"],
  ["SHIPPING_ADD", "Delivery"], ["SHIPPING_REMOVE", "Delivery"], ["SHIPPING_UPDATE", "Delivery"],
  ["PROMOTION_ADD", "Promotion"], ["PROMOTION_REMOVE", "Promotion"],
])

export type OrderEmailData = OrderDetailDTO & {
  customer?: { id: string; email?: string; has_account?: boolean }
  no_notification?: boolean
}

export type Edit = { action?: string; details?: { reference_id?: string; quantity?: number } }

export function orderEmail(name: string, order: OrderEmailData, extra: Row[], actions?: Edit[], parcel?: string) {
  const [title, intro, next] = orderMessages[name]
  const section = `Order #${order.display_id}`
  const support = "mailto:info@newsis.lk?subject=" + encodeURIComponent("NEWSIS " + section)
  const owner = order.customer
  const registered = owner?.has_account && owner.id === order.customer_id &&
    owner.email?.toLowerCase() === order.email?.toLowerCase()
  const money = (value: unknown) => amount(value, order.currency_code)
  const facts: Row[] = [...extra]
  const items: Row[] = []
  const totals: Row[] = []
  if (name.startsWith("order-edit.")) {
    // Only use recognised actions and match item names against this order, never action notes.
    const labels = new Set<string>()
    const updates: Row[] = []
    for (const edit of actions || []) {
      const label = changes.get(edit?.action || "")
      if (label) labels.add(label)
      if (edit?.action !== "ITEM_UPDATE" || !edit.details?.reference_id || updates.length >= 3) continue
      const item = order.items?.find(line => line.id === edit.details?.reference_id)
      const qty = edit.details.quantity
      if (item && typeof qty === "number" && Number.isSafeInteger(qty) && qty >= 0) {
        const heading = name === "order-edit.confirmed" ? "Confirmed quantity" : "Requested quantity"
        updates.push([heading, `${qty} × ${short(item.product_title || item.title, 48)}`])
      }
    }
    if (labels.size) facts.push(["Change type", [...labels].join(", ")])
    facts.push(...updates)
  }
  if (parcel) {
    // A package may contain just a subset of the order. Fulfilment units can differ
    // from sales units, so use the matched order titles without inventing quantities.
    const packageItems = order.fulfillments?.find(f => f.id === parcel)?.items || []
    const ids = new Set(packageItems.map(item => item.line_item_id))
    const included = order.items?.filter(item => ids.has(item.id)) || []
    if (included.length && included.length < (order.items?.length || 0)) {
      const names = included.slice(0, 3).map(item => short(item.product_title || item.title, 42))
      facts.push(["In this shipment", names.join(", ") + (included.length > 3 ? "…" : "")])
    }
  }
  const date = dateInColombo(order.created_at)
  if (date) facts.push(["Ordered", date])
  if (statuses[order.status]) facts.push(["Order status", statuses[order.status]])
  // Transfer requests are security notices. Omit shopping and delivery information.
  let more = ""
  if (name !== "order.transfer_requested") {
    if (statuses[order.payment_status]) facts.push(["Payment", statuses[order.payment_status]])
    if (order.status !== "canceled" && statuses[order.fulfillment_status]) {
      facts.push(["Fulfilment", statuses[order.fulfillment_status]])
    }
    const method = short(order.shipping_methods?.[0]?.name, 48)
    const city = short(order.shipping_address?.city, 48)
    if (method || city) facts.push(["Delivery", [method, city].filter(Boolean).join(" · ")])

    // Keep even very large orders small enough for inbox previews. Totals cover all lines.
    const lines = order.items || []
    for (const item of lines.slice(0, 12)) {
      const product = short(item.product_title || item.title) || "Item"
      const variant = short(item.variant_title, 42)
      const label = variant && !/^(default|default variant|default title)$/i.test(variant) && variant !== product
        ? `${product} · ${variant}` : product
      const qty = Number(item.quantity)
      const price = money(item.total)
      items.push([Number.isFinite(qty) && qty > 0 ? `${qty} × ${label}` : label, price || "—"])
    }
    if (lines.length > items.length) more = `${lines.length - items.length} more order lines. Totals include all items.`
    if (money(order.total)) {
      if (money(order.item_total)) totals.push(["Items", money(order.item_total)])
      if (money(order.shipping_total) && (method || Number(order.shipping_total) > 0)) {
        totals.push(["Shipping", Number(order.shipping_total) === 0 ? "Free" : money(order.shipping_total)])
      }
      if (Number(order.discount_total) > 0) totals.push(["Savings included", money(order.discount_total)])
      if (Number(order.tax_total) > 0) totals.push(["Tax included", money(order.tax_total)])
      totals.push(["Order total", money(order.total)])
    }
  }
  return render({
    subject: `Newsis #${order.display_id} · ${title}`, section, title, intro, next, facts, items, more, totals, support,
    action: registered
      ? { label: "View order", url: account + "/orders/" + encodeURIComponent(order.id) }
      : { label: "Contact NEWSIS", url: support },
  })
}
