import { it, expect } from 'vitest'
import { sample } from '../packages/client'
import { bootstrapSchema, setup, apply, newEvent } from '../packages/engine'
import { projectedInvoices } from '../packages/confirmation'
import { receipt } from '../packages/print-layout'

const start = () => {
  const s = setup(sample(), 'demo')
  return apply(
    s,
    newEvent(s, 'checkin', {
      stock: { N045: 18, N066: 12, N061: 24 },
      latitude: 7,
      longitude: 80,
      accuracy: 1,
    }),
  )
}
const payload = {
  customerId: 'training-0',
  lines: [{ sku: 'N045', qty: 7, caseSize: 6, price: 45000, taxBps: 0, discountBps: 0 }],
  total: 315000,
  special: false,
  reason: '',
  delivery: '2099-01-01',
}

it.each([true, false])('keeps order separate from stock, invoices, cash and credit, online=%s', (online) => {
  const state = start()
  state.online = online
  if (state.policy) state.policy.creditSales = false
  state.draft = { customerId: payload.customerId, lines: payload.lines }
  const order = newEvent(state, 'order', payload)
  expect(order.payload.offline).toBe(!online)
  const saved = apply(state, order)
  expect(saved.draft).toBeUndefined()
  expect(saved.customers).toEqual(state.customers)
  expect(saved.products).toEqual(state.products)
  expect(saved.invoices).toEqual([])
  expect(saved.events).toHaveLength(2)
  const restored = JSON.parse(JSON.stringify(saved))
  expect(apply(restored, order)).toBe(restored)
})

it('preserves an exact historical replay but rejects a new retired order even with stale settings', () => {
  const state = start()
  if (!state.policy) throw Error('No training policy')
  Object.assign(state.policy, { specialOrders: true })
  const legacy = newEvent(state, 'order', { ...payload, special: true, reason: 'Historical' })
  expect(() => apply(state, legacy)).toThrow('retired')
  state.events.push(legacy)
  const restored = JSON.parse(JSON.stringify(state))
  expect(apply(restored, legacy)).toBe(restored)
  expect(() => apply(restored, { ...legacy, payload })).toThrow('collision')
  const next = apply(restored, newEvent(restored, 'order', payload))
  expect(next.events[1]).toEqual(legacy)
  expect(next.events[2].id).not.toBe(legacy.id)
})

it('requires current permission, valid notes, allocated UOM, credit and an assigned shop', () => {
  const state = start()
  const send = (p: Partial<typeof payload>) => apply(state, newEvent(state, 'order', { ...payload, ...p }))
  expect(() => send({ delivery: '2026-02-31' })).toThrow('date')
  expect(() => send({ reason: 'a'.repeat(501) })).toThrow('500')
  expect(() => send({ customerId: 'other' })).toThrow('assigned')
  expect(() => send({ lines: [{ ...payload.lines[0], caseSize: 7 }] })).toThrow('price')
  state.customers[0].creditLimit = 1
  expect(apply(state, newEvent(state, 'order', payload)).invoices).toHaveLength(0)
  if (state.policy) state.policy.creditSales = false
  state.online = false
  expect(() => send({})).toThrow('Credit')
  state.policy = undefined
  expect(() => send({ special: false })).toThrow('authorisation')
})

it('enforces the assigned customer rate for the same SKU', () => {
  const state = start()
  state.products[0].customerPrices = { 'training-0': 42000 }
  expect(() => apply(state, newEvent(state, 'order', payload))).toThrow('price')
  const discount = { ...payload, lines: [{ ...payload.lines[0], price: 42000 }], total: 294000 }
  expect(apply(state, newEvent(state, 'order', discount)).events).toHaveLength(2)
  expect(() => apply(state, newEvent(state, 'order', { ...discount, customerId: 'training-1' }))).toThrow(
    'price',
  )
})

it('marks cash projections on a confirmed invoice until the allocation syncs', () => {
  let state = start()
  const sale = newEvent(state, 'sale', {
    lines: payload.lines,
    customerId: payload.customerId,
    cash: 0,
    total: payload.total,
    reference: '',
  })
  state = apply(state, sale)
  const payment = newEvent(state, 'payment', {
    customerId: payload.customerId,
    amount: payload.total,
    method: 'Cash',
    allocations: [{ invoiceId: sale.id, amount: payload.total }],
  })
  state = apply(state, payment)
  const queue = [
    { id: sale.id, status: 'Synced' as const, reference: 'INV-1' },
    { id: payment.id, status: 'Pending' as const },
  ]
  expect(projectedInvoices(state, queue).has(sale.id)).toBe(true)
  const data = { state, queue, version: 2 }
  expect(receipt(data, sale.id)).toContain('ADJUSTMENT PENDING')
  expect(receipt(data, sale.id)).not.toContain('Paid Amount')
  expect(receipt(data, payment.id)).not.toContain('Cash received')
  expect(
    receipt(
      { ...data, queue: [queue[0], { id: payment.id, status: 'Synced', reference: 'PAY-1' }] },
      sale.id,
    ),
  ).toContain('Paid Amount')
})

it('retains ERP order dates and submission status while retiring old policy flags on download', () => {
  const data = sample()
  if (!data.policy) throw Error('Missing sample policy')
  data.policy.specialOrders = true
  data.policy.creditSales = false
  data.policy.defaultTransaction = 'order'
  const progress = {
    id: crypto.randomUUID(), kind: 'order' as const, status: 'To Deliver',
    docstatus: 1 as const, orderDate: '2026-12-28', delivered: 5000, billed: 10000,
  }
  data.customers[0].saleReviews = [progress]
  const parsed = bootstrapSchema.parse(data)
  expect(parsed.customers[0].saleReviews).toEqual([progress])
  expect(parsed.policy).toMatchObject({ specialOrders: false, creditSales: false, defaultTransaction: 'order' })
})
