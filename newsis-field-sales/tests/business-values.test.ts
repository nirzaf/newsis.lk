import { describe, expect, it } from 'vitest'
import { ranges, reviewDraft, toRows } from '../apps/management/businessValues'

describe('business settings drafts', () => {
  it.each(Object.entries(ranges))('checks both ERP boundaries for %s', (name, [lo, hi]) => {
    const check = (raw: string) => reviewDraft({ [name]: lo }, { [name]: raw })
    for (const n of [lo, hi]) expect(check(String(n)).errors).toEqual({})
    expect(check(String(lo)).dirty).toEqual([])
    for (const raw of ['', '1.5', String(lo - 1), String(hi + 1)])
      expect(check(raw).errors[name]).toBeTruthy()
  })
  it('ignores retired settings and validates the effective default without changing it silently', () => {
    const current = { orders: true, specialOrders: true, defaultTransaction: 'order' }
    expect(reviewDraft(current, { orders: false }).errors.defaultTransaction).toMatch(/Sales Invoice/)
    const draft = { orders: false, defaultTransaction: 'invoice', specialOrders: true }
    expect(reviewDraft(current, draft)).toMatchObject({
      changes: { orders: false, defaultTransaction: 'invoice' },
      errors: {},
    })
    expect(reviewDraft({ orders: false }, { defaultTransaction: 'order' }).errors.defaultTransaction).toBeTruthy()
    expect(reviewDraft({ orders: false }, { orders: true, defaultTransaction: 'order' }).errors).toEqual({})
    expect(reviewDraft({ specialOrders: false }, { specialOrders: true }).dirty).toEqual([])
    expect(reviewDraft({ orders: true, specialOrders: true }, { orders: false }).errors).toEqual({})
  })
  it('rejects unsupported transaction defaults and non-boolean credit settings', () => {
    for (const value of ['special', 'normal', '', null, true])
      expect(reviewDraft({ orders: true }, { defaultTransaction: value }).errors.defaultTransaction).toBeTruthy()
    expect(reviewDraft({}, { creditSales: 'false' }).errors.creditSales).toBeTruthy()
    expect(reviewDraft({ creditSales: true }, { creditSales: false }).changes).toEqual({ creditSales: false })
  })
  it('preserves SKU maps and rejects duplicate, negative and over-limit entries', () => {
    const values = { discountLimits: { A: 250 }, freeLimits: {} }
    const rows = toRows('discountLimits', values.discountLimits)
    expect(reviewDraft(values, { discountLimits: rows }).dirty).toEqual([])
    expect(reviewDraft(values, { freeLimits: rows }).changes).toEqual({ freeLimits: { A: 250 } })
    expect(
      reviewDraft(values, { discountLimits: [...rows, { sku: ' A ', amount: '0' }] }).errors.discountLimits,
    ).toMatch(/already/)
    for (const amount of ['10001', '-1', '1.1', ''])
      expect(
        reviewDraft(values, { discountLimits: [{ sku: 'A', amount }] }).errors.discountLimits,
      ).toBeTruthy()
  })
  it('round trips the server target shape with optional dimensions and integer amounts', () => {
    const target = { month: '2026-08', representative: 'Sales 1', sales: 0, collections: 120000 }
    const values = { monthlyTargets: [target] }
    const [row] = toRows('monthlyTargets', values.monthlyTargets)
    const check = (changes: Record<string, string>) =>
      reviewDraft(values, { monthlyTargets: [{ ...row, ...changes }] })
    expect(check({}).dirty).toEqual([])
    expect(check({ sales: '55' }).changes.monthlyTargets).toEqual([
      { ...target, sales: 55, product: '', category: '', route: '' },
    ])
    const patches: Record<string, string>[] = [
      { month: '2026-13' },
      { representative: ' ' },
      { sales: '2.5' },
      { collections: '0' },
    ]
    for (const patch of patches) expect(check(patch).errors.monthlyTargets).toBeTruthy()
    expect(reviewDraft(values, { monthlyTargets: [row, row] }).errors.monthlyTargets).toMatch(/already/)
  })
  it('trims lists, prevents case-insensitive duplicates, and checks report schedules and recipients', () => {
    const values = { reportRecipients: [], reportTime: '07:00', surveys: ['Old'] }
    expect(reviewDraft(values, { surveys: ' Old \n\n' }).dirty).toEqual([])
    const draft = { reportRecipients: 'invalid', reportTime: '', surveys: 'Stock\nstock' }
    expect(Object.keys(reviewDraft(values, draft).errors)).toEqual(Object.keys(draft))
  })
})
