import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as printer from '../apps/mobile/src/PreOrderPrint'
import { Context, day, type Desk } from '../apps/mobile/src/desk'
import { Review, Orders } from '../apps/mobile/src/Orders'
import { SalesExposure } from '../apps/management/SalesExposure'
import * as api from '../packages/client'
import { apply, calculate, newEvent, setup } from '../packages/engine'
import type { MobileProps } from '../packages/contracts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function desk() {
  const state = setup(api.sample(), 'sales-training')
  if (!state.policy) throw new Error('Missing sample policy')
  state.sessionId = crypto.randomUUID()
  const customer = state.customers[0]
  const item = state.products[0]
  item.stock = 15
  item.maxDiscountBps = 100
  customer.creditLimit = 10000
  const cart = {
    customerId: customer.id,
    lines: [{ sku: item.sku, price: item.price, qty: 15, discountBps: 0, taxBps: 0 }],
  }
  const dispatch: MobileProps['dispatch'] = async (type, payload) => {
    const event = newEvent(state, type, payload)
    Object.assign(state, apply(state, event))
    return event
  }
  const value: Desk = {
    state,
    cart,
    queue: [],
    online: true,
    busy: false,
    demo: true,
    syncing: false,
    dispatch,
    update: vi.fn(),
    go: vi.fn(),
    back: vi.fn(),
    done: vi.fn(),
    run: (fn) => void fn(),
    chooseRoute: vi.fn(),
    saveDraft: vi.fn(),
    logout: vi.fn(),
    sync: vi.fn(),
    print: vi.fn(),
  }
  return { value, cart, customer, state, policy: state.policy }
}

it('blocks a stale basket despite cached permission for negative stock', () => {
  const { value, state, policy } = desk()
  policy.negativeStock = true
  state.products[0].stock = 10
  render(<Context.Provider value={value}><Review /></Context.Provider>)
  expect(screen.getByText(/Projected balance -5 Pcs/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Confirm sale/ })).toBeNull()
})

it('lets reps remove an item missing from the refreshed vehicle catalogue', () => {
  const { value, state, cart } = desk()
  state.products = []
  render(<Context.Provider value={value}><Review /></Context.Provider>)
  expect(screen.queryByRole('button', { name: /Confirm sale/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Remove ' + cart.lines[0].sku }))
  expect(value.update).toHaveBeenCalledWith({ ...cart, lines: [] })
})

it('Q52 displays credit projections without disabling confirmation', () => {
  const { value } = desk()
  render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Credit' }))
  expect(screen.getByText('Approved credit limit').textContent).toContain('100.00')
  expect(screen.getByText('Projected outstanding').textContent).toContain('6,750.00')
  expect(screen.getByText('Over credit limit').textContent).toContain('6,650.00')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Confirm sale/ }).disabled).toBe(false)
})

it('warns without requesting permission on overdue credit with no limit', () => {
  const { value, customer, state } = desk()
  Object.assign(customer, { overdue: true, creditApproved: false, creditLimit: 0 })
  render(<Context.Provider value={value}><Review /></Context.Provider>)
  fireEvent.click(screen.getByRole('button', { name: 'Credit' }))
  expect(screen.getByText(/has overdue invoices/)).toBeTruthy()
  expect(screen.queryByText(/Overdue credit exception|Send for approval/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Confirm sale/ }))
  expect(state.invoices).toHaveLength(1)
})

it('discounted invoices and Pre Orders need no discount request', () => {
  const { value, cart, state } = desk()
  cart.lines[0].discountBps = 1250
  cart.lines[0].qty = 1
  state.products[0].maxDiscountBps = 10000
  const ui = render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.queryByText(/Discount exception|Send for approval/)).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Confirm sale/ }).disabled).toBe(false)
  const order = { special: false, reason: '', delivery: '2099-04-01' }
  ui.rerender(
    <Context.Provider value={{ ...value, cart: { ...cart, order } }}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.queryByText(/Discount exception|Send for approval/)).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Queue Pre Order/ }).disabled).toBe(false)
})

it.each(['Approved', 'Ready'])('preserves and reopens a legacy %s discount basket', async (status) => {
  const { value, cart, state } = desk()
  cart.lines[0].discountBps = 200
  state.draft = cart
  const ui = render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.queryByRole('button', { name: /Confirm sale/ })).toBeNull()
  expect(screen.getByRole('alert').textContent).toContain('exceeds its limit')
  expect(screen.queryByText(/Discount exception|Send for approval/)).toBeNull()
  // This event represents work saved by the previous version before an upgrade.
  await value.dispatch('order', {
    ...cart,
    review: 'discount',
    delivery: '2099-04-01',
    special: false,
    total: calculate(cart.lines).total,
    reason: 'Bulk purchase',
  })
  expect(state.events[0]).toMatchObject({ type: 'order', payload: { review: 'discount', lines: cart.lines } })
  expect(state.draft).toBeUndefined()
  expect(state.products[0].stock).toBe(15)
  expect(state.invoices).toHaveLength(0)
  state.customers[0].saleReviews = [{ id: state.events[0].id, kind: 'discount', status, lines: cart.lines }]
  ui.rerender(
    <Context.Provider value={{ ...value, cart: { customerId: '', lines: [] } }}>
      <Orders />
    </Context.Provider>,
  )
  fireEvent.click(screen.getByText(new RegExp(`Discount exception · ${status}`)))
  fireEvent.click(screen.getByRole('button', { name: 'Continue sale' }))
  expect(value.update).toHaveBeenLastCalledWith({ customerId: cart.customerId, lines: cart.lines })
})

it('Q46 Q48 preserves legacy rejection and progress without resubmission', () => {
  const { value, cart, state } = desk()
  const event = newEvent(state, 'order', {
    ...cart,
    special: true,
    reason: 'Bulk',
    delivery: '2099-04-01',
    total: 675000,
  })
  state.events = [event]
  state.customers[0].saleReviews = [
    {
      kind: 'special_order',
      status: 'Rejected',
      resolution: 'Confirm volume',
      id: event.id,
      delivered: 0,
      billed: 0,
    },
  ]
  render(
    <Context.Provider value={{ ...value, cart: { customerId: '', lines: [] } }}>
      <Orders />
    </Context.Provider>,
  )
  fireEvent.click(screen.getByText(/Legacy Special Order · Rejected/))
  expect(screen.getByText(/Decision · Confirm volume/)).toBeTruthy()
  expect(screen.getByText('Delivery · Not delivered (0%)')).toBeTruthy()
  expect(screen.getByText('Billing · Not invoiced (0%)')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /resubmit|Continue sale|Print confirmation/ })).toBeNull()
  expect(value.update).not.toHaveBeenCalled()
})

it('keeps a legacy Special Order draft read-only even with an old policy', () => {
  const { value, cart, policy } = desk()
  Object.assign(policy, { specialOrders: true })
  value.cart = { ...cart, order: { special: true, delivery: '2099-04-01', reason: 'Past request' } }
  render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.getByText('Past request')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Pre Order|Sales Invoice|Confirm sale/ })).toBeNull()
  expect(value.update).not.toHaveBeenCalled()
})

it('switches only the transaction fields and rechecks stock on each switch', () => {
  const { value, cart } = desk()
  cart.lines[0].discountBps = 50
  value.cart = {
    ...cart,
    lines: [...cart.lines, { ...cart.lines[0], freeIssue: true, qty: 1, discountBps: 0 }],
  }
  const ui = render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  const group = screen.getByRole('group', { name: 'Transaction type' })
  expect(group.querySelectorAll('button')).toHaveLength(2)
  expect(screen.getByRole('button', { name: 'Sales Invoice', pressed: true })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Pre Order' }))
  const next = vi.mocked(value.update).mock.calls[0][0]
  expect(next).toEqual({ ...value.cart, order: { special: false, delivery: day(), reason: '' } })
  ui.rerender(
    <Context.Provider value={{ ...value, cart: next }}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Queue Pre Order/ }).disabled).toBe(true)
  expect(screen.queryByText(/special order/i)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Credit' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Sales Invoice' }))
  expect(value.update).toHaveBeenLastCalledWith({ ...value.cart, order: undefined })
})

it('requires full invoice payment when credit sales are off', () => {
  const { value, policy } = desk()
  policy.creditSales = false
  render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.queryByRole('button', { name: 'Credit' })).toBeNull()
  expect(screen.getByText(/Full payment is required/)).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Confirm sale/ }).disabled).toBe(false)
})

it('blocks restored Pre Orders when disabled but permits explicit invoice selection', () => {
  const { value, policy, cart } = desk()
  policy.orders = false
  cart.lines[0].qty = 1
  value.cart = { ...cart, order: { special: false, delivery: '2099-04-01', reason: 'old' } }
  render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pre Order' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Queue Pre Order/ }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Sales Invoice' }))
  expect(value.update).toHaveBeenCalledWith({ ...cart, order: undefined })
})

it('saves a Pre Order without invoice credit sales, stock movement or payment', async () => {
  const { value, state, policy, cart, customer } = desk()
  policy.creditSales = false
  cart.lines[0].qty = 1
  Object.assign(customer, { overdue: true, creditApproved: false, creditLimit: 0 })
  const before = customer.outstanding
  const order = { special: false, delivery: '2099-04-01', reason: 'Leave at desk' }
  value.cart = { ...cart, order }
  render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  expect(screen.getByText(/has overdue invoices/)).toBeTruthy()
  expect(screen.queryByText(/Overdue credit exception|Send for approval/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Queue Pre Order/ }))
  await vi.waitFor(() =>
    expect(value.done).toHaveBeenCalledWith(
      'Pre Order saved successfully. No invoice or payment has been created.',
      'Orders',
    ),
  )
  expect(state.events).toHaveLength(1)
  expect(state.events[0]).toMatchObject({ type: 'order', payload: { ...cart, ...order } })
  expect(state.invoices).toHaveLength(0)
  expect(state.customers[0].outstanding).toBe(before)
  expect(state.products[0].stock).toBe(15)
})

it('filters history by both references, customer, dates and independent ERP and sync progress, then reprints', async () => {
  const { value, state, cart, customer } = desk()
  const payload = { ...cart, special: false, reason: '', delivery: '2099-04-01', total: 675000 }
  const event = newEvent(state, 'order', payload)
  const pending = newEvent(state, 'order', { ...payload, delivery: '2099-04-02' })
  state.events = [event, pending]
  value.queue = [
    { id: event.id, status: 'Synced' },
    { id: pending.id, status: 'Pending' },
  ]
  customer.saleReviews = [
    {
      id: event.id,
      kind: 'order',
      reference: 'SO-TEST',
      status: 'To Deliver',
      delivery: payload.delivery,
      delivered: 2500,
      billed: 10000,
    },
  ]
  Object.assign(customer.saleReviews[0], { docstatus: 1, orderDate: '2099-03-25' })
  const print = vi.spyOn(printer, 'printPreOrder').mockResolvedValue(undefined)
  render(
    <Context.Provider value={value}>
      <Orders />
    </Context.Provider>,
  )
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  expect(screen.getByText(/^Pending Sync$/, { selector: 'small' })).toBeTruthy()
  for (const key of [event.id, 'so-test', customer.name]) {
    change('Search orders', key)
    expect(screen.getByText(/Synced · SO-TEST · Submitted/)).toBeTruthy()
  }
  fireEvent.click(screen.getByText('Filters'))
  change('Order date', '2099-03-24')
  expect(screen.getByText('No matching orders.')).toBeTruthy()
  change('Order date', '2099-03-25')
  change('Requested delivery date', payload.delivery)
  change('Sync status', 'Synced')
  change('Fulfilment status', 'Delivered')
  expect(screen.getByText('No matching orders.')).toBeTruthy()
  change('Fulfilment status', 'Partially Delivered')
  fireEvent.click(screen.getByText(/Synced · SO-TEST/))
  expect(screen.getByText('Delivery · Partially Delivered (25%)')).toBeTruthy()
  expect(screen.getByText('Billing · Invoiced (100%)')).toBeTruthy()
  expect(screen.getByText('Request cancellation')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Print confirmation' }))
  expect(print).toHaveBeenCalledWith(expect.objectContaining({ state, queue: value.queue }), event.id, false)
  fireEvent.click(await screen.findByRole('button', { name: 'Reprint confirmation' }))
  await screen.findByText('Confirmation sent to printer.')
  expect(print).toHaveBeenLastCalledWith(expect.anything(), event.id, true)
})

it('Q39 Q52 shows the manager only the returned exposure records', async () => {
  const session = { user: 'manager' } as api.Session
  const call = vi.spyOn(api, 'rpc').mockResolvedValue([
    {
      id: 'example',
      invoice: 'INV1',
      occurred: '2026-06-01T06:10:00Z',
      warehouse: 'Lorry 1',
      customer: 'Shop',
      credit: { projected: 15000, limit: 10000, excess: 5000 },
      negativeStock: [{ sku: 'A', before: 10, qty: 15, after: -5 }],
    },
  ])
  render(<SalesExposure session={session} />)
  expect(call).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: /Negative vehicle stock/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Check exceptions' }))
  expect(await screen.findByText(/10 available − 15 sold = -5/)).toBeTruthy()
  expect(screen.getByText(/Over by LKR 50.00/)).toBeTruthy()
  expect(call).toHaveBeenCalledWith('sales_exposure', session)
})
