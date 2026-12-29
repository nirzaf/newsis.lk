import type { FieldEvent } from './contracts'

// Rebuild from the unsynced queue on each pass. A stop shares a visit anchor and
// chronological departure time. Multi-invoice collections link every allocation.
function references(event: FieldEvent) {
  switch (event.type) {
    case 'payment':
      return event.payload.allocations.map((a) => a.invoiceId)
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

  hold(event: FieldEvent) {
    this.session = event.sessionId
    this.held.add(event.id)
    if (event.stopId) this.held.add(event.stopId)
    for (const ref of references(event)) if (ref) this.held.add(ref)
  }

  next(event: FieldEvent) {
    if (!this.held.size) return 'ready'
    if (!this.session || event.sessionId !== this.session ||
        !['sale', 'order', 'payment', 'return', 'visit', 'customer', 'load', 'transfer'].includes(event.type))
      return 'stop'
    if ([event.stopId, ...references(event)].some((ref) => ref && this.held.has(ref))) {
      this.hold(event)
      return 'wait'
    }
    return 'ready'
  }
}
