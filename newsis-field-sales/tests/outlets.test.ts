import { describe, expect, it } from 'vitest'
import { sample } from '../packages/client'
import type { Payloads } from '../packages/contracts'
import { apply, newEvent, setup } from '../packages/engine'

const gps = { longitude: 80.6, latitude: 7.2 }
const evidence = { ...gps, photo: 'data:image/jpeg;base64,YWJj' }
const customer: Payloads['customer'] = {
  ...evidence,
  name: 'Training outlet',
  id: '',
  address: 'Training street',
  address2: 'Unit 2',
  phone: '+94 81 000 0101',
  mobile: '0770000012',
  contactName: 'Owner',
  email: 'shop@example.com',
  creditLimit: 0,
  outstanding: 0,
  town: 'Kandy',
  channel: 'Retail',
  category: 'Retailer',
}
function active() {
  const s = setup(sample(), 'outlet-device')
  const stock = Object.fromEntries(s.products.map((p) => [p.sku, p.stock]))
  return apply(s, newEvent(s, 'checkin', { ...evidence, accuracy: 3, stock }))
}
describe('Outlet registration', () => {
  it('enforces the selected district and configured towns even offline', () => {
    const s = active()
    const register = (district: string, town: string) =>
      apply(s, newEvent(s, 'customer', { ...customer, district, town }))
    expect(() => register('Colombo', 'Kandy')).toThrow(/district/)
    expect(() => register('Kandy', 'Peradeniya')).toThrow(/district/)
    expect(register('Kandy', 'Kandy').customers.at(-1)?.area).toBe('Kandy')
    if (!s.policy) throw new Error('Missing sample policy')
    s.policy.towns = []
    expect(register('Jaffna', 'Nallur').customers.at(-1)?.area).toBe('Nallur')
    expect(() => register('Kandy', 'Nallur')).toThrow(/district/)
    expect(() => register('Unknown', 'Kandy')).toThrow(/district/)
  })

  it('validates locality changes before queuing the request for management', () => {
    const s = active()
    const request = (district: string) =>
      apply(
        s,
        newEvent(s, 'customer', {
          id: '',
          request: 'customer_change',
          target: s.customers[0].id,
          reason: 'Moved',
          changes: { address: 'New street', district, town: 'Kandy' },
        }),
      )
    expect(() => request('Galle')).toThrow(/district/)
    expect(request('Kandy').customers).toEqual(s.customers)
  })

  it('holds the registration off the route while approval is required', () => {
    const state = active()
    if (!state.policy) throw new Error('Missing training policy')
    state.policy = { ...state.policy, outletApproval: true }
    const saved = apply(state, newEvent(state, 'customer', customer))
    expect(saved.customers).toEqual(state.customers)
    expect(() => apply(saved, newEvent(saved, 'customer', customer))).toThrow('already exists')
  })
  it('keeps the full offline address, rejects duplicates and replays once', () => {
    const s = active()
    const event = newEvent(s, 'customer', customer)
    const saved = JSON.parse(JSON.stringify(apply(s, event)))
    expect(apply(saved, event)).toBe(saved)
    expect(saved.customers.at(-1)).toMatchObject({
      address: 'Training street, Unit 2, Kandy',
      area: 'Kandy',
      creditLimit: 0,
    })
    expect(saved.customers.at(-1)).not.toHaveProperty('photo')
    const other = {
      ...customer,
      name: 'Other',
      phone: '0810000008',
      mobile: '0770000042',
      email: 'other@example.com',
    }
    for (const match of [
      { phone: '0810000101' },
      { phone: '+94 77 000 0012' },
      { email: 'SHOP@example.com' },
      { name: 'TRAINING  outlet' },
    ])
      expect(() => apply(saved, newEvent(saved, 'customer', { ...other, ...match }))).toThrow(
        /already exists/,
      )
  })
  it('requires configured masters and denies unapproved identifiers or credit', () => {
    const s = active()
    for (const bad of [
      { phone: '0000000101' },
      { phone: '+1 810000101' },
      { mobile: '0810000102' },
      { address: ' ' },
      { town: undefined },
      { category: 'Unapproved' },
      { channel: 'Other' },
      { creditLimit: 10 },
      { nic: 'blocked' },
      { brNumber: 'blocked' },
      { photo: '' },
    ])
      expect(() => apply(s, newEvent(s, 'customer', { ...customer, ...bad }))).toThrow()
    expect(s.events).toHaveLength(1)
    const legacy = { ...s, policy: undefined }
    const payload = { ...customer, channel: undefined, category: undefined, town: undefined }
    expect(apply(legacy, newEvent(legacy, 'customer', payload)).customers).toHaveLength(
      s.customers.length + 1,
    )
    expect(() => apply(legacy, newEvent(legacy, 'customer', customer))).toThrow()
  })
})

describe('Visit evidence', () => {
  it.each(['stock_available', 'non_usable'] as const)(
    'guards %s and preserves stock and balances',
    (outcome) => {
      const s = active()
      if (!s.policy) throw new Error('Missing training policy')
      const entry = {
        ...evidence,
        accuracy: 5,
        arrival: new Date().toISOString(),
        customerId: s.customers[0].id,
        outcome,
        remark: 'Sample reason',
        displays: [s.policy.displays[0]],
        survey: [{ question: s.policy.surveys[0], answer: 'Herbal oil' }],
        competitor: { brand: 'Example', promotion: 'None', product: 'Sample', stock: 0, price: 12345 },
      } satisfies Payloads['visit']
      const event = newEvent(s, 'visit', entry)
      const saved = apply(s, event)
      expect(apply(saved, event)).toBe(saved)
      expect(saved.products).toEqual(s.products)
      expect(saved.customers).toEqual(s.customers)
      expect(saved.invoices).toEqual(s.invoices)
      for (const bad of [
        { remark: ' ' },
        { customerId: 'out-of-route' },
        { photo: '' },
        { outcome: 'unknown' },
        { nic: 'blocked' },
        { competitor: { ...entry.competitor, price: -1 } },
        { competitor: { ...entry.competitor, stock: 1.5 } },
        { survey: [...entry.survey, ...entry.survey] },
        { survey: [{ question: 'Other', answer: 'Yes' }] },
        { displays: ['Other'] },
        { displays: [...entry.displays, ...entry.displays] },
      ])
        expect(() => apply(s, newEvent(s, 'visit', { ...entry, ...bad } as Payloads['visit']))).toThrow()
      const legacy = { ...s, policy: undefined }
      expect(() => apply(legacy, event)).toThrow(/unavailable/)
      expect(() => apply(legacy, newEvent(legacy, 'visit', { ...entry, outcome: 'closed' }))).toThrow(
        /current/,
      )
      const closed = {
        ...entry,
        outcome: 'closed' as const,
        remark: 'Shop closed for the day',
        displays: undefined,
        survey: undefined,
        competitor: undefined,
      }
      expect(apply(legacy, newEvent(legacy, 'visit', closed)).events).toHaveLength(2)
    },
  )
})
