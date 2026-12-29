import { describe, expect, it } from 'vitest'
import { sample } from '../packages/client'
import type { Line, Payloads, State } from '../packages/contracts'
import { apply, calculate, newEvent, setup } from '../packages/engine'
import { businessDay, creditCheck, overdue, grant, shortages, stockLimit } from '../packages/sale-rules'

function start() {
  const data = sample()
  const state = setup(data, 'field-test')
  state.sessionId = crypto.randomUUID()
  state.online = true
  const item = state.products[0]
  item.stock = 10
  const customer = state.customers[0]
  customer.creditLimit = 10000
  customer.creditApproved = true
  if (!state.policy) throw Error('No training policy')
  state.policy.negativeStock = true
  state.policy.creditDays = 30
  const line = { sku: item.sku, caseSize: 6, qty: 15, price: item.price, taxBps: 0, discountBps: 0 }
  return { state, item, customer, line, policy: state.policy }
}
function sale(state: State, lines: Line[], overrides: Partial<Payloads['sale']> = {}) {
  return newEvent(state, 'sale', {
    customerId: state.customers[0].id,
    reference: '',
    lines,
    total: calculate(lines).total,
    cash: 0,
    ...overrides,
  })
}

describe('Client-approved sales decisions', () => {
  it.each([true, false])(
    'Q30–32, Q39, Q40 reject 2 CS + 3 PCS against 10 and replay exact stock once, online=%s',
    (online) => {
      const { state, customer, line } = start()
      state.online = online
      expect(shortages(state.products, [line])[0].projected).toBe(-5)
      const event = sale(state, [line], { cash: 675000 })
      expect(event.payload.offline).toBe(!online)
      expect(() => apply(state, event)).toThrow('vehicle stock')
      expect(state.invoices).toHaveLength(0)
      const exact = sale(state, [{ ...line, qty: 10 }], { cash: 450000 })
      const saved = apply(state, exact)
      expect(saved.products[0].stock).toBe(0)
      expect(saved.invoices).toHaveLength(1)
      expect(saved.customers[0].id).toBe(customer.id)
      expect(apply(saved, exact)).toBe(saved)
      const historical = [{ ...saved.products[0], stock: -5 }]
      expect(setup({ ...sample(), products: historical }, 'other').products[0].stock).toBe(-5)
      expect(state.products[0].stock).toBe(10)
    },
  )
  it('Q33–38 enforces promotion limits and a single exact-basket discount grant', () => {
    const { state, customer, item, line } = start()
    item.stock = 17
    item.freeLimit = 2
    item.maxDiscountBps = 100
    item.customerPrices = { [customer.id]: 42000 }
    item.taxBps = 500
    const reduced = { ...line, price: 42000, taxBps: 500, discountBps: 200 }
    const free = { ...reduced, freeIssue: true, qty: 2, discountBps: 0 }
    expect(stockLimit(item, 15, true)).toBe(2)
    expect(() => apply(state, sale(state, [{ ...free, qty: 3 }]))).toThrow('allocated')
    expect(() => apply(state, sale(state, [reduced, free]))).toThrow('exceeds the item limit')
    const id = crypto.randomUUID()
    customer.saleReviews = [{ kind: 'discount', id, lines: [reduced, free], status: 'Approved' }]
    expect(() => apply(state, sale(state, [{ ...reduced, qty: 1 }, free], { discountApproval: id }))).toThrow(
      'exceeds the item limit',
    )
    const saved = apply(state, sale(state, [reduced, free]))
    expect(saved.products[0].stock).toBe(0)
    expect(saved.invoices[0].total).toBe(648270)
    expect(grant(saved.customers[0], [reduced, free], 'discount')).toBeUndefined()
    expect(() => apply(saved, sale(saved, [reduced, free]))).toThrow('exceeds the item limit')
  })
  it('Q39 preserves batch, eligibility, expiry and disabled-policy safeguards', () => {
    const { state, item, line, policy } = start()
    item.batch = 'sample-batch'
    expect(() => apply(state, sale(state, [{ ...line, batch: item.batch }]))).toThrow('stock')
    item.batch = undefined
    item.expiry = '2001-01-01'
    expect(() => apply(state, sale(state, [line]))).toThrow('Expired')
    item.expiry = undefined
    item.catalogOnly = true
    expect(() => apply(state, sale(state, [line]))).toThrow('allocated')
    item.catalogOnly = false
    policy.negativeStock = false
    expect(() => apply(state, sale(state, [line]))).toThrow('stock')
  })
  it('Q42–48 Pre Orders respect available stock with legacy policies', () => {
    const { state, line, customer } = start()
    const order = {
      lines: [line],
      customerId: customer.id,
      special: false,
      delivery: '2099-01-01',
      reason: 'Bulk stock',
      total: 675000,
    }
    expect(() => apply(state, newEvent(state, 'order', order))).toThrow('Reduce the Pre Order quantity')
    expect(() => apply(state, newEvent(state, 'order', { ...order, special: true }))).toThrow('retired')
    const saved = apply(state, newEvent(state, 'order', { ...order, review: 'discount' }))
    expect(saved.products[0].stock).toBe(10)
    expect(saved.customers[0].outstanding).toBe(0)
    expect(saved.invoices).toHaveLength(0)
    const cancel = { ...order, review: 'cancel_order' as const, lines: [], total: 0, special: false }
    expect(() => apply(state, newEvent(state, 'order', cancel))).toThrow('original')
  })
  it('Q49–55 online credit can exceed an individual limit and follows the Colombo due date', () => {
    const { state, customer, line } = start()
    state.products[0].stock = 15
    customer.outstanding = 20000
    const event = sale(state, [line])
    event.createdAt = '2026-01-31T18:30:00Z'
    const saved = apply(state, event)
    expect(saved.customers[0].outstanding).toBe(695000)
    expect(saved.invoices[0].dueDate).toBe('2026-03-03')
    customer.creditApproved = false
    customer.creditLimit = 0
    expect(apply(state, event).customers[0].outstanding).toBe(695000)
    customer.creditApproved = true
    customer.overdue = true
    expect(apply(state, event).customers[0].outstanding).toBe(695000)
    expect(apply(state, sale(state, [line], { cash: 675000 })).customers[0].outstanding).toBe(20000)
    const id = crypto.randomUUID()
    customer.saleReviews = [{ kind: 'overdue', id, lines: [line], status: 'Approved' }]
    const approved = sale(state, [line])
    expect(approved.payload.creditApproval).toBeUndefined()
    approved.payload.creditApproval = id // legacy queued approval
    expect(apply(state, approved).customers[0].saleReviews?.[0].consumed).toBe(true)
    customer.bouncedCheque = true
    expect(() => apply(state, approved)).toThrow('bounced')
    expect(creditCheck(state, customer, 0)).toBe('')
  })
  it('Q53, Q56 and Q122 consider assigned invoice dates independently of the offline limit', () => {
    const { state, customer, policy, line } = start()
    state.online = false
    policy.offlineCreditLimit = 10000
    expect(creditCheck(state, customer, 10000)).toBe('')
    expect(creditCheck(state, customer, 10001)).toContain('offline')
    customer.creditLimit = 1000000
    expect(creditCheck(state, customer, 10001)).toContain('offline')
    state.invoices = [
      {
        customerId: customer.id,
        id: 'abc',
        reference: 'abc',
        createdAt: '2026-03-01',
        dueDate: '2026-04-01',
        total: 20,
        paid: 0,
        lines: [],
      },
    ]
    expect(overdue(state, customer, '2026-04-01')).toBe(false)
    expect(overdue(state, customer, '2026-04-02')).toBe(true)
    expect(creditCheck(state, customer, 1)).toBe('')
    expect(businessDay('2026-03-31T18:30:00Z')).toBe('2026-04-01')
    state.invoices[0].paid = 20
    delete policy.offlineCreditLimit
    expect(creditCheck(state, customer, 1)).toContain('offline')
  })
  it('Q85 reserves an approved credit only once and refuses a mismatched invoice total', () => {
    const { state, customer, policy, line } = start()
    state.products[0].stock = 30
    const note = { note: 'CN1', customerId: customer.id, amount: 675000 }
    policy.returnCredits = [note]
    policy.creditSales = false
    customer.creditApproved = false
    const payload = { returnCredit: { note: note.note, amount: note.amount } }
    const saved = apply(state, sale(state, [line], payload))
    expect(saved.customers[0].outstanding).toBe(0)
    expect(() => apply(saved, sale(saved, [line], payload))).toThrow('approved credit')
    expect(() => apply(state, sale(state, [line], { ...payload, cash: 1 }))).toThrow('payment')
    expect(note.amount).toBe(675000)
  })
})
