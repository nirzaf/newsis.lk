import wordmark from '../newsis_field_sales/newsis_field_sales/public/invoice-wordmark.png?inline'
import { samplePage } from '../packages/print-sample'
import { printPreOrder } from '../apps/mobile/src/PreOrderPrint'
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context, type Desk } from '../apps/mobile/src/desk'
import { Receipt } from '../apps/mobile/src/Billing'
import { afterEach, expect, it, vi } from 'vitest'
import { defaultPrinter, printEvent, printSample, PrinterSettings } from '../packages/receipt'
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
      photo: 'data:image/jpeg;base64,YQ==',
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
  if (!data.state.policy) throw Error('Missing training policy')
  return { data, id: sale.id, policy: data.state.policy }
}
it('prints only the ERPNext number once confirmed and retains the offline ID internally', () => {
  const { data, id } = fixture()
  for (const output of [receipt(data, id), invoiceHtml(data, id)]) {
    expect(output).toContain('PROVISIONAL')
    expect(output).toContain('TEMP')
  }
  data.queue.push({ id, status: 'Synced', reference: 'INV-123' })
  const before = JSON.stringify(data)
  for (const copy of [false, true]) {
    for (const output of [receipt(data, id, copy, 58), receipt(data, id, copy, 80), invoiceHtml(data, id, copy)]) {
      expect(output).toContain('INV-123')
      expect(output).not.toMatch(/Local ref|TEMP/)
    }
  }
  expect(JSON.stringify(data)).toBe(before)
})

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
  expect(html).toContain('<td>2</td><td>1</td><td>450.00</td><td>900.00</td><td>10%</td><td>810.00</td>')
  expect(html).toContain('Sales Person Signature')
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
  const invoice = data.state.invoices.find((i) => i.id === id)
  if (!invoice) throw Error('Missing fixture sale')
  invoice.returned = { N045: 1 }
  const n = data.state.events.length
  expect(receipt(data, id)).toMatch(/Total Return Value +405\.00/)
  expect(receipt(data, id)).toMatch(/Balance Amount +305\.00/)
  expect(data.state.events.length).toBe(n)
})

it('keeps the balance at issue stable and prints an escaped bank instruction and QR', () => {
  const { data, id } = fixture()
  if (!data.state.policy) throw Error('Training policy unavailable')
  data.state.policy.bankDetails = 'Bank <instruction>'
  const first = receipt(data, id)
  expect(first).toContain('Previous outstanding')
  expect(first).toContain('Updated balance')
  expect(first).toContain('PROVISIONAL')
  data.state.customers[0].outstanding += 90000
  expect(receipt(data, id)).toBe(first)
  const bill = invoiceHtml(data, id)
  expect(bill).toContain('Bank &lt;instruction&gt;')
  expect(bill).toContain('aria-label="Document QR"')
  expect(bill).toContain('Updated balance')
})

const native = vi.hoisted(() => ({
  isAndroid: false,
  Native: { print: vi.fn(), invoice: vi.fn(), printers: vi.fn(), scanBle: vi.fn() },
}))
vi.mock('../plugins/native', () => native)
afterEach(() => {
  cleanup()
  localStorage.clear()
  native.isAndroid = false
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('Q113–115, Q118 prints one original, marks subsequent roll copies without a thermal QR', async () => {
  native.isAndroid = true
  const { data, id } = fixture()
  localStorage.setItem('ns-printer', 'printer-fixture')
  await printEvent(data, id)
  expect(native.Native.print).toHaveBeenCalledTimes(1)
  expect(native.Native.print).toHaveBeenCalledWith(
    expect.objectContaining({
      width: 80,
      duplicate: false,
      text: expect.stringContaining('PROVISIONAL'),
    }),
  )
  data.queue.push({ id, status: 'Synced', reference: 'INV-9' })
  await printEvent(data, id)
  expect(native.Native.print.mock.calls[1][0]).toMatchObject({ duplicate: true, text: expect.stringContaining('INV-9') })
  expect(native.Native.print.mock.calls[1][0]).not.toHaveProperty('qr')
  expect(native.Native.print.mock.calls[1][0].text).not.toContain('PROVISIONAL')
  await printEvent(data, id, false, 'invoice')
  expect(native.Native.invoice.mock.calls[0][0].html).toContain('COPY · DUPLICATE')
})

it('Q113–115, Q120 sends a single Epson job with the configured copies and one QR per copy', async () => {
  native.isAndroid = true
  const { data, id, policy } = fixture()
  Object.assign(policy, { printer: 'Epson LQ-310', copies: 3, bankDetails: 'Training <bank>' })
  await printEvent(data, id)
  expect(native.Native.print).not.toHaveBeenCalled()
  expect(native.Native.invoice).toHaveBeenCalledTimes(1)
  const html = native.Native.invoice.mock.calls[0][0].html
  expect(html.match(/Original/g)).toHaveLength(1)
  expect(html.match(/COPY · DUPLICATE/g)).toHaveLength(2)
  expect(html.match(/aria-label="Document QR"/g)).toHaveLength(3)
  expect(html).toContain('Training &lt;bank&gt;')
  expect(html).toContain('Training rep')
  expect(printMarkup(invoiceHtml(data, id), true, 210)).toContain('210mm 11in')
  await printEvent(data, id, true)
  expect(native.Native.invoice.mock.calls[1][0].html.match(/COPY · DUPLICATE/g)).toHaveLength(1)
})

it('Q114–115 leaves partially printed sets marked as copies after a Bluetooth failure', async () => {
  native.isAndroid = true
  const { data, id, policy } = fixture()
  Object.assign(policy, { printer: 'CX80B', copies: 3, paperWidth: 58 })
  native.Native.printers.mockResolvedValue({ printers: [{ name: 'CX80B', address: 'test' }] })
  native.Native.print.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Disconnected'))
  await expect(printEvent(data, id)).rejects.toThrow('Disconnected')
  expect(native.Native.print.mock.calls.map(([p]) => [p.width, p.duplicate])).toEqual([
    [58, false],
    [58, true],
  ])
  localStorage.setItem('ns-paper', '80')
  await printEvent(data, id)
  expect(native.Native.print.mock.calls[2][0]).toMatchObject({ width: 80, duplicate: true })
  expect(native.Native.print).toHaveBeenCalledTimes(3)
})

it('Q116–117 prints balances using applied tender order, excluding unallocated advances and unverified bank funds', () => {
  const { data, id } = fixture()
  const bank = {
    method: 'Bank' as const,
    bankId: 'Training Bank',
    amount: 20000,
    referenceNo: 'private-proof',
    photo: 'data:image/jpeg;base64,YQ==',
  }
  const cheque = {
    method: 'Cheque' as const,
    bankId: 'Training Bank',
    amount: 30000,
    chequeNo: 'private-cheque',
    branch: 'Sample',
    chequeDate: '2026-01-01',
    photo: bank.photo,
    backPhoto: bank.photo,
  }
  const collection = newEvent(data.state, 'payment', {
    method: 'Split',
    customerId: 'training-0',
    amount: 60000,
    advance: 20000,
    allocations: [{ invoiceId: id, amount: 40000 }],
    payments: [{ method: 'Cash', amount: 10000 }, bank, cheque],
  })
  data.state = apply(data.state, collection)
  const text = receipt(data, collection.id)
  expect(text).toMatch(/Previous outstanding +710\.00/)
  expect(text).toMatch(/Updated balance +510\.00/)
  expect(text).toMatch(/Customer advance +200\.00/)
  expect(text).not.toMatch(/private-proof|private-cheque|base64/)
  expect(text).toContain('pending verification')
})

it('Q119 blocks printing outside the assigned route and in browse-only mode before opening a printer', async () => {
  native.isAndroid = true
  const { data, id } = fixture()
  data.state.readOnly = true
  await expect(printEvent(data, id)).rejects.toThrow('unavailable')
  data.state.readOnly = false
  data.state.customers = []
  expect(() => receipt(data, id)).toThrow('assigned route')
  await expect(printEvent(data, id, false, 'invoice')).rejects.toThrow('assigned route')
  expect(native.Native.printers).not.toHaveBeenCalled()
  expect(native.Native.invoice).not.toHaveBeenCalled()
})

it('Q119 allows minimal confirmed summaries only for an assigned customer with permission and explicit confirmation', () => {
  const { data, policy } = fixture()
  const share = vi.fn()
  vi.stubGlobal('navigator', { share })
  const consent = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const inv = data.state.invoices[0]
  const show = (id: string) => {
    cleanup()
    const value: Desk = {
      ...data,
      online: true,
      syncing: false,
      demo: true,
      busy: false,
      cart: { customerId: '', lines: [] },
      dispatch: vi.fn(),
      saveDraft: vi.fn(),
      chooseRoute: vi.fn(),
      sync: vi.fn(),
      logout: vi.fn(),
      print: vi.fn(),
      go: vi.fn(),
      back: vi.fn(),
      done: vi.fn(),
      update: vi.fn(),
      run: (action) => void action(),
    }
    render(createElement(Context.Provider, { value }, createElement(Receipt, { id, fresh: false })))
    return screen.queryByRole('button', { name: /WhatsApp or email/ })
  }
  const clickShare = (id: string) => {
    show(id)
    fireEvent.click(screen.getByRole('button', { name: /WhatsApp or email/ }))
  }
  expect(show(inv.id)).toBeNull()
  policy.share = true
  clickShare(inv.id)
  expect(share).not.toHaveBeenCalled()
  consent.mockReturnValue(true)
  clickShare(inv.id)
  expect(share.mock.calls[0][0]).toEqual({
    text: 'NEWSIS TRAINING ONLY · Invoice TRAINING-INV-001 · LKR 810.00',
  })
  data.state.readOnly = true
  expect(show(inv.id)).toBeNull()
  data.state.readOnly = false
  const payment = newEvent(data.state, 'payment', {
    customerId: 'training-0',
    method: 'Cash',
    amount: 10000,
    allocations: [],
    advance: 10000,
  })
  data.state = apply(data.state, payment)
  expect(show(payment.id)).toBeNull()
  data.queue.push({ id: payment.id, status: 'Synced', reference: 'REC-1' })
  expect(receipt(data, payment.id, true)).not.toContain('Local ref')
  expect(receipt(data, payment.id, true)).not.toContain(payment.id)
  clickShare(payment.id)
  expect(share.mock.calls[1][0]).toEqual({
    title: 'NEWSIS receipt',
    text: 'NEWSIS TRAINING ONLY · Receipt REC-1 · LKR 100.00',
  })
  data.state.customers = []
  expect(show(payment.id)).toBeNull()
  expect(show(inv.id)).toBeNull()
})

it('Q116–118 separates confirmed cash and return credit from a pending cheque at checkout', () => {
  const { data, id } = fixture()
  const event = data.state.events.find((e) => e.id === id)
  if (event?.type !== 'sale') throw Error('Missing sale')
  event.previousBalance = 20000
  event.payload.returnCredit = { note: 'credit', amount: 5000 }
  const photo = 'data:image/jpeg;base64,YQ=='
  event.payload.payments = [
    {
      method: 'Cheque',
      amount: 25000,
      branch: 'sample',
      bankId: 'Training Bank',
      chequeDate: '2026-01-01',
      chequeNo: 'private',
      photo,
      backPhoto: photo,
    },
  ]
  const invoice = data.state.invoices.find((i) => i.id === id)
  if (!invoice) throw Error('Missing invoice')
  invoice.paid = 15000
  const slip = receipt(data, id)
  expect(slip).toMatch(/Previous outstanding +200\.00/)
  expect(slip).toMatch(/Updated balance +610\.00/)
  expect(slip).toMatch(/Balance Amount +660\.00/)
  expect(slip).toMatch(/Includes return credit +50\.00/)
  expect(slip).toMatch(/Cheque pending verification +250\.00/)
  const bill = invoiceHtml(data, id)
  expect(bill).toContain(`<img alt="NEWSIS" src="${wordmark}">`)
  expect(bill.replace(wordmark, '')).not.toMatch(/private|base64|<img[^>]*src="[^"]/i)
  delete event.previousBalance
  expect(invoiceHtml(data, id)).toContain('Unavailable on this record')
})

it('prints isolated demo sales and collections on Android without touching real print history', async () => {
  native.isAndroid = true
  native.Native.printers.mockResolvedValue({ printers: [{ name: 'CX80B', address: 'fixture' }] })
  for (const width of [58, 80] as const) {
    for (const kind of ['sale', 'collection'] as const) {
      await printSample(kind, width)
      const job = native.Native.print.mock.calls.at(-1)?.[0]
      expect(job).toMatchObject({ width, address: 'fixture', duplicate: false })
      expect(job).not.toHaveProperty('qr')
      expect(job.text).toMatch(/TEST-/)
      expect(job.text).toContain('SAMPLE - NO COMMERCIAL VALUE')
      expect(job.text).not.toMatch(/Original|PROVISIONAL/)
      expect(job.text).toContain('-'.repeat(width === 58 ? 30 : 42))
      expect(job.text).toContain(kind === 'sale' ? '2,403.00' : '903.00')
    }
  }
  expect(native.Native.print).toHaveBeenCalledTimes(4)
  await printSample('invoice', 58)
  await printSample('sheet-collection', 58)
  expect(native.Native.invoice).toHaveBeenCalledTimes(2)
  for (const [job] of native.Native.invoice.mock.calls) {
    expect(job.html).toContain('5.5in 11in')
    expect(job.html).toContain('SAMPLE - NO COMMERCIAL VALUE')
    expect(job.html).not.toContain('Original')
    expect(job.html.match(/aria-label="Document QR"/g)).toHaveLength(1)
  }
  expect(native.Native.invoice.mock.calls[0][0].html).toContain('2,403.00')
  expect(native.Native.invoice.mock.calls[1][0].html).toContain('COLLECTION RECEIPT')
  expect(localStorage.length).toBe(0)
})

it('does not guess or retry when no unique printer is paired', async () => {
  native.isAndroid = true
  native.Native.printers.mockResolvedValue({ printers: [] })
  await expect(printSample('sale', 80)).rejects.toThrow(/paired printer/)
  expect(native.Native.print).not.toHaveBeenCalled()
  expect(localStorage.length).toBe(0)
})

it('sends an explicit CX80B receipt directly even when the company default is Epson', async () => {
  native.isAndroid = true
  const { data, id, policy } = fixture()
  Object.assign(policy, { printer: 'Epson LQ-310', copies: 1 })
  localStorage.setItem('ns-printer', 'cx80b-paired')
  await printEvent(data, id, false, 'receipt')
  expect(native.Native.print).toHaveBeenCalledWith(expect.objectContaining({
    address: 'cx80b-paired', width: 80, text: expect.stringContaining('Payment Summary'),
  }))
  expect(native.Native.invoice).not.toHaveBeenCalled()
})

it('recognizes MPT-III on Classic but never guesses between two printers', () => {
  const mpt = { name: 'MPT-III', address: 'fixture' }
  expect(defaultPrinter([mpt])).toBe('fixture')
  expect(defaultPrinter([mpt, { name: 'CX80B', address: 'second' }])).toBe('')
})

it('only sends Android samples to BLE after explicit selection', async () => {
  native.isAndroid = true
  native.Native.scanBle.mockResolvedValue({ printers: [{ name: 'MPT-III', address: 'BLE:fixture' }] })
  render(createElement(PrinterSettings, {}))
  fireEvent.click(screen.getByText('Find BLE printer'))
  const result = await screen.findByText(/BLE · MPT-III/)
  expect(localStorage.getItem('ns-printer')).toBeNull()
  fireEvent.click(result)
  await printSample('sale', 80)
  expect(native.Native.print).toHaveBeenCalledWith(expect.objectContaining({ address: 'BLE:fixture', width: 80 }))
  expect(native.Native.printers).not.toHaveBeenCalled()
})

function preOrderFixture() {
  const { data, policy } = fixture()
  const lines = [
    { sku: 'N045', qty: 2, price: 45000, taxBps: 0, discountBps: 1000 },
    { sku: 'N045', qty: 1, price: 45000, taxBps: 0, discountBps: 0, freeIssue: true },
  ]
  const order = newEvent(data.state, 'order', {
    customerId: 'training-0', lines, total: calculate(lines).total,
    special: false, delivery: '2027-01-02', reason: 'Side door\nonly\x1b',
  })
  order.createdAt = '2026-12-31T21:00:00Z'
  data.state.events.push(order)
  return { data, policy, order, id: order.id }
}

it.each([58, 80] as const)('prints a %i mm Pre Order and reprints with the synced reference', async (width) => {
  native.isAndroid = true
  const { data, policy, id } = preOrderFixture()
  Object.assign(policy, { printer: 'Epson LQ-310', paperWidth: width, creditSales: false, copies: 3 })
  localStorage.setItem('ns-printer', 'BLE:fixture')
  data.queue.push({ id, status: 'Pending', reference: 'stale' })
  const before = JSON.stringify(data)
  await printPreOrder(data, id, false)
  expect(JSON.stringify(data)).toBe(before)
  expect(native.Native.print).toHaveBeenCalledTimes(1)
  const job = native.Native.print.mock.calls[0][0]
  expect(job).toMatchObject({ address: 'BLE:fixture', width, duplicate: false })
  const text: string = job.text
  const columns = width === 58 ? 30 : 42
  expect(text.split('\n').every((line) => line.length <= columns)).toBe(true)
  expect(text.replaceAll('\n', '')).toContain(id)
  const flat = text.replace(/\s+/g, ' ')
  for (const value of [
    'Newsis Ceylon Herbal (Pvt) Ltd.', 'PRE ORDER CONFIRMATION', '(Original)', 'Sync: Pending Sync',
    'Customer: <script>bad()</script>', 'Sales rep: Training rep', 'Order date: 2027-01-01',
    'Requested delivery: 2027-01-02', 'N045', 'Qty 2 x LKR 450.00', 'Qty 1 FREE ISSUE', 'Discount: 10%',
    'Total discount: LKR 90.00', 'Estimated order total: LKR 810.00', 'Notes: Side door only',
    'Order confirmation only. No invoice issued or payment received for this order.',
  ]) expect(flat).toContain(value)
  expect(text).not.toContain('\x1b')
  expect(text).not.toMatch(/stale|Payment Summary|Balance Amount|SALES INVOICE/)
  data.queue[0] = { id, status: 'Synced', reference: 'SO-123' }
  await printPreOrder(data, id, false)
  const second = native.Native.print.mock.calls[1][0]
  expect(second.duplicate).toBe(true)
  expect(second.text).toContain('(Copy)')
  expect(second.text).toContain('Sales Order: SO-123')
  expect(second.text.replaceAll('\n', '')).not.toContain(id)
  expect(second.text).toContain('Sync: Synced')
  expect(native.Native.invoice).not.toHaveBeenCalled()
})

it('keeps a failed Bluetooth confirmation marked as a copy on retry', async () => {
  native.isAndroid = true
  const { data, id } = preOrderFixture()
  native.Native.printers.mockResolvedValue({ printers: [{ name: 'CX80B', address: 'fixture' }] })
  native.Native.print.mockRejectedValueOnce(new Error('Disconnected'))
  await expect(printPreOrder(data, id, false)).rejects.toThrow('Disconnected')
  await printPreOrder(data, id, false)
  expect(native.Native.print.mock.calls.map(([job]) => job.duplicate)).toEqual([false, true])
})

it('rejects legacy orders, reviews and inaccessible records before printer discovery', async () => {
  native.isAndroid = true
  const { data, order, id } = preOrderFixture()
  order.payload.special = true
  await expect(printPreOrder(data, id, true)).rejects.toThrow('saved Pre Order')
  order.payload.special = false
  order.payload.review = 'cancel_order'
  await expect(printPreOrder(data, id, false)).rejects.toThrow('saved Pre Order')
  delete order.payload.review
  data.state.readOnly = true
  await expect(printPreOrder(data, id, false)).rejects.toThrow('unavailable')
  data.state.readOnly = false
  data.state.customers = []
  await expect(printPreOrder(data, id, false)).rejects.toThrow('assigned route')
  expect(native.Native.printers).not.toHaveBeenCalled()
  expect(native.Native.print).not.toHaveBeenCalled()
})

it.each([58, 80])('keeps the stacked POS invoice within %i mm and separates signature lines', width => {
  const { text } = samplePage('sale', width)
  expect(text.split('\n').every(line => line.length <= (width === 58 ? 30 : 42))).toBe(true)
  expect(text).toMatch(/Invoice No[^]*Sales Territory[^]*Customer Name[^]*Description[^]*Total No of Items[^]*Total Net Value[^]*Net Invoice Value[^]*Payment Summary[^]*Customer Signature and Seal[^]*Sales Person Signature/)
  expect(text).toContain('2,403.00')
  expect(text).toContain('1,403.00')
})
