import type { FieldEvent, QueueRow, State } from './contracts'
import { confirmedReference } from './confirmation'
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
  const window = state.workWindow
  const start = window ? window.at : lastSync ?? state.downloadedAt
  const hours = Math.min(state.policy?.offlineHours ?? 12, window ? window.hours : 12, 12)
  const previous = state.events.at(-1)
  // A clock rollback inside an otherwise valid permit must not extend it.
  // A newly issued permit starts an independent window after the clock is fixed.
  const samePermit = window && previous && 'offlinePermit' in previous && previous.offlinePermit === window.permit
  requireRule(
    (!window || (typeof window.permit === 'string' && !!window.permit.trim() && window.permit.length <= 2048 &&
      Number.isInteger(window.hours) && window.hours > 0 && window.hours <= 12)) &&
      !!start && Number.isSafeInteger(start) && Number.isSafeInteger(now) && now >= start &&
      now - start < hours * 3600000 && (!samePermit || now >= Date.parse(previous.createdAt)),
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
  const synced = new Set(queue.filter(confirmedReference).map((q) => q.id))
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
  requireRule(updated.user === current.user && updated.deviceId === current.deviceId,
    'Recovery account or device changed. Sign in again.')
  const references = new Map(queue.map((row) => [row.id, confirmedReference(row)]))
  requireRule(references.size === queue.length, 'Duplicate recovery record. Contact support.')
  const aliases = (ids: string[]) => {
    const result = new Map<string, string>()
    for (const id of ids) {
      const ref = references.get(id)
      if (!ref) continue
      requireRule(!result.has(ref) || result.get(ref) === id, 'Duplicate recovery reference. Contact support.')
      result.set(ref, id)
    }
    return result
  }
  const knownBuyers = new Set(current.customers.map(c => c.id))
  for (const event of current.events)
    if (event.type === 'customer' && event.payload && !('request' in event.payload)) knownBuyers.add(event.id)
  const customers = aliases([...knownBuyers])
  const buyers = new Map(current.invoices.map(i => [i.id, i.customerId]))
  for (const event of current.events)
    if (event.type === 'sale' && event.payload?.customerId) buyers.set(event.id, event.payload.customerId)
  const invoices = aliases([...buyers.keys()])
  const cancelled = new Set(current.cancelledSales)
  for (const invoice of updated.invoices) {
    const id = invoices.get(invoice.id)
    if (!id) continue
    const buyer = buyers.get(id)
    requireRule(!cancelled.has(id), 'A cancelled invoice reappeared in route data. Refresh again.')
    // A replacement only receives pending events. When the old registration
    // receipt stayed on the original device, retain both official ERP IDs.
    if (buyer && !knownBuyers.has(buyer) && buyer !== invoice.customerId) {
      invoices.delete(invoice.id)
      continue
    }
    requireRule(buyer && (references.get(buyer) ?? buyer) === invoice.customerId,
      'Invoice customer changed. Keep the original record and contact support.')
  }
  for (const credit of updated.policy?.returnCredits ?? [])
    credit.customerId = customers.get(credit.customerId) ?? credit.customerId
  // History displays the official invoice number, but looks up the buyer locally.
  for (const row of updated.policy?.returnHistory ?? [])
    row.customerId = customers.get(row.customerId) ?? row.customerId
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
