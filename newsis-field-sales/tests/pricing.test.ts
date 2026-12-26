import { describe, it, expect } from 'vitest'
import type { Line, State } from '../packages/contracts'
import { apply, balance, calculate, newEvent, setup } from '../packages/engine'
import { sample } from '../packages/client'
import { receipt } from '../packages/receipt'

const paid: Line = { sku: 'N045', qty: 2, price: 45000, discountBps: 1250, taxBps: 0 }
const free: Line = { ...paid, qty: 1, discountBps: 0, freeIssue: true }
const fixed: Line = { sku: 'N066', qty: 3, price: 35000, discountAmount: 2510, discountBps: 0, taxBps: 0 }
function start() {
  const state = setup(sample(true), 'device')
  return apply(
    state,
    newEvent(state, 'checkin', {
      stock: Object.fromEntries(state.products.map((p) => [p.sku, p.stock])),
      photo: 'data:image/jpeg;base64,YQ==',
      latitude: 7,
      longitude: 80,
      accuracy: 3,
    }),
  )
}
function sale(s: State, lines: Line[], cash = 0, total = calculate(lines).total) {
  return newEvent(s, 'sale', { customerId: 'training-0', lines, reference: '', cash, total })
}

describe('Offline invoice pricing', () => {
  it('combines paid and free pieces from the same stock and prints each price decision', () => {
    const s = start()
    const lines = [paid, free, fixed]
    expect(calculate(lines)).toEqual({ subtotal: 195000, discount: 18780, tax: 0, total: 176220 })
    const event = sale(s, lines, 100000)
    const saved = apply(s, event)
    expect(apply(saved, event)).toBe(saved)
    expect(saved.products.map((p) => p.stock)).toEqual([15, 9, 24, 0])
    expect(saved.customers[0].outstanding).toBe(76220)
    const text = receipt({ state: saved, version: 1, queue: [] }, event.id)
    for (const field of ['12.5%', '25.10 per piece', '1 x FREE ISSUE', 'Net Invoice Value', '1,762.20'])
      expect(text).toContain(field)
    expect(text).toMatch(/Net Invoice Value +1,762\.20/)
    expect(saved.invoices.at(-1)?.lines).toEqual(lines)
  })
  it('accepts a free-only delivery with no payment and rejects fake totals and cash', () => {
    const s = start()
    expect(apply(s, sale(s, [free])).customers[0].outstanding).toBe(0)
    expect(() => apply(s, sale(s, [free], 1))).toThrow('total')
    expect(() => apply(s, sale(s, [paid], 0, 0))).toThrow('total')
    expect(() => apply(s, sale(s, [free], 0, 10))).toThrow('total')
    if (!s.policy) throw new Error('Missing policy')
    s.policy.negativeStock = false
    expect(() => apply(s, sale(s, [paid, { ...free, qty: 17 }]))).toThrow('stock')
    expect(s.products[0].stock).toBe(18)
  })
  it('enforces item policy, no stacked discounts and a positive net paid price', () => {
    const s = start()
    s.products[0].maxDiscountBps = 1000
    s.products[0].freeIssueAllowed = false
    expect(() => apply(s, sale(s, [free]))).toThrow('allocated')
    for (const l of [paid, { ...paid, discountBps: 0, discountAmount: 4501 }])
      expect(() => apply(s, sale(s, [l]))).toThrow('exceeds the item limit')
    expect(() => calculate([{ ...paid, discountBps: 10000 }])).toThrow('positive')
    expect(() => calculate([{ ...paid, discountAmount: 1 }])).toThrow('Choose')
    expect(() => calculate([{ ...free, discountBps: 10 }])).toThrow('Choose')
    expect(() => calculate([{ ...fixed, discountAmount: 35000 }])).toThrow('positive')
    expect(() => calculate([{ ...fixed, discountAmount: 0.01 }])).toThrow('Choose')
    expect(() => apply(s, sale(s, [paid, paid]))).toThrow('one paid')
    expect(calculate([{ ...paid, price: 101, discountBps: 5000, qty: 3 }]).total).toBe(150)
  })
  it('tracks paid and free returns separately without credit for giveaways', () => {
    const s = start()
    const event = sale(s, [paid, free])
    const sold = apply(s, event)
    const issue = {
      invoiceId: event.id,
      sku: free.sku,
      freeIssue: true,
      qty: 1,
      reason: 'Sealed',
      damaged: false,
    }
    const returned = apply(sold, newEvent(sold, 'return', issue))
    expect(returned.customers[0].outstanding).toBe(78750)
    expect(() => apply(returned, newEvent(returned, 'return', issue))).toThrow('eligible')
    const second = apply(returned, newEvent(returned, 'return', { ...issue, freeIssue: false }))
    expect(second.customers[0].outstanding).toBe(78750)
    expect(second.products[0].stock).toBe(15)
    expect(second.invoices.at(-1)?.returned).toBeUndefined()
    expect(second.policy?.pendingReturns?.map((r) => [r.sku, r.freeIssue, r.qty])).toEqual([
      ['N045', true, 1],
      ['N045', false, 1],
    ])
  })
  it('respects a disabled negative stock setting and rejects catalog-only lines', () => {
    const s = start()
    if (!s.policy) throw new Error('Missing policy')
    s.policy.negativeStock = false
    expect(s.products.at(-1)?.stock).toBe(0)
    expect(() => apply(s, sale(s, [{ ...free, sku: 'N080', price: 57500 }]))).toThrow('stock')
    s.products[0].catalogOnly = true
    expect(() => apply(s, sale(s, [paid]))).toThrow('allocated')
  })
  it('preserves prior credits, contacts and historical line metadata and rejects foreign history', () => {
    const data = sample(true)
    const invoice = data.invoices[0]
    invoice.outstanding = 5000
    invoice.returned = { N045: 1 }
    invoice.lines.push({ ...free, qty: 0.5, unit: 'Kg', price: 0, amount: 0, itemName: 'Older product' })
    const s = setup(data, 'device')
    expect(s.customers.at(-1)?.email).toBe('shop4@example.com')
    expect(s.invoices[0].lines.at(-1)?.itemName).toBe('Older product')
    expect(balance(s.invoices[0])).toBe(5000)
    invoice.customerId = 'unassigned'
    expect(() => setup(data, 'device')).toThrow('outside')
  })
})

it('displays previous credits and fractional returns without making them collectible or returnable', () => {
  const data = sample(true)
  const prior = data.invoices[0]
  prior.outstanding = -3000
  prior.returnEligible = false
  prior.returned = { N045: 0.25 }
  const state = setup(data, 'offline')
  state.sessionId = 'active'
  expect(state.invoices[0].returned?.N045).toBe(0.25)
  expect(balance(state.invoices[0])).toBe(0)
  const action = newEvent(state, 'return', {
    invoiceId: prior.id,
    qty: 1,
    sku: 'N045',
    reason: 'Old invoice',
    damaged: false,
  })
  expect(() => apply(state, action)).toThrow('ERPNext review')
})
