import { describe, expect, it } from 'vitest'
import { sample } from '../packages/client'
import type { Payloads } from '../packages/contracts'
import { apply, newEvent, setup } from '../packages/engine'
import { unsuccessful, visitCode, type Registration } from '../packages/outlets'

const gps = { latitude: 7.25, longitude: 80.6, accuracy: 5 }
const photo = 'data:image/jpeg;base64,YWJj'
function active() {
  const state = setup(sample(), 'field-review-device')
  if (!state.policy) throw new Error('Missing training policy')
  state.policy = {
    ...state.policy,
    categories: ['Retailer', 'Wholesaler', 'Pharmacy', 'Supermarket', 'Distributor', 'Other'],
    channels: ['Retail'],
    identification: true,
    duplicateApproval: true,
  }
  state.routes = [state.route, 'Other route']
  const stock = Object.fromEntries(state.products.map(({ sku, stock }) => [sku, Math.max(stock, 0)]))
  return {
    ...apply(state, newEvent(state, 'checkin', { ...gps, photo, stock, route: state.route })),
    policy: state.policy,
  }
}
const outlet: Registration = {
  id: '',
  name: 'Training Shop',
  phone: '0810000266',
  contactName: 'Example owner',
  address: 'Hill road',
  category: 'Retailer',
  channel: 'Retail',
  town: 'Kandy',
  creditLimit: 0,
  outstanding: 0,
  photo,
  ...gps,
}

describe('Approved outlets', () => {
  it('Q01–10 validates owner, optional identity, GPS, photo, categories and channels', () => {
    const s = active()
    for (const category of s.policy.categories) {
      const event = newEvent(s, 'customer', { ...outlet, category })
      const added = apply(s, event).customers.at(-1)
      expect(added).toMatchObject({ id: event.id, creditLimit: 0, outstanding: 0 })
    }
    for (const bad of [
      { contactName: '   ' },
      { latitude: 95 },
      { photo: '' },
      { nic: '990001234V' },
      { nic: '199986700001' },
      { brNumber: 'ABC' },
      { category: 'Test' },
      { channel: 'Unapproved' },
    ])
      expect(() => apply(s, newEvent(s, 'customer', { ...outlet, ...bad }))).toThrow()
    expect(() =>
      apply(
        { ...s, policy: { ...s.policy, identification: false } },
        newEvent(s, 'customer', { ...outlet, nic: '920012345V' }),
      ),
    ).toThrow(/disabled/)
  })
  it('Q03 holds matching registrations for review and keeps identifiers out of customer views', () => {
    const s = active()
    const saved = apply(s, newEvent(s, 'customer', { ...outlet, nic: '199200123456', brNumber: 'PV-12345' }))
    expect(saved.customers.at(-1)).not.toHaveProperty('nic')
    expect(saved.customers.at(-1)).not.toHaveProperty('brNumber')
    for (const identity of [{ nic: '199200123456' }, { brNumber: 'pv 12345' }]) {
      const other = { ...outlet, phone: '0810000798', name: 'Another outlet', ...identity }
      expect(() => apply(saved, newEvent(saved, 'customer', other))).toThrow(/approval/)
      const request = newEvent(saved, 'customer', { ...other, duplicateReason: 'Distinct branch' })
      const held = apply(saved, request)
      expect(held.customers).toEqual(saved.customers)
      expect(apply(held, request)).toBe(held)
    }
  })
  it('Q08, Q11–15 queues requests without granting access or mutating local customer details', () => {
    const s = active()
    for (const change of [
      { request: 'customer_change', target: s.customers[0].id, changes: { phone: '0810000555' } },
      { request: 'shared_customer', target: 'Outside' },
      { request: 'out_of_route', target: 'Outside' },
      { request: 'route_change', target: 'Other route' },
    ] as const) {
      const next = apply(s, newEvent(s, 'customer', { id: '', reason: 'Supervisor review', ...change }))
      expect(next.customers).toEqual(s.customers)
      expect(next.route).toBe(s.route)
      expect(() => apply(s, newEvent(s, 'customer', { id: '', reason: '', ...change }))).toThrow()
    }
    expect(() =>
      apply(
        s,
        newEvent(s, 'customer', {
          id: '',
          reason: 'Reassigned',
          request: 'route_change',
          target: 'Unassigned',
        }),
      ),
    ).toThrow()
    expect(() =>
      apply(
        s,
        newEvent(s, 'customer', {
          id: '',
          reason: 'Test',
          request: 'customer_change',
          target: 'Outside',
          changes: { name: 'Other' },
        }),
      ),
    ).toThrow()
  })
})
describe('Visit permissions and evidence', () => {
  const entry: Payloads['visit'] = {
    ...gps,
    arrival: new Date().toISOString(),
    customerId: 'Outside',
    outcome: 'closed',
    remark: 'Closed today',
  }
  it('Q13–14 limits an exceptional visit to one stop and records the sequence reason', () => {
    const s = active()
    const visit = newEvent(s, 'visit', entry)
    expect(() => apply(s, visit)).toThrow(/supervisor/)
    const saved = apply({ ...s, policy: { ...s.policy, approvedVisits: ['Outside'] } }, visit)
    expect(saved.customers).toEqual(s.customers)
    expect(apply(saved, visit)).toBe(saved)
    expect(() => apply(saved, newEvent(saved, 'visit', entry))).toThrow(/supervisor/)
    const changed = { ...entry, customerId: s.customers[1].id }
    expect(() => apply(s, newEvent(s, 'visit', changed))).toThrow(/sequence/)
    expect(
      apply(s, newEvent(s, 'visit', { ...changed, sequenceReason: 'Earlier closing time' })).events,
    ).toHaveLength(2)
  })
  it('Q87–91 allows optional notes and evidence on V4 outcomes, retaining legacy reason checks', () => {
    const s = active()
    for (const code of Object.keys(unsuccessful) as (keyof typeof unsuccessful)[]) {
      const data = { ...entry, customerId: s.customers[0].id, ...visitCode(code) }
      const blank = newEvent(s, 'visit', { ...data, remark: ' ' })
      if (code === 'debt' || code === 'no_demand') expect(() => apply(s, blank)).toThrow(/outcome/)
      else expect(apply(s, blank).events.at(-1)).toEqual(blank)
      expect(apply(s, newEvent(s, 'visit', data)).events.at(-1)?.payload).toEqual(data)
    }
  })
  it('Q92–95 requires full competitor evidence and rejects stale surveys and displays', () => {
    const s = active()
    const data = {
      ...entry,
      customerId: s.customers[0].id,
      competitor: { brand: 'Other', product: 'Soap', price: 40050, stock: 2, promotion: 'None' },
    }
    expect(() => apply(s, newEvent(s, 'visit', data))).toThrow(/Photograph/)
    expect(() =>
      apply(s, newEvent(s, 'visit', { ...data, photo, competitor: { ...data.competitor, brand: ' ' } })),
    ).toThrow()
    const filled = {
      ...data,
      photo,
      survey: s.policy.surveys.map((question) => ({ question, answer: 'Example' })),
      displays: s.policy.displays,
    }
    expect(apply(s, newEvent(s, 'visit', filled)).events.at(-1)?.payload).toEqual(filled)
    expect(() =>
      apply({ ...s, policy: { ...s.policy, displays: [], surveys: [] } }, newEvent(s, 'visit', filled)),
    ).toThrow(/current/)
  })
})
