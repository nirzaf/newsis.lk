import type { FieldEvent, QueueRow, State } from './contracts'
import { requireRule } from './engine'

export type Registration = {
  invoiceChanges?: boolean
  bankDirectory?: unknown
  status: string
  readOnly?: boolean
  offlinePermit?: string
  offlineHours?: number
  approvedIds?: string[]
  pendingIds?: string[]
  recovery?: boolean
  openSession?: string | null
  transferRevision?: string
}
export type RecoveryState = State & {
  pendingRecovery?: boolean
  workWindow?: { at: number; hours: number; permit: string }
}

export function requireWindow(state: RecoveryState, lastSync?: number, now = Date.now()) {
  const start = state.workWindow?.at ?? lastSync ?? state.downloadedAt
  const hours = Math.min(state.policy?.offlineHours ?? 12, state.workWindow?.hours ?? 12, 12)
  requireRule(
    !!start && now >= start && now - start < hours * 3600000,
    'Offline permission expired. Reconnect and sync to continue. Pending records are safe.',
  )
}
export function markOffline(state: RecoveryState, event: FieldEvent) {
  const value =
    event.type === 'payment'
      ? event.payload.amount
      : event.type === 'sale' || event.type === 'order'
        ? event.payload.total
        : 0
  const limit = state.policy?.offlineTransactionLimit ?? 0
  requireRule(!limit || value <= limit, 'Offline transaction limit exceeded. Connect to continue.')
  if (state.workWindow) Object.assign(event, { offline: true, offlinePermit: state.workWindow.permit })
}

// Strip capture evidence only from acknowledged records. Never redact financial proof or pending uploads.
export function expireEvidence(state: RecoveryState, queue: QueueRow[], now = Date.now()): RecoveryState {
  if (state.policy?.legalHold) return state
  const cutoff = now - (state.policy?.retentionDays ?? 90) * 86400000
  const synced = new Set(queue.filter((q) => q.status === 'Synced').map((q) => q.id))
  let changed = false
  const expiredCustomers = new Set<string>()
  const events = state.events.map((event) => {
    if (!synced.has(event.id)) return event
    const expired = Date.parse(event.createdAt) <= cutoff
    const keys = event.type === 'customer' ? ['nic', 'brNumber'] : []
    if (expired) {
      keys.push('latitude', 'longitude', 'accuracy', 'location', 'gps')
      if (['checkin', 'checkout', 'customer'].includes(event.type)) keys.push('photo', 'qrProof')
      if (event.type === 'customer') expiredCustomers.add(event.id)
    }
    if (!(expired && event.location) && !('offlinePermit' in event) && !keys.some((k) => k in event.payload))
      return event
    const payload: Record<string, unknown> = { ...event.payload }
    for (const key of keys) delete payload[key]
    const stored = { ...event, payload } as Record<string, unknown>
    if (expired) delete stored.location
    delete stored.offlinePermit
    changed = true
    return stored as FieldEvent
  })
  const customers = expiredCustomers.size
    ? state.customers.map((shop) => {
        if (!expiredCustomers.has(shop.id) || (shop.latitude == null && shop.longitude == null)) return shop
        const clean = { ...shop }
        delete clean.longitude
        delete clean.latitude
        changed = true
        return clean
      })
    : state.customers
  return changed ? { ...state, events, customers } : state
}

// Server downloads are private mutable copies. Preserve the IDs used in local
// receipts, payment allocations and returns after route refresh and recovery.
export function restoreAliases(updated: State, current: State, queue: QueueRow[]) {
  const references = new Map(queue.map((row) => [row.id, row.reference]))
  const aliases = (ids: string[]) => new Map(ids.map((id) => [references.get(id) ?? id, id]))
  const customers = aliases([
    ...current.customers.map((c) => c.id),
    ...current.events.filter((e) => e.type === 'customer' && !('request' in e.payload)).map((e) => e.id),
  ])
  const invoices = aliases([
    ...current.invoices.map((i) => i.id),
    ...current.events.filter((e) => e.type === 'sale').map((e) => e.id),
  ])
  for (const credit of updated.policy?.returnCredits ?? [])
    credit.customerId = customers.get(credit.customerId) ?? credit.customerId
  for (const request of updated.policy?.pendingReturns ?? []) {
    request.customerId = customers.get(request.customerId) ?? request.customerId
    request.invoiceId = invoices.get(request.invoiceId) ?? request.invoiceId
  }
  for (const product of updated.products) {
    if (product.customerPrices)
      product.customerPrices = Object.fromEntries(
        Object.entries(product.customerPrices).map(([id, price]) => [customers.get(id) ?? id, price]),
      )
  }
  for (const shop of updated.customers) shop.id = customers.get(shop.id) ?? shop.id
  for (const invoice of updated.invoices) {
    invoice.customerId = customers.get(invoice.customerId) ?? invoice.customerId
    invoice.id = invoices.get(invoice.id) ?? invoice.id
  }
}
