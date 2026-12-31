import type { FieldEvent, Payloads } from './contracts'

export function validAllocations(payment: Payloads['payment']) {
  return Array.isArray(payment.allocations) && payment.allocations.every(a =>
    typeof a?.invoiceId === 'string' && a.invoiceId && Number.isSafeInteger(a.amount) && a.amount > 0)
}

// Rebuild from the unsynced queue on each pass. A stop shares a visit anchor and
// chronological departure time. Multi-invoice collections link every allocation.
export function references(event: FieldEvent): (string | undefined)[] {
  switch (event.type) {
    case 'customer':
      return 'request' in event.payload && event.payload.request === 'customer_change'
        ? [event.payload.target] : []
    case 'payment':
      return Array.isArray(event.payload.allocations) ? event.payload.allocations.map(a => a?.invoiceId) : []
    case 'return':
      return [event.payload.invoiceId]
    case 'order':
      return [event.payload.targetId, event.payload.replaces, event.payload.discountApproval, event.payload.creditApproval]
    case 'sale':
      return [event.payload.discountApproval, event.payload.creditApproval, event.payload.returnCredit?.note]
    default:
      return []
  }
}

// Keep in step with InvoiceHolds.kt. Never mutate an immutable event to skip a dependency.
export class InvoiceHolds {
  private session?: string
  private readonly held = new Set<string>()
  private readonly registrations = new Set<string>()

  hold(event: FieldEvent, damaged = false) {
    if (damaged && 'customerId' in event.payload && event.payload.customerId)
      this.registrations.add(event.payload.customerId)
    this.session = event.sessionId
    this.held.add(event.id)
    if (event.type === 'customer' && !('request' in event.payload)) this.registrations.add(event.id)
    if (event.stopId) this.held.add(event.stopId)
    for (const ref of references(event)) if (ref) this.held.add(ref)
  }

  next(event: FieldEvent) {
    if (!this.held.size) return 'ready'
    if (!this.session || event.sessionId !== this.session ||
        !['sale', 'order', 'payment', 'return', 'visit', 'customer', 'load', 'transfer', 'bottle_transfer'].includes(event.type))
      return 'stop'
    // Only a missing registration blocks the whole outlet. A held invoice
    // must still allow a later, independent visit by the same customer.
    const buyer = 'customerId' in event.payload && event.payload.customerId
    if ((buyer && this.registrations.has(buyer)) ||
        // A restored dependent may precede the stop anchor. Let the anchor
        // itself run while holding all other work that refers to it.
        [event.stopId === event.id ? undefined : event.stopId, ...references(event)].some((ref) => ref && this.held.has(ref))) {
      this.hold(event)
      return 'wait'
    }
    return 'ready'
  }
}
