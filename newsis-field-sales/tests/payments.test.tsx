import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { sample } from '../packages/client'
import { setup, apply, newEvent, balance } from '../packages/engine'
import { paymentTotals, type PaymentLine } from '../packages/payments'
import { CheckoutPayment } from '../apps/mobile/src/CheckoutPayment'
import { Collections } from '../apps/mobile/src/Collections'
import { Context, type Desk, sessionTotals } from '../apps/mobile/src/desk'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const photo = 'data:image/jpeg;base64,YWJj'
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
  const event = newEvent(s, 'sale', { ...sale, payments: [cheque, bank, card] })
  const next = apply(s, event)
  expect(next.invoices[0].paid).toBe(10000)
  expect(next.customers[0]).toMatchObject({ serverDue: 0, outstanding: 35000 })
  expect(paymentTotals(event.payload)).toEqual({ cash: 10000, other: 35000 })
  expect(sessionTotals(next)).toMatchObject({ cash: 10000, other: 35000, sales: 45000 })
  const restored = JSON.parse(JSON.stringify(next))
  expect(apply(restored, event)).toBe(restored)
  expect(restored.events.at(-1).payload.payments[0].backPhoto).toBe(photo)
  s.customers[0].creditLimit = 34000
  expect(() => apply(s, event)).toThrow('Credit')
})

it('rejects missing approvals, malformed evidence, duplicate methods and excess totals', () => {
  const s = shift()
  const checkout = (payments: unknown, cash = 0) =>
    apply(s, newEvent(s, 'sale', { ...sale, cash, payments: payments as PaymentLine[] }))
  for (const invalid of [
    [],
    [bank, bank],
    [{ ...card, amount: 45001 }],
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

function page(collection = false, approved = true) {
  const s = shift()
  if (s.policy && !approved) s.policy = { ...s.policy, cardEnabled: false, splitPayments: false, checkoutMethods: [] }
  const state = collection ? apply(s, newEvent(s, 'sale', sale)) : s
  const dispatch = vi.fn().mockResolvedValue({ id: 'local' })
  const desk = {
    state,
    cart: { customerId: sale.customerId, lines: sale.lines },
    queue: [],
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

it('shows the previous ERP balance and projected totals and queues one card split without a photo', () => {
  const dispatch = page()
  fireEvent.click(button(/^Mixed$/))
  field(/Cash received/, '175')
  field(/Add payment method/, 'Card')
  expect(screen.getByText(/Previous ERP outstanding/).textContent).toContain('0.00')
  expect(screen.getByText(/Projected customer balance/).textContent).toContain('0.00')
  expect(screen.getByText(/On credit/).textContent).toContain('275.00')
  field(/Terminal reference/, '9'.repeat(16))
  expect(button(/Confirm sale/).disabled).toBe(true)
  field(/Terminal reference/, 'TX-321')
  fireEvent.click(button(/Confirm sale/))
  expect(dispatch).toHaveBeenCalledWith('sale', {
    ...sale,
    cash: 17500,
    payments: [{ ...card, amount: 27500 }],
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
  field(/Add payment method/, 'Card')
  field(/Cash received/, '25')
  field(/Card amount/, '100')
  field(/Terminal reference/, 'TX-321')
  field(/Unallocated customer advance/, '50')
  expect(button(/Record payment/).disabled).toBe(true)
  field(/Unallocated customer advance/, '')
  fireEvent.click(button(/Record payment/))
  expect(dispatch).toHaveBeenCalledWith('payment', {
    method: 'Split',
    amount: 12500,
    customerId: sale.customerId,
    allocations: [{ invoiceId: expect.any(String), amount: 12500 }],
    payments: [{ method: 'Cash', amount: 2500 }, card],
  })
})
