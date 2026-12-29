import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { sample } from '../packages/client'
import { setup, apply, newEvent, balance } from '../packages/engine'
import { operatingBalance, lastChequeDate, paymentTotals, type PaymentLine } from '../packages/payments'
import { CheckoutPayment } from '../apps/mobile/src/CheckoutPayment'
import { Collections, oldestFirst } from '../apps/mobile/src/Collections'
import { Context, type Desk, sessionTotals } from '../apps/mobile/src/desk'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const photo = 'data:image/jpeg;base64,YWJj'
vi.mock('../apps/mobile/src/Capture', () => ({
  Photo: ({ label, onChange }: { label: string; onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange(photo)}>
      {label}
    </button>
  ),
}))
const card = { method: 'Card', amount: 10000, referenceNo: 'TX-321' } as const
const cheque = {
  method: 'Cheque',
  amount: 15000,
  bankId: 'Training Bank',
  branch: 'City',
  chequeNo: 'T7',
  chequeDate: '2026-12-01',
  photo,
  backPhoto: photo,
} as const
const bank = {
  method: 'Bank',
  amount: 10000,
  bankId: 'Training Bank',
  referenceNo: 'Transfer-65',
  photo,
} as const
const sale = {
  customerId: 'training-0',
  total: 45000,
  cash: 10000,
  reference: '',
  lines: [{ sku: 'N045', qty: 1, price: 45000, taxBps: 0, discountBps: 0 }],
}
function shift() {
  const s = setup(sample(), 'training-device')
  const started = apply(
    s,
    newEvent(s, 'checkin', {
      stock: { N045: 18, N066: 12, N061: 24 },
      latitude: 7,
      longitude: 80,
      accuracy: 5,
      photo,
    }),
  )
  if (!s.policy) throw new Error('Missing training policy')
  started.policy = {
    ...s.policy,
    banks: ['Training Bank', 'Example Bank'],
    checkoutMethods: ['Bank', 'Cheque', 'Card'],
    splitPayments: true,
    cardEnabled: true,
  }
  return started
}

it('keeps sale cash separate, retains all evidence on replay and reserves credit for uncleared lines', () => {
  const s = shift()
  const event = newEvent(s, 'sale', { ...sale, payments: [cheque, { ...bank, amount: 20000 }] })
  const next = apply(s, event)
  expect(next.invoices[0].paid).toBe(10000)
  expect(next.customers[0]).toMatchObject({ serverDue: 0, outstanding: 35000 })
  expect(paymentTotals(event.payload)).toEqual({ cash: 10000, other: 35000 })
  expect(sessionTotals(next)).toMatchObject({ cash: 10000, other: 35000, sales: 45000 })
  const restored = JSON.parse(JSON.stringify(next))
  expect(apply(restored, event)).toBe(restored)
  expect(restored.events.at(-1).payload.payments[0].backPhoto).toBe(photo)
  s.customers[0].creditLimit = 34000
  expect(apply(s, event).customers[0].outstanding).toBe(35000)
  expect(operatingBalance(next.customers[0])).toBe(20000)
  expect(() => apply({ ...s, online: false }, event)).toThrow('offline')
  expect(paymentTotals({ ...sale, payments: [card] })).toEqual({ cash: 10000, other: 10000 })
  expect(() => apply(s, newEvent(s, 'sale', { ...sale, payments: [card] }))).toThrow('Card')
  expect(() =>
    apply(s, newEvent(s, 'payment', { ...card, customerId: sale.customerId, allocations: [] })),
  ).toThrow('Card')
})

it('rejects missing approvals, malformed evidence, duplicate methods and excess totals', () => {
  const s = shift()
  const checkout = (payments: unknown, cash = 0) =>
    apply(s, newEvent(s, 'sale', { ...sale, cash, payments: payments as PaymentLine[] }))
  for (const invalid of [
    [],
    [bank, bank],
    [{ ...bank, amount: 45001 }],
    [{ ...bank, photo: '' }],
    [{ ...cheque, bankId: 'Unknown' }],
    [{ ...cheque, backPhoto: '' }],
    [{ ...cheque, chequeDate: '2026-02-30' }],
    [{ ...bank, referenceNo: '' }],
    [{ ...card, photo }],
    [{ ...card, referenceNo: '9'.repeat(16) }],
    [{ ...card, amount: 1.5 }],
    [{ method: 'Cash', amount: 1 }],
  ])
    expect(() => checkout(invalid)).toThrow()
  if (!s.policy) throw new Error('Missing training policy')
  s.policy.splitPayments = false
  expect(() => checkout([cheque], 1)).toThrow('Split')
  expect(() => checkout([cheque, bank])).toThrow('Split')
  s.policy.cardEnabled = false
  expect(() => checkout([card])).toThrow('Card')
  s.policy.checkoutMethods = []
  expect(() => checkout([bank])).toThrow('approved')
  expect(s.products[0].stock).toBe(18)
})

it('distributes cash across allocations first, never projecting a reviewed payment as collected cash', () => {
  let state = shift()
  for (let n = 0; n < 2; n++) state = apply(state, newEvent(state, 'sale', sale))
  const allocations = state.invoices.map((i) => ({ invoiceId: i.id, amount: 15000 }))
  const p = {
    customerId: sale.customerId,
    method: 'Split' as const,
    amount: 30000,
    allocations,
    payments: [{ method: 'Cash' as const, amount: 20000 }, bank],
  }
  const event = newEvent(state, 'payment', p)
  const next = apply(state, event)
  expect(next.invoices.map(balance)).toEqual([20000, 30000])
  expect(next.customers[0].outstanding).toBe(50000)
  expect(sessionTotals(next)).toMatchObject({ cash: 40000, other: 10000 })
  expect(apply(next, event)).toBe(next)
  expect(() => apply(state, newEvent(state, 'payment', { ...p, allocations: allocations.slice(1) }))).toThrow(
    'entire',
  )
  expect(() =>
    apply(state, newEvent(state, 'payment', { ...p, payments: [...p.payments].reverse() })),
  ).toThrow('cash first')
  expect(() => apply(state, newEvent(state, 'payment', { ...p, amount: 29999 }))).toThrow('match')
  if (!state.policy) throw new Error('Missing training policy')
  state.policy.splitPayments = false
  expect(() => apply(state, event)).toThrow('Split')
})

function page(collection = false, approved = true, configure?: (s: ReturnType<typeof shift>) => void) {
  const s = shift()
  if (s.policy && !approved)
    s.policy = { ...s.policy, cardEnabled: false, splitPayments: false, checkoutMethods: [] }
  const state = collection ? apply(s, newEvent(s, 'sale', sale)) : s
  configure?.(state)
  const dispatch = vi.fn().mockResolvedValue({ id: 'local' })
  const desk = {
    state,
    cart: { customerId: sale.customerId, lines: sale.lines },
    queue: [],
    online: true,
    busy: false,
    dispatch,
    done: vi.fn(),
    run: (fn: () => Promise<void>) => fn(),
    update: vi.fn(),
  } as unknown as Desk
  render(
    <Context.Provider value={desk}>
      {collection ? (
        <Collections initial={sale.customerId} />
      ) : (
        <CheckoutPayment total={sale.total} customer={state.customers[0]}>
          Summary
        </CheckoutPayment>
      )}
    </Context.Provider>,
  )
  return dispatch
}
const field = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const button = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement

it('keeps legacy checkout and only exposes approved options', () => {
  const dispatch = page(false, false)
  expect(screen.queryByText('Card')).toBeNull()
  expect(screen.queryByText('Cheque')).toBeNull()
  expect(screen.queryByLabelText(/Add payment/)).toBeNull()
  fireEvent.click(button(/^Mixed$/))
  field(/Cash received/, '451')
  expect(button(/Confirm sale/).disabled).toBe(true)
  field(/Cash received/, '175')
  fireEvent.click(button(/Confirm sale/))
  expect(dispatch).toHaveBeenCalledWith('sale', { ...sale, cash: 17500 })
})

it('shows the previous ERP balance and projected totals and requires proof before queuing one bank split', () => {
  const dispatch = page()
  fireEvent.click(button(/^Mixed$/))
  field(/Cash received/, '175')
  expect(screen.queryByRole('option', { name: 'Card' })).toBeNull()
  field(/Add payment method/, 'Bank')
  expect(screen.getByText(/Previous ERP outstanding/).textContent).toContain('0.00')
  expect(screen.getByText(/Projected customer balance/).textContent).toContain('0.00')
  expect(screen.getByText(/On credit/).textContent).toContain('275.00')
  field(/^Bank$/, 'Training Bank')
  field(/Transfer reference/, bank.referenceNo)
  expect(button(/Confirm sale/).disabled).toBe(true)
  fireEvent.click(button(/Photograph transfer receipt/))
  fireEvent.click(button(/Confirm sale/))
  expect(dispatch).toHaveBeenCalledWith('sale', {
    ...sale,
    cash: 17500,
    payments: [{ ...bank, amount: 27500 }],
  })
})

it('filters bank masters and requires cheque evidence before recording a partial collection', () => {
  page(true)
  field(/Allocate to/, '25')
  fireEvent.click(button(/^Cheque$/))
  field(/Search banks/, 'train')
  const select = screen.getByRole('combobox', { name: 'Bank' })
  expect(within(select).queryByText('Example Bank')).toBeNull()
  fireEvent.change(select, { target: { value: 'Training Bank' } })
  field(/Branch/, 'City')
  field(/Cheque number/, 'T7')
  field(/Cheque date/, '2026-12-01')
  expect(button(/Record payment/).disabled).toBe(true)
  expect(screen.getByText(/front photo, back photo/)).toBeTruthy()
  fireEvent.click(button(/Change bank/))
  expect(screen.getByRole('combobox', { name: 'Bank' })).toBeTruthy()
})

it('submits one split collection with the exact partial allocation and no advance', () => {
  const dispatch = page(true)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  field(/Allocate to/, '125')
  field(/Add payment method/, 'Bank')
  field(/Cash received/, '25')
  field(/Bank amount/, '100')
  field(/^Bank$/, 'Training Bank')
  field(/Transfer reference/, bank.referenceNo)
  fireEvent.click(button(/Photograph transfer receipt/))
  field(/Unallocated customer advance/, '50')
  expect(button(/Record payment/).disabled).toBe(true)
  field(/Unallocated customer advance/, '')
  fireEvent.click(button(/Record payment/))
  expect(dispatch).toHaveBeenCalledWith('payment', {
    method: 'Split',
    amount: 12500,
    customerId: sale.customerId,
    allocations: [{ invoiceId: expect.any(String), amount: 12500 }],
    payments: [{ method: 'Cash', amount: 2500 }, bank],
  })
})

it('uses the collection date in Colombo for both cheque limits and replay', () => {
  const stamp = '2025-12-31T18:30:00Z'
  expect(lastChequeDate(stamp)).toBe('2026-05-01')
  expect(lastChequeDate('2025-12-31T18:29:59Z')).toBe('2026-04-30')
  const state = shift()
  const event = newEvent(state, 'payment', {
    ...cheque,
    customerId: sale.customerId,
    chequeDate: '2026-05-01',
    allocations: [],
  })
  event.createdAt = stamp
  expect(apply(state, event).customers[0].pendingAdvance).toBe(cheque.amount)
  event.payload.chequeDate = '2026-05-02'
  expect(() => apply(state, event)).toThrow('period')
  if (!state.policy) throw new Error('Missing settings')
  state.policy.chequeDays = 30
  event.payload.chequeDate = '2026-02-01'
  expect(() => apply(state, event)).toThrow('period')
})

it('allows over-limit online sales, blocks independent credit holds and preserves cash sales', () => {
  const dispatch = page(false, true, (s) => {
    s.customers[0].creditLimit = 1
  })
  fireEvent.click(button(/^Credit$/))
  expect(screen.getByText('Over credit limit').textContent).toContain('449.99')
  expect(button(/Confirm sale/).disabled).toBe(false)
  fireEvent.click(button(/Confirm sale/))
  expect(dispatch).toHaveBeenCalledTimes(1)
  {
    const s = shift()
    s.customers[0].bouncedCheque = true
    expect(() => apply(s, newEvent(s, 'sale', sale))).toThrow()
    expect(apply(s, newEvent(s, 'sale', { ...sale, cash: sale.total })).invoices[0].paid).toBe(sale.total)
  }
})

it('limits approved return credit to the selected customer and reduces cash due', () => {
  const dispatch = page(false, true, (s) => {
    if (s.policy)
      s.policy.returnCredits = [
        { customerId: sale.customerId, note: 'CN', amount: 15000 },
        { customerId: 'other', note: 'PRIVATE', amount: 10000 },
      ]
  })
  expect(screen.queryByText(/PRIVATE/)).toBeNull()
  field(/Approved return credit/, 'CN')
  fireEvent.click(button(/Confirm sale/))
  expect(dispatch).toHaveBeenCalledWith('sale', {
    ...sale,
    cash: 30000,
    returnCredit: { note: 'CN', amount: 15000 },
  })
})

it('allocates oldest first, reserves pending cheques, and carries excess into a confirmed advance', () => {
  let s = shift()
  for (let i = 0; i < 2; i++) s = apply(s, newEvent(s, 'sale', sale))
  const [first, second] = s.invoices
  first.createdAt = '2026-10-01T00:00:00Z'
  second.createdAt = '2026-11-01T00:00:00Z'
  first.pendingCheque = 10000
  expect(oldestFirst([second, first], 30000)).toEqual({
    selection: { [first.id]: '250.00', [second.id]: '50.00' },
    advance: '',
  })
  expect(oldestFirst([second, first], 61000).advance).toBe('10.00')
  const dispatch = page(true)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  field(/Amount received/, '400')
  expect((screen.getByLabelText(/Allocate to/) as HTMLInputElement).value).toBe('350.00')
  field(/Allocate to/, '300')
  expect(button(/Record payment/).disabled).toBe(true)
  field(/Unallocated customer advance/, '100')
  fireEvent.click(button(/Record payment/))
  expect(dispatch).toHaveBeenCalledWith(
    'payment',
    expect.objectContaining({
      amount: 40000,
      advance: 10000,
      allocations: [{ invoiceId: expect.any(String), amount: 30000 }],
    }),
  )
})

it('takes a cash advance with no invoice and replays it once; blocks unapproved advances', () => {
  const s = shift()
  const event = newEvent(s, 'payment', {
    customerId: sale.customerId,
    method: 'Cash',
    amount: 1234,
    advance: 1234,
    allocations: [],
  })
  const held = apply(s, event)
  expect(held.customers[0]).toMatchObject({ pendingAdvance: 1234, outstanding: 0 })
  expect(apply(held, event)).toBe(held)
  if (!s.policy) throw new Error('Missing policy')
  s.policy.advances = false
  expect(() => apply(s, event)).toThrow('disabled')
})

it('keeps excess on split collections as pending customer credit without reserving it against the invoice', () => {
  const s = shift()
  const saleEvent = newEvent(s, 'sale', sale)
  const previous = apply(s, saleEvent)
  const event = newEvent(previous, 'payment', {
    method: 'Split',
    customerId: sale.customerId,
    amount: 30000,
    advance: 5000,
    allocations: [{ invoiceId: saleEvent.id, amount: 25000 }],
    payments: [{ method: 'Cash', amount: 15000 }, cheque],
  })
  const next = apply(previous, event)
  expect(next.customers[0]).toMatchObject({ outstanding: 20000, pendingCheque: 10000, pendingAdvance: 5000 })
  expect(next.invoices[0]).toMatchObject({ paid: 25000, pendingCheque: 10000 })
  expect(operatingBalance(next.customers[0])).toBe(10000)
  expect(apply(next, event)).toBe(next)
  expect(() => apply(previous, { ...event, payload: { ...event.payload, advance: 4999 } })).toThrow('advance')
})

it('requires full payment when credit is disabled and still accepts verified inputs for a split', () => {
  const dispatch = page(false, true, (s) => {
    if (s.policy) s.policy.creditSales = false
  })
  expect(screen.queryByRole('button', { name: 'Credit' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Mixed' })).toBeNull()
  expect(button(/Confirm sale/).disabled).toBe(false)
  field(/Add payment method/, 'Bank')
  field(/Cash received/, '175')
  field(/Bank amount/, '274.99')
  field(/^Bank$/, 'Training Bank')
  field(/Transfer reference/, bank.referenceNo)
  fireEvent.click(button(/Photograph transfer receipt/))
  expect(button(/Confirm sale/).disabled).toBe(true)
  expect(dispatch).not.toHaveBeenCalled()
  field(/Bank amount/, '275')
  fireEvent.click(button(/Confirm sale/))
  expect(dispatch).toHaveBeenCalledWith('sale', { ...sale, cash: 17500, payments: [{ ...bank, amount: 27500 }] })
})

it('10 searches approved cheque banks by initials without offering transfer-only banks', () => {
  page(true, true, (s) => {
    if (!s.policy) throw Error('Missing policy')
    s.policy.banks = ['Bank of Ceylon', 'Hatton National Bank PLC', 'Other']
    s.policy.chequeBanks = s.policy.banks.slice(0, 2)
  })
  fireEvent.click(button(/^Cheque$/))
  const picker = screen.getByRole('combobox', { name: 'Bank' })
  expect(within(picker).queryByText('Other')).toBeNull()
  expect(within(picker).getByText('Bank of Ceylon')).toBeTruthy()
  field(/Search banks/, 'hnb')
  expect(within(picker).queryByText('Bank of Ceylon')).toBeNull()
  expect(within(picker).getByText('Hatton National Bank PLC')).toBeTruthy()
})

it('11 retains offline cheque details once and rejects new collections after approval is removed', () => {
  const s = shift()
  const state = { ...apply(s, newEvent(s, 'sale', sale)), online: false }
  const payload = { ...cheque, customerId: sale.customerId, allocations: [{ invoiceId: state.invoices[0].id, amount: cheque.amount }] }
  const event = newEvent(state, 'payment', payload)
  const restored = JSON.parse(JSON.stringify(apply(state, event)))
  expect(restored.events.at(-1).payload).toMatchObject(payload)
  expect(apply(restored, event)).toBe(restored)
  if (!state.policy) throw Error('Missing policy')
  state.policy.chequeBanks = []
  expect(() => apply(state, newEvent(state, 'payment', payload))).toThrow('bank')
})
