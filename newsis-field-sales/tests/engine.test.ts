import { it, expect, describe } from 'vitest'
import { setup, calculate, apply, newEvent, balance } from '../packages/engine'
import { sample } from '../packages/client'
import type { State, Payloads } from '../packages/contracts'
const empty = () => setup(sample(), 'example-device')
const evidence = { photo: 'data:image/jpeg;base64,YWJj', latitude: 7.2, longitude: 80.6, accuracy: 10 }
const stock = { N045: 18, N066: 12, N061: 24 }
const start = () => {
  const s = empty()
  return apply(s, newEvent(s, 'checkin', { ...evidence, stock }))
}
const invoice = (s: State, quantity = 2, cash = 2000) => {
  const lines = [{ sku: 'N045', price: 45000, qty: quantity, discountBps: 0, taxBps: 0 }]
  return newEvent(s, 'sale', {
    lines,
    customerId: s.customers[0].id,
    reference: '',
    total: calculate(lines).total,
    cash,
  })
}
describe('Vehicle ledger', () => {
  it('requires opening stock, evidence and check-in', () => {
    const s = empty()
    expect(() => apply(s, invoice(s))).toThrow('Check in')
    expect(() => apply(s, newEvent(s, 'checkin', { ...evidence, stock: { ...stock, N045: 0 } }))).toThrow(
      'mismatch',
    )
    expect(() => apply(s, newEvent(s, 'checkin', { ...evidence, stock, photo: '' }))).toThrow('selfie')
  })
  it('cannot oversell, alter price or exceed credit', () => {
    const s = start(),
      sale = invoice(s)
    expect(() => apply(s, invoice(s, 19))).toThrow('stock')
    sale.payload.lines[0].price = 1
    expect(() => apply(s, sale)).toThrow('price')
    s.customers[0].creditLimit = 0
    expect(() => apply(s, invoice(s))).toThrow('Credit')
    expect(s.products[0].stock).toBe(18)
  })
  it('deducts once and preserves replay identity after restart', () => {
    const s = start(),
      sale = invoice(s)
    const t = JSON.parse(JSON.stringify(apply(s, sale)))
    expect(apply(t, sale)).toBe(t)
    expect(t.products[0].stock).toBe(16)
    expect(t.invoices[0].paid).toBe(2000)
    expect(t.customers[0].outstanding).toBe(88000)
    expect(() => apply(t, { ...sale, sessionId: 'changed' })).toThrow('collision')
  })
  it('rounds discount then tax half up', () => {
    expect(calculate([{ sku: 'N045', price: 101, qty: 1, discountBps: 5000, taxBps: 100 }])).toEqual({
      subtotal: 101,
      discount: 51,
      tax: 1,
      total: 51,
    })
  })
  it('allocates partial payments across two invoices once and holds cheques', () => {
    let s = start()
    for (let i = 0; i < 2; i++) s = apply(s, invoice(s))
    const p: Payloads['payment'] = {
      method: 'Cash',
      customerId: s.customers[0].id,
      amount: 90000,
      allocations: s.invoices.map((i) => ({ invoiceId: i.id, amount: 45000 })),
    }
    const cheque = newEvent(s, 'payment', {
      ...p,
      method: 'Cheque',
      photo: evidence.photo,
      backPhoto: evidence.photo,
      chequeNo: 'ABC',
      bank: 'Bank',
      branch: 'City',
      chequeDate: '2026-10-04',
    })
    s = apply(s, cheque)
    expect(s.customers[0].outstanding).toBe(176000)
    const pay = newEvent(s, 'payment', p)
    s = apply(apply(s, pay), pay)
    expect(s.invoices.map(balance)).toEqual([43000, 43000])
    expect(() => apply(s, newEvent(s, 'payment', p))).toThrow('allocation')
  })
  it('rejects unknown customers and separates damaged stock', () => {
    let s = start()
    const sale = invoice(s)
    expect(() => apply(s, { ...sale, payload: { ...sale.payload, customerId: 'other' } })).toThrow('assigned')
    s = apply(s, sale)
    const p = { invoiceId: sale.id, sku: 'N045', qty: 1, reason: 'Seal', damaged: true }
    expect(() => apply(s, newEvent(s, 'return', p))).toThrow('Photograph')
    s = apply(s, newEvent(s, 'return', { ...p, photo: evidence.photo }))
    expect(s.products[0].stock).toBe(16)
    s = apply(s, newEvent(s, 'return', { ...p, damaged: false }))
    expect(s.products[0].stock).toBe(17)
    expect(() => apply(s, newEvent(s, 'return', p))).toThrow('eligible')
  })
  it('keeps closing discrepancies out of vehicle balances and locks sales', () => {
    const s = start(),
      t = apply(
        s,
        newEvent(s, 'checkout', {
          ...evidence,
          stock: { ...stock, N045: 11 },
          cash: 100,
          remark: 'Variance',
        }),
      )
    expect(t.products[0].stock).toBe(18)
    expect(() => apply(t, invoice(t))).toThrow('Check in')
  })
})
