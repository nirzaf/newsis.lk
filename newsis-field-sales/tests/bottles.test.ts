import { describe, expect, it } from 'vitest'
import { bottleRows } from '../apps/mobile/src/Bottles'
import { bottleCredit, bottleSummary, transferStatus, validateBottleReturns } from '../packages/bottles'
import { sample } from '../packages/client'
import type { BottleReturn, State } from '../packages/contracts'
import { apply, calculate, newEvent, setup } from '../packages/engine'
import { invoiceHtml, receipt } from '../packages/print-layout'

const evidence = { photo: 'data:image/jpeg;base64,YWJj', latitude: 7.2, longitude: 80.6, accuracy: 10 }
const start = () => {
  const s = setup(sample(), 'example-device')
  return apply(s, newEvent(s, 'checkin', { ...evidence, stock: Object.fromEntries(s.products.map((p) => [p.sku, p.stock])) }))
}
const lines = [{ sku: 'N045', price: 45000, qty: 2, discountBps: 0, taxBps: 0 }]
const total = calculate(lines).total
const bottle = (sku: string, qty: number, value?: number, reason?: string): BottleReturn => {
  const base = { 'PKG-BTL-005': 200, 'PKG-BTL-100': 1200, 'PKG-BTL-200': 1800 }[sku] ?? 0
  return { sku, qty, baseValue: base, value: value ?? base, ...(reason ? { reason } : {}) }
}
const sale = (s: State, bottleReturns: BottleReturn[], cash?: number) =>
  newEvent(s, 'sale', {
    lines,
    customerId: s.customers[0].id,
    reference: '',
    total,
    cash: cash ?? total - bottleCredit(bottleReturns),
    bottleReturns,
  })

describe('Empty bottle returns at billing', () => {
  it('records each size separately and reduces the amount payable (acceptance 1)', () => {
    const s = start()
    const rows = [bottle('PKG-BTL-005', 10), bottle('PKG-BTL-100', 4)]
    const next = apply(s, sale(s, rows))
    const event = next.events.at(-1)
    if (event?.type !== 'sale') throw Error('Missing sale')
    expect(event.payload.bottleReturns).toEqual(rows)
    const invoice = next.invoices.at(-1)
    expect(invoice?.bottleCredit).toBe(2000 + 4800)
    expect(invoice?.paid).toBe(total)
    expect(bottleSummary(total, rows)).toEqual({ gross: total, bottleCredit: 6800, net: total - 6800 })
    expect(next.customers[0].outstanding).toBe(s.customers[0].outstanding)
  })

  it('applies an edited value to this sale only and keeps the base value (acceptance 2)', () => {
    const s = start()
    const next = apply(s, sale(s, [bottle('PKG-BTL-100', 5, 1000, 'Scratched')]))
    expect(next.invoices.at(-1)?.bottleCredit).toBe(5000)
    expect(next.policy?.bottleTypes?.find((t) => t.sku === 'PKG-BTL-100')?.baseValue).toBe(1200)
    // A later customer starts from the unchanged base value.
    const { rows } = bottleRows(next.policy?.bottleTypes ?? [], { 'PKG-BTL-100': { qty: '2', value: '', reason: '' } })
    expect(rows).toEqual([{ sku: 'PKG-BTL-100', qty: 2, baseValue: 1200, value: 1200 }])
  })

  it('adds the bottles to the vehicle balance once, even when the event is replayed (acceptance 3 and 4)', () => {
    const s = start()
    const event = sale(s, [bottle('PKG-BTL-200', 3)])
    const once = apply(s, event)
    const replay = apply(once, structuredClone(event))
    expect(replay).toBe(once)
    expect(once.policy?.bottleStock?.['PKG-BTL-200']).toBe(3)
    expect(once.products.find((p) => p.sku === 'PKG-BTL-200')).toBeUndefined()
  })

  it('rejects bad rows before anything is queued', () => {
    const s = start()
    expect(() => apply(s, sale(s, [bottle('PKG-BTL-100', 1), bottle('PKG-BTL-100', 2)]))).toThrow('once')
    expect(() => apply(s, sale(s, [{ ...bottle('PKG-BTL-100', 1), baseValue: 1 }]))).toThrow('base value')
    expect(() => apply(s, sale(s, [bottle('PKG-BTL-999', 1)]))).toThrow('not enabled')
    expect(() => apply(s, sale(s, [bottle('PKG-BTL-200', 1000)], 0))).toThrow('exceed the invoice total')
    expect(() => apply(s, sale(s, [bottle('PKG-BTL-100', 2)], total))).toThrow('exceed')
    expect(() => apply(s, sale(s, []))).toThrow('1 to 20')
    const disabled = structuredClone(s)
    if (disabled.policy) delete disabled.policy.bottleTypes
    expect(() => validateBottleReturns([bottle('PKG-BTL-100', 1)], disabled.policy, total)).toThrow('not enabled')
  })

  it('prints the product gross, bottle credit and net payable', () => {
    const s = start()
    const event = sale(s, [bottle('PKG-BTL-100', 4, 1000)])
    const state = apply(s, event)
    const text = receipt({ state, version: 1, queue: [] }, event.id)
    expect(text).toContain('Bottle Return Credit')
    expect(text).toContain('Net Amount Payable')
    expect(text).toContain('100 ml 4 x 10.00')
    const html = invoiceHtml({ state, version: 1, queue: [] }, event.id)
    expect(html).toContain('Bottle return credit')
    expect(html).toContain('Net amount payable')
  })
})

describe('Bottle transfer to the Bottle Store', () => {
  it('queues a transfer offline within the vehicle balance (acceptance 5)', () => {
    let s = start()
    s = apply(s, sale(s, [bottle('PKG-BTL-100', 6)]))
    s.online = false
    const transfer = newEvent(s, 'bottle_transfer', { lines: [{ sku: 'PKG-BTL-100', qty: 4 }] })
    const next = apply(s, transfer)
    expect(next.policy?.bottleStock?.['PKG-BTL-100']).toBe(2)
    const pending = next.policy?.bottleTransfers?.[0]
    expect(pending).toMatchObject({ id: transfer.id, status: 'Pending', lines: [{ sku: 'PKG-BTL-100', sent: 4 }] })
    expect(pending && transferStatus(pending, [{ id: transfer.id, status: 'Pending' }])).toBe('Pending sync')
    expect(pending && transferStatus(pending, [{ id: transfer.id, status: 'Synced' }])).toBe('Synced, awaiting storekeeper')
    expect(pending && transferStatus(pending, [{ id: transfer.id, status: 'Failed' }])).toBe('Failed')
    expect(apply(next, structuredClone(transfer))).toBe(next)
    expect(() => apply(next, newEvent(next, 'bottle_transfer', { lines: [{ sku: 'PKG-BTL-100', qty: 3 }] }))).toThrow(
      'Not enough empty bottles',
    )
  })

  it('shows the storekeeper decision from the next download', () => {
    const accepted = { id: 'x', at: '2026-12-31T05:00:00Z', status: 'Accepted' as const, note: '', lines: [] }
    expect(transferStatus(accepted, [{ id: 'x', status: 'Synced' }])).toBe('Accepted')
    expect(transferStatus({ ...accepted, status: 'Rejected' })).toBe('Rejected')
    expect(transferStatus({ ...accepted, status: 'Pending Acceptance' })).toBe('Synced, awaiting storekeeper')
  })
})

describe('Checkout inputs', () => {
  it('parses rupee values to cents and reports invalid input', () => {
    const types = sample().policy?.bottleTypes ?? []
    const { rows, errors } = bottleRows(types, {
      'PKG-BTL-005': { qty: '12', value: '1.50', reason: 'Old stock' },
      'PKG-BTL-100': { qty: '1.5', value: '', reason: '' },
      'PKG-BTL-200': { qty: '1', value: 'abc', reason: '' },
      'PKG-BTL-060': { qty: '', value: '9', reason: '' },
    })
    expect(rows).toEqual([{ sku: 'PKG-BTL-005', qty: 12, baseValue: 200, value: 150, reason: 'Old stock' }])
    expect(errors).toHaveLength(2)
  })
})
