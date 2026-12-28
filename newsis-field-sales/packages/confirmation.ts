import { paymentTotals } from './payments'
import type { State, QueueRow } from './contracts'

// The operational balance accounts for queued cash so it cannot be allocated twice.
// A pending adjustment must never be presented as confirmed, including on reprints.
export function projectedInvoices(state: State, queue: QueueRow[]) {
  const pending = new Set(queue.filter((q) => q.status !== 'Synced' || !q.reference).map((q) => q.id))
  const ids = new Set<string>()
  for (const e of state.events) {
    if (!pending.has(e.id)) continue
    if (e.type === 'sale') ids.add(e.id)
    if (e.type === 'return') ids.add(e.payload.invoiceId)
    if (e.type === 'payment' && paymentTotals(e.payload).cash > 0)
      for (const a of e.payload.allocations) ids.add(a.invoiceId)
  }
  return ids
}

// A rejected legacy order has no stock, cash or balance effect. Keep its
// original event and queue row for review, even when refreshing route data.
export function canRefreshRoute(state: State, queue: QueueRow[]) {
  return queue.every((row) => {
    if (row.status === 'Synced') return true
    if (row.status !== 'Failed' && row.status !== 'Conflict') return false
    const event = state.events.find((e) => e.id === row.id)
    return event?.type === 'order' && event.payload.special === true && !event.payload.review
  })
}
