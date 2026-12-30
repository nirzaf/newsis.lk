import type { State, QueueRow } from './contracts'

export function validReference(ref: unknown): ref is string {
  return typeof ref === 'string' && !!ref && ref.length <= 140 && ref.trim() === ref &&
    ref.toLowerCase() !== 'null' && !/[<>]/.test(ref) && !Array.from(ref).some(c => c.charCodeAt(0) < 32)
}

export function confirmedReference(row?: QueueRow) {
  return row?.status === 'Synced' && validReference(row.reference) ? row.reference : undefined
}

// Queued cash and non-cash holds both change the available balance.
// A pending adjustment must never be presented as confirmed, including on reprints.
export function projectedInvoices(state: State, queue: QueueRow[]) {
  const receipts = new Map<string, string | undefined>()
  for (const row of queue)
    receipts.set(row.id, receipts.has(row.id) ? undefined : confirmedReference(row))
  const ids = new Set<string>()
  for (const e of state.events) {
    if (receipts.get(e.id)) continue
    if (e.type === 'sale') ids.add(e.id)
    if (e.type === 'return' && e.payload?.invoiceId) ids.add(e.payload.invoiceId)
    if (e.type === 'payment' && Array.isArray(e.payload?.allocations))
      for (const a of e.payload.allocations) if (a?.invoiceId) ids.add(a.invoiceId)
  }
  return ids
}

// A rejected legacy order has no stock, cash or balance effect. Keep its
// original event and queue row for review, even when refreshing route data.
export function canRefreshRoute(state: State, queue: QueueRow[]) {
  const rows = new Set(queue.map(row => row.id))
  if (rows.size !== queue.length || state.events.some(event => !rows.has(event.id))) return false
  return queue.every((row) => {
    if (row.status === 'Synced') return !!confirmedReference(row)
    if (row.status !== 'Failed' && row.status !== 'Conflict') return false
    const event = state.events.find((e) => e.id === row.id)
    return event?.type === 'order' && event.payload.special === true && !event.payload.review
  })
}
