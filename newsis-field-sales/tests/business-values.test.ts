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
  it('validates related controls without silently changing either setting', () => {
    const current = { orders: true, specialOrders: true }
    expect(reviewDraft(current, { orders: false }).errors.orders).toMatch(/special orders/)
    expect(reviewDraft(current, { orders: false, specialOrders: false }).errors).toEqual({})
    expect(
      reviewDraft({ orders: false, specialOrders: false }, { specialOrders: true }).errors.specialOrders,
    ).toBeTruthy()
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
