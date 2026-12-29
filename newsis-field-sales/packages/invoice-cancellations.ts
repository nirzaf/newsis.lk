import { z } from 'zod'
import type { QueueRow, State } from './contracts'
import { confirmedReference } from './confirmation'
import { balance } from './engine'
import { businessDay } from './sale-rules'

const changes = z.object({
  user: z.string(),
  route: z.string(),
  warehouse: z.string(),
  cancelled: z.array(z.object({ reference: z.string().min(1), customerId: z.string().min(1) })),
})

// Apply only explicit ERP cancellations. Missing rows, pending UUIDs and provisional
// receipt numbers are never authority to remove an invoice or adjust vehicle stock.
export function reconcileCancellations<T extends State>(state: T, queue: QueueRow[], raw: unknown): T {
  if (state.readOnly) return state
  const parsed = changes.safeParse(raw)
  if (!parsed.success) throw new Error('Invoice cancellation data is incomplete. Reconnect and sync.')
  const result = parsed.data
  if (result.user !== state.user || result.route !== state.route || result.warehouse !== state.warehouse)
    return state
  if (!result.cancelled.length) return state
  const cancelled = new Map<string, string>()
  for (const { reference, customerId } of result.cancelled) {
    if (cancelled.has(reference) && cancelled.get(reference) !== customerId)
      throw new Error('Conflicting invoice cancellation details. Contact your supervisor.')
    cancelled.set(reference, customerId)
  }
  const rows = new Map(queue.map((row) => [row.id, row]))
  if (rows.size !== queue.length) throw new Error('Duplicate local records. Contact support before reconciling.')
  const buyerReference = (id: string) => rows.has(id) ? confirmedReference(rows.get(id)) : id
  const sales = new Set(state.cancelledSales)
  const localSales = new Set<string>()
  // A closed-shift download uses ERP names directly. Keep the original UUID
  // excluded from local reports even when it is no longer the invoice ID.
  for (const event of state.events) {
    if (event.type !== 'sale') continue
    localSales.add(event.id)
    const reference = confirmedReference(rows.get(event.id))
    if (!reference || !cancelled.has(reference) || !event.payload?.customerId) continue
    if (cancelled.get(reference) === buyerReference(event.payload.customerId))
      sales.add(event.id)
  }
  const customers = new Map(state.customers.map((c) => [c.id, c]))
  const affected = new Set<string>()
  const invoices = state.invoices.filter((invoice) => {
    const row = rows.get(invoice.id)
    const reference = row || localSales.has(invoice.id) ? confirmedReference(row) : invoice.id
    const buyer = customers.get(invoice.customerId)
    const buyerId = buyerReference(invoice.customerId)
    if (!buyer || !buyerId || !reference || cancelled.get(reference) !== buyerId)
      return true

    // Queued cash may have reduced the projected amount. A newly synced local
    // sale has no serverDue until the first full route download includes it.
    const customer = { ...buyer }
    customer.outstanding = Math.max(0, customer.outstanding - balance(invoice))
    if (customer.serverDue != null)
      customer.serverDue = Math.max(0, customer.serverDue - Math.max(0, invoice.serverDue ?? 0))
    for (const field of ['pendingCheque', 'pendingBank'] as const) {
      if (invoice[field]) customer[field] = Math.max(0, (customer[field] ?? 0) - invoice[field])
    }
    if (row) sales.add(row.id)
    affected.add(customer.id)
    customers.set(customer.id, customer)
    return false
  })
  if (!affected.size) return sales.size === (state.cancelledSales?.length ?? 0)
    ? state : { ...state, cancelledSales: [...sales] }
  const today = businessDay()
  const overdue = new Set(invoices.filter((i) =>
    i.dueDate && i.dueDate < today && (i.serverDue ?? balance(i)) > 0,
  ).map((i) => i.customerId))
  return {
    ...state, invoices, cancelledSales: [...sales],
    customers: state.customers.map((c) => {
      const updated = customers.get(c.id)
      return updated && affected.has(c.id) ? { ...updated, overdue: overdue.has(c.id) } : c
    }),
  }
}
