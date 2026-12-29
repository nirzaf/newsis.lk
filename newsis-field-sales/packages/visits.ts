import type { FieldEvent, Kind, Payloads, State } from './contracts'

type Visit = Extract<FieldEvent, { type: 'visit' }> & { links: FieldEvent[] }

// A completed manual visit, another outlet or an hour of inactivity ends a stop.
// The first transaction UUID survives offline replay and queue compaction.
export function stopId(state: State, type: Kind, p: Payloads[Kind], id: string, now: string) {
  if (!('customerId' in p) || !['sale', 'order', 'payment', 'visit'].includes(type)) return
  if (type === 'order' && (('review' in p && p.review) || ('special' in p && p.special))) return
  if (type === 'visit' && !('outcome' in p && ['sale', 'collection'].includes(p.outcome))) return
  const previous = state.events.findLast(e => !!e.stopId || e.type === 'visit' || e.type === 'checkin')
  if (previous?.stopId && previous.type !== 'visit' && previous.deviceId === state.deviceId &&
      previous.sessionId === state.sessionId && previous.route === state.route &&
      'customerId' in previous.payload && previous.payload.customerId === p.customerId &&
      Date.parse(now) >= Date.parse(previous.createdAt) && Date.parse(now) - Date.parse(previous.createdAt) <= 3600000) return previous.stopId
  return type === 'visit' ? undefined : id
}

// Materialise from the durable outbox, never enqueue a second independent write.
export function visits(events: FieldEvent[]): Visit[] {
  const rows = new Map<string, Visit>()
  for (const event of events) {
    if (event.type !== 'visit' && !(event.stopId &&
        (event.type === 'sale' || event.type === 'payment' || event.type === 'order'))) continue
    const key = JSON.stringify([event.deviceId, event.sessionId, event.route, event.payload.customerId, event.stopId || event.id])
    const prior = rows.get(key)
    const links = prior?.links ?? []
    links.push(event)
    const outcome = prior?.payload.outcome === 'sale' || event.type === 'sale' || event.type === 'order'
      ? 'sale' : event.type === 'visit' ? event.payload.outcome : 'collection'
    rows.set(key, {
      ...event, id: event.stopId ? 'visit-' + event.stopId : event.id, type: 'visit', links,
      payload: { remark: '', ...event.location, ...(event.type === 'visit' ? event.payload : {}),
        customerId: event.payload.customerId, outcome,
        arrival: prior?.payload.arrival ?? (event.type === 'visit' ? event.payload.arrival : event.createdAt) },
    })
  }
  return [...rows.values()]
}
