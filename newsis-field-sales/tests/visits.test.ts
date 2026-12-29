import { expect, it } from 'vitest'
import { sample } from '../packages/client'
import { apply, newEvent, setup } from '../packages/engine'
import { nextStop, visitCode } from '../packages/outlets'
import { deviceTotals, salesDay } from '../packages/reporting'
import { visits } from '../packages/visits'

function active() {
  const s = setup(sample(), 'visit-device')
  return apply(s, newEvent(s, 'checkin', {
    stock: { N045: 18, N066: 12, N061: 24 }, latitude: 7, longitude: 80, accuracy: 1,
  }))
}
const lines = [{ sku: 'N045', qty: 1, price: 45000, taxBps: 0, discountBps: 0 }]

it('4–5 uses one durable stop for offline sale, payment and replay, then advances the route', () => {
  const s = active()
  s.online = false
  const customerId = s.customers[0].id
  const sale = newEvent(s, 'sale', { customerId, lines, reference: '', total: 45000, cash: 20000 })
  const saved = apply(s, sale)
  expect(nextStop(saved)).toEqual(s.customers[1])
  const payment = newEvent(saved, 'payment', {
    customerId, method: 'Cash', amount: 25000, allocations: [{ invoiceId: sale.id, amount: 25000 }],
  })
  const paid = apply(saved, payment)
  const rows = visits(JSON.parse(JSON.stringify(apply(paid, payment).events)))
  expect(rows).toHaveLength(1)
  expect(rows[0].links.map(e => e.id)).toEqual([sale.id, payment.id])
  expect(rows[0].payload.outcome).toBe('sale')
  const date = salesDay()
  expect(deviceTotals(paid, [], { start: date, end: date })).toMatchObject({ visits: 1, productiveCalls: 1 })
  const closed = apply(paid, newEvent(paid, 'visit', {
    customerId, arrival: new Date().toISOString(), outcome: 'sale', remark: '',
  }))
  expect(visits(closed.events)).toHaveLength(1)
  const again = newEvent(closed, 'sale', sale.payload)
  expect(again.stopId).toBe(again.id)
})

it('records an order, excludes review requests and promotes collection-only stops', () => {
  const s = active()
  const customerId = s.customers[0].id
  const p = { customerId, lines, total: 45000, special: false, reason: '', delivery: '2099-01-01' }
  expect(newEvent(s, 'order', { ...p, review: 'discount' }).stopId).toBeUndefined()
  const receipt = newEvent(s, 'payment', { customerId, method: 'Cash', amount: 100, allocations: [] })
  s.events.push(receipt)
  expect(visits(s.events)[0].payload.outcome).toBe('collection')
  const saved = apply(s, newEvent(s, 'order', p))
  expect(visits(saved.events).map(v => v.payload.outcome)).toEqual(['sale'])
  expect(newEvent(saved, 'order', { ...p, customerId: s.customers[1].id }).stopId).not.toBe(receipt.id)
})

it.each(['closed', 'owner_away', 'competitor_stock', 'stock_available', 'other'] as const)(
  '6 saves %s without GPS, photo, notes or invoice', code => {
    const s = active()
    const data = { customerId: s.customers[0].id, arrival: new Date().toISOString(),
      ...visitCode(code), remark: '', followUp: '2099-01-01' }
    const saved = apply(s, newEvent(s, 'visit', data))
    expect(visits(saved.events)[0].payload).toMatchObject(data)
    expect(saved.invoices).toEqual(s.invoices)
    for (const bad of [{ latitude: 7 }, { followUp: '2099-02-29' }])
      expect(() => apply(s, newEvent(s, 'visit', { ...data, ...bad }))).toThrow()
  },
)
