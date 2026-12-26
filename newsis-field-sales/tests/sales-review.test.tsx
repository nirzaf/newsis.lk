import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Context, type Desk } from '../apps/mobile/src/desk'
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
  state.sessionId = crypto.randomUUID()
  const customer = state.customers[0]
  const item = state.products[0]
  item.stock = 10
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
  return { value, cart, customer, state }
}

it('Q39 Q52 displays the signed stock and credit projections without disabling confirmation', () => {
  const { value } = desk()
  render(
    <Context.Provider value={value}>
      <Review />
    </Context.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Credit' }))
  expect(screen.getByText(/Projected balance -5 Pcs/)).toBeTruthy()
  expect(screen.getByText('Approved credit limit').textContent).toContain('100.00')
  expect(screen.getByText('Projected outstanding').textContent).toContain('6,750.00')
  expect(screen.getByText('Over credit limit').textContent).toContain('6,650.00')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Confirm sale/ }).disabled).toBe(false)
})

it('discounted invoices and normal orders need no discount request', () => {
  const { value, cart, state } = desk()
  cart.lines[0].discountBps = 1250
  cart.lines[0].qty = 1
  state.products[0].maxDiscountBps = 10000
  const ui = render(<Context.Provider value={value}><Review /></Context.Provider>)
  expect(screen.queryByText(/Discount exception|Send for approval/)).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Confirm sale/ }).disabled).toBe(false)
  const order = { special: false, reason: '', delivery: '2099-04-01' }
  ui.rerender(
    <Context.Provider value={{ ...value, cart: { ...cart, order } }}><Review /></Context.Provider>,
  )
  expect(screen.queryByText(/Discount exception|Send for approval/)).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Queue order/ }).disabled).toBe(false)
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
    ...cart, review: 'discount', delivery: '2099-04-01', special: false,
    total: calculate(cart.lines).total, reason: 'Bulk purchase',
  })
  expect(state.events[0]).toMatchObject({ type: 'order', payload: { review: 'discount', lines: cart.lines } })
  expect(state.draft).toBeUndefined()
  expect(state.products[0].stock).toBe(10)
  expect(state.invoices).toHaveLength(0)
  state.customers[0].saleReviews = [
    { id: state.events[0].id, kind: 'discount', status, lines: cart.lines },
  ]
  ui.rerender(
    <Context.Provider value={{ ...value, cart: { customerId: '', lines: [] } }}>
      <Orders />
    </Context.Provider>,
  )
  fireEvent.click(screen.getByText(new RegExp('Discount exception · ' + status)))
  fireEvent.click(screen.getByRole('button', { name: 'Continue sale' }))
  expect(value.update).toHaveBeenLastCalledWith({ customerId: cart.customerId, lines: cart.lines })
})

it('Q46 Q48 shows rejection and fulfilment progress and retains original ID on resubmission', () => {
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
  fireEvent.click(screen.getByText(/Special · Rejected/))
  expect(screen.getByText(/Decision · Confirm volume/)).toBeTruthy()
  expect(screen.getByText(/Delivered 0% · Billed 0%/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Edit and resubmit' }))
  expect(value.update).toHaveBeenCalledWith(
    expect.objectContaining({ order: expect.objectContaining({ replaces: event.id }) }),
  )
})

it('Q39 Q52 shows the manager only the returned exposure records', async () => {
  const session = { user: 'manager' } as api.Session
  const call = vi
    .spyOn(api, 'rpc')
    .mockResolvedValue([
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
