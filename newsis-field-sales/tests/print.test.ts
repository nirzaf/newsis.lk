import { expect, it } from 'vitest'
import { defaultPrinter } from '../packages/receipt'
import { invoiceHtml, printMarkup, receipt } from '../packages/print-layout'
import type { Snapshot } from '../packages/store'
import { sample } from '../packages/client'
import { setup, newEvent, apply, calculate } from '../packages/engine'

function fixture() {
  let state = setup(sample(true), 'device')
  state = apply(
    state,
    newEvent(state, 'checkin', {
      stock: Object.fromEntries(state.products.map((p) => [p.sku, p.stock])),
      latitude: 7,
      longitude: 80,
      accuracy: 5,
    }),
  )
  const lines = [
    { sku: 'N045', qty: 2, price: 45000, taxBps: 0, discountBps: 1000 },
    { sku: 'N045', qty: 1, price: 45000, taxBps: 0, discountBps: 0, freeIssue: true },
  ]
  const sale = newEvent(state, 'sale', {
    lines,
    customerId: 'training-0',
    reference: 'TEMP',
    cash: 10000,
    total: calculate(lines).total,
  })
  state = apply(state, sale)
  state.customers[0].name = '<script>bad()</script>'
  const data: Snapshot = { state, version: 1, queue: [] }
  return { data, id: sale.id }
}
it('chooses a single paired CX80B without guessing between nearby units', () => {
  const printer = { address: 'fixture', name: 'CX-80B' }
  expect(defaultPrinter([printer, { name: 'other', address: 'x' }])).toBe('fixture')
  expect(defaultPrinter([printer, { name: 'CX80B', address: 'x' }])).toBe('')
  expect(defaultPrinter([{ name: 'CX80Bpro', address: 'x' }])).toBe('')
})
it('uses separate continuous invoice and roll layouts with escaped customer data', () => {
  const { data, id } = fixture()
  const html = printMarkup(invoiceHtml(data, id, true), true, 80)
  expect(html).toContain('5.5in 11in')
  expect(html).toContain('COPY · DUPLICATE')
  expect(html).toContain('PROVISIONAL')
  expect(html).toContain('2 + 1 free')
  expect(html).toContain('Authorized Signature')
  expect(html).not.toContain('<script>')
  const slip = receipt(data, id)
  expect(slip).toContain('SALES INVOICE (Original)')
  expect(slip).toMatch(/Balance Amount +710\.00/)
  expect(printMarkup(slip, false, 80)).not.toContain('<script>')
  expect(receipt(data, id, true)).toContain('(Copy)')
})
it('prints an assigned ERP history copy from recorded totals, never recalculating a fractional price', () => {
  const { data } = fixture()
  const inv = data.state.invoices[0]
  inv.lines[0].qty = 1.5
  inv.lines[0].itemName = '<script>danger</script>'
  inv.serverDue = 0
  const print = invoiceHtml(data, inv.id, true)
  expect(print).toContain('COPY · ERPNext history')
  expect(print).toContain('810.00')
  expect(print).not.toContain('<script>')
  data.state.readOnly = true
  expect(() => invoiceHtml(data, inv.id, true)).toThrow('unavailable')
})

it('separates returns from payments without recording another sale', () => {
  const { data, id } = fixture()
  const invoice = data.state.invoices.find((i) => i.id === id)!
  invoice.returned = { N045: 1 }
  const n = data.state.events.length
  expect(receipt(data, id)).toMatch(/Total Return Value +405\.00/)
  expect(receipt(data, id)).toMatch(/Balance Amount +305\.00/)
  expect(data.state.events.length).toBe(n)
})
