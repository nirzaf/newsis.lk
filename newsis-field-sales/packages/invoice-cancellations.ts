import { z } from 'zod'
import type { QueueRow, State } from './contracts'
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
  const result = changes.parse(raw)
  if (result.user !== state.user || result.route !== state.route || result.warehouse !== state.warehouse)
    return state
  if (!result.cancelled.length) return state
  const cancelled = new Map(result.cancelled.map((row) => [row.reference, row.customerId]))
  const rows = new Map(queue.map((row) => [row.id, row]))
  const sales = new Set(state.cancelledSales)
  const customers = new Map(state.customers.map((c) => [c.id, c]))
  const affected = new Set<string>()
  const invoices = state.invoices.filter((invoice) => {
    const row = rows.get(invoice.id)
    const reference = row ? (row.status === 'Synced' ? row.reference : undefined) : invoice.id
    const buyer = customers.get(invoice.customerId)
    if (!buyer || !reference || cancelled.get(reference) !== (rows.get(buyer.id)?.reference ?? buyer.id))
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
  if (!affected.size) return state
  const today = businessDay()
  const overdue = new Set(invoices.filter((i) =>
    i.dueDate && i.dueDate < today && (i.serverDue ?? balance(i)) > 0,
  ).map((i) => i.customerId))
  return {
    ...state, invoices, cancelledSales: [...sales],
    customers: state.customers.map((c) => affected.has(c.id)
      ? { ...customers.get(c.id)!, overdue: overdue.has(c.id) } : c),
  }
}
