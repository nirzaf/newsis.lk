// Keep the Admin order defaults (including payment evidence and addresses).
export const fields = "+currency_code,+is_draft_order,+payment_status,+fulfillment_status,*fulfillments,*fulfillments.items,+items.total,+items.subtotal,+items.discount_total,+items.tax_total"

type Address = {
  first_name?: string
  last_name?: string
  company?: string
  address_1?: string
  address_2?: string
  city?: string
  province?: string
  country_code?: string
  postal_code?: string
  phone?: string
  metadata?: { district?: string }
}

type Payment = {
  provider_id: string
  amount: number
  canceled_at?: string
  captures: { amount: number }[]
  refunds: { amount: number }[]
}

export type Order = {
  id: string
  display_id: number
  status: string
  created_at: string
  is_draft_order: boolean
  currency_code: string
  shipping_address?: Address
  billing_address?: Address
  total: number
  discount_total: number
  tax_total: number
  shipping_total: number
  credit_line_total: number
  payment_status: string
  payment_collections: {
    amount: number
    status: string
    currency_code: string
    payments: Payment[]
  }[]
  fulfillment_status: string
  fulfillments: {
    id: string
    created_at: string
    shipped_at?: string
    canceled_at?: string
    items: { line_item_id: string; quantity: number }[]
  }[]
  items: {
    id: string
    title: string
    variant_title?: string
    variant_sku?: string
    quantity: number
    unit_price: number
    total: number
    detail: { fulfilled_quantity: number }
  }[]
}

export type Kind = "label" | "challan" | "invoice"
export type Options = {
  kind: Kind
  sheet: boolean
  parcels: number
  dispatch: string
  shipment: string
  cod: boolean
}

export const dateLK = (value: string | Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Colombo" }).format(new Date(value))

export function cents(value: number) {
  if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) {
    throw Error("Check the order amounts before printing.")
  }
  return Math.round(value * 100)
}

export const money = (amount: number) => (amount / 100).toLocaleString("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})

export function payment(order: Order) {
  const collections = order.payment_collections
  const all = collections.flatMap(c => c.payments)
  const sum = (rows: { amount: number }[]) => rows.reduce((n, row) => n + cents(row.amount), 0)
  const captured = sum(all.flatMap(p => p.captures))
  const refunded = sum(all.flatMap(p => p.refunds))
  const total = cents(order.total)
  const payments = all.filter(p => !p.canceled_at)
  const active = collections.filter(c => c.status !== "canceled")
  const consistent = collections.every(c => c.currency_code === order.currency_code) &&
    !refunded && !cents(order.credit_line_total) && sum(active) === total
  const paid = consistent && total > 0 && captured === total && order.payment_status === "captured"
  const manual = consistent && !captured && total > 0 && order.payment_status === "authorized" &&
    payments.length === 1 && payments[0].provider_id === "pp_system_default" &&
    cents(payments[0].amount) === total
  return { total, captured, refunded, paid, manual }
}

const join = (parts: (string | undefined)[], separator = ", ") =>
  parts.map(p => typeof p === "string" ? p.trim().replace(/\s+/g, " ") : "").filter(Boolean).join(separator)

function contact(address: Address | undefined, invoice: boolean) {
  const a = address ?? {}
  const person = join([a.first_name, a.last_name], " ")
  const name = person || join([a.company])
  const phone = join([a.phone])
  if (!name || !a.address_1?.trim() || !a.city?.trim() || (!invoice && !phone)) {
    throw Error("Check the recipient name, street address, city and shipping phone in Order Details.")
  }
  const district = join([a.metadata?.district])
  const country = a.country_code?.toUpperCase()
  const addressLines = [
    join([person ? a.company : "", a.address_1, a.address_2]),
    join([a.city, district && district + " District", a.province]),
    join([a.postal_code, country === "LK" ? "Sri Lanka" : country]),
  ].filter(Boolean)
  return { name, addressLines, phone }
}

export function shipments(order: Order) {
  const active = order.fulfillments.filter(f => !f.canceled_at).sort((a, b) =>
    a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  const rows = active.map((f, i) => ({
    id: f.id, title: "Shipment " + (i + 1) + " · " + f.id.slice(-6),
    date: f.shipped_at ? dateLK(f.shipped_at) : "", items: f.items,
  }))
  if (order.items.some(i => i.quantity > i.detail.fulfilled_quantity)) {
    rows.push({ id: "remaining", title: rows.length ? "Remaining items" : "Items to pack", date: "", items: [] })
  }
  return rows
}

function lineItems(order: Order, options: Options) {
  const invoice = options.kind === "invoice"
  const selection = shipments(order).find(s => s.id === options.shipment)
  const quantities = new Map<string, number>()
  if (!invoice) {
    if (!selection) throw Error("Select a shipment to print its items.")
    for (const item of selection.items) {
      if (!order.items.some(i => i.id === item.line_item_id) || !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
        throw Error("Review the fulfilment items before printing.")
      }
      quantities.set(item.line_item_id, (quantities.get(item.line_item_id) ?? 0) + item.quantity)
    }
  }
  const lines = order.items.map(i => {
    const quantity = invoice ? i.quantity : selection?.id === "remaining" ?
      i.quantity - i.detail.fulfilled_quantity : quantities.get(i.id) ?? 0
    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > i.quantity) {
      throw Error("Review the order and shipment quantities.")
    }
    const variant = i.variant_title && !["Default variant", i.title].includes(i.variant_title) ? i.variant_title : ""
    return {
      name: join([i.variant_sku, i.title, variant], " · "), quantity,
      amount: invoice ? cents(i.total) : 0, unit: invoice ? cents(i.unit_price) : 0,
    }
  }).filter(i => i.quantity)
  if (!lines.length) throw Error("There are no items to print.")
  return lines
}

export function documentData(order: Order, options: Options) {
  if (!Number.isSafeInteger(order.display_id) || order.display_id < 1 || order.is_draft_order ||
      !["pending", "completed"].includes(order.status) || order.currency_code !== "lkr") {
    throw Error("Select a confirmed, active LKR website order.")
  }
  const invoice = options.kind === "invoice"
  const label = options.kind === "label"
  const recipient = contact(invoice ? order.billing_address ?? order.shipping_address : order.shipping_address, invoice)
  const number = String(order.display_id)
  const shipment = invoice ? undefined : shipments(order).find(s => s.id === options.shipment)
  const date = invoice ? dateLK(order.created_at) : shipment?.date || options.dispatch
  if (!invoice && (!shipment || !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
    throw Error("Select the shipment and dispatch date.")
  }
  const header = { number, recipient, date, shipment: shipment?.title }
  if (!invoice && ["refunded", "canceled"].includes(order.payment_status)) {
    throw Error("Review the cancelled or refunded payment before dispatch.")
  }
  if (label) {
    const { paid, manual, total } = payment(order)
    if (!paid && !manual) throw Error("Check payment captures and refunds before printing a shipping label.")
    const collect = shipments(order)[0].id === shipment?.id
    if (manual && collect && !options.cod) throw Error("Confirm cash collection before printing a COD label.")
    if (!Number.isInteger(options.parcels) || options.parcels < 1 || options.parcels > 4) {
      throw Error("Choose one to four parcels.")
    }
    return { ...header, kind: "label" as const, sheet: options.sheet, parcels: options.parcels,
      payments: Array.from({ length: options.parcels }, (_, i) =>
        paid ? "PAID" : collect && i === 0 ? "COD   LKR " + money(total) : "NO COLLECTION") }
  }
  const lines = lineItems(order, options)
  if (!invoice) return { ...header, kind: "challan" as const, lines }
  const { total, captured, refunded, paid } = payment(order)
  const shipping = cents(order.shipping_total)
  const discount = cents(order.discount_total)
  const tax = cents(order.tax_total)
  if (cents(order.credit_line_total) || lines.reduce((n, i) => n + i.amount, shipping) !== total) {
    throw Error("Order adjustments need review. Check totals with Accounts before printing.")
  }
  return { ...header, kind: "invoice" as const, lines, total, captured, refunded, paid, shipping, discount, tax }
}

export type PrintData = ReturnType<typeof documentData>
