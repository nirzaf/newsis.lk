import { describe, expect, it } from 'vitest'
import { sessionTotals } from '../apps/mobile/src/desk'
import { sample } from '../packages/client'
import { canRefreshRoute, projectedInvoices } from '../packages/confirmation'
import type { FieldEvent, QueueRow, State } from '../packages/contracts'
import { apply, balance, newEvent, setup } from '../packages/engine'
import { reconcileCancellations } from '../packages/invoice-cancellations'
import { InvoiceHolds } from '../packages/invoice-holds'
import { collectable, operatingBalance } from '../packages/payments'
import { markOffline, requireWindow, restoreAliases, type RecoveryState } from '../packages/recovery'
import { stockLimit } from '../packages/sale-rules'

const line = { sku: 'N045', qty: 1, price: 45000, taxBps: 0, discountBps: 0 }
const gps = { latitude: 7, longitude: 80, accuracy: 2 }
const photo = 'data:image/jpeg;base64,YQ=='
function shift() {
  const s = setup(sample(), 'fixture')
  return apply(s, newEvent(s, 'checkin', {
    ...gps, photo, stock: Object.fromEntries(s.products.map(p => [p.sku, p.stock])),
  }))
}
function sale(s: State, customerId = s.customers[0].id) {
  return newEvent(s, 'sale', { customerId, reference: '', cash: 5000, total: line.price, lines: [line] })
}
const ack = (e: FieldEvent, reference: string): QueueRow => ({ id: e.id, reference, status: 'Synced' })
const changes = (s: State, reference: string, customerId = s.customers[0].id) => ({
  user: s.user, route: s.route, warehouse: s.warehouse, cancelled: [{ reference, customerId }],
})

describe('Immutable offline ledger', () => {
  it('accepts a key-reordered replay after restore, but rejects a changed cash amount', () => {
    const s = shift()
    const event = sale(s)
    const saved = JSON.parse(JSON.stringify(apply(s, event)))
    const { lines, ...rest } = event.payload
    const restored = { ...event, payload: { ...rest, lines } }
    expect(apply(saved, restored)).toBe(saved)
    expect(() => apply(saved, { ...restored, payload: { ...rest, lines, cash: 1 } })).toThrow(/collision/)
    expect(saved.products[0].stock).toBe(17)
    expect(saved.customers[0].outstanding).toBe(40000)
  })

  it.each([true, false])('protects the last piece across mixed rows, free first=%s', freeFirst => {
    const s = shift()
    const product = s.products[0]
    product.stock = 3
    const event = sale(s)
    const free = { ...line, qty: 2, freeIssue: true }
    event.payload.lines = freeFirst ? [free, line] : [line, free]
    const before = structuredClone(s)
    const saved = apply(s, event)
    expect(saved.products[0].stock).toBe(0)
    expect(apply(saved, event)).toBe(saved)
    expect(balance(saved.invoices[0])).toBe(40000)
    free.qty++
    expect(() => apply(s, event)).toThrow(/stock/)
    expect(s).toEqual(before)
    expect(stockLimit({ ...product, catalogOnly: true }, 0)).toBe(0)
    expect(stockLimit({ ...product, freeIssueAllowed: false }, 1, true)).toBe(0)
  })

  it('rejects a stale unit without repricing or reserving inventory', () => {
    const s = shift()
    const event = sale(s)
    event.payload.lines[0].unit = 'Case'
    expect(() => apply(s, event)).toThrow(/units/)
    expect(s.products[0].stock).toBe(18)
    expect(s.invoices).toHaveLength(0)
  })

  it('blocks a sale before shift start or with an unzoned or invalid clock', () => {
    const s = shift()
    const event = sale(s)
    s.events[0].createdAt = new Date(Date.now() + 600000).toISOString()
    expect(() => sale(s)).toThrow(/clock/i)
    for (const createdAt of ['2020-01-01T00:00:00', 'invalid']) {
      expect(() => apply(s, { ...event, createdAt })).toThrow(/time|clock/i)
    }
    expect(s.products[0].stock).toBe(18)
  })

  it('does not accept malformed permits, clock rollback within a permit, or offline recovery writes', () => {
    const state: RecoveryState = shift()
    state.online = false
    const now = Date.parse('2026-12-01T22:00:00Z')
    state.workWindow = { at: now - 3600000, permit: 'test', hours: 12 }
    const event = sale(state)
    event.createdAt = new Date(now).toISOString()
    markOffline(state, event)
    state.events.push(event)
    expect(() => requireWindow(state, undefined, now)).not.toThrow()
    expect(() => requireWindow(state, undefined, now - 600000)).toThrow(/clock|expired/i)
    state.workWindow.permit = ' '
    expect(() => requireWindow(state, undefined, now)).toThrow(/permission/i)
    state.workWindow.permit = 'renewed'
    state.pendingRecovery = true
    expect(() => apply(state, sale(state))).toThrow(/recov/i)
    expect(apply(state, event)).toBe(state)
  })

  it('rejects duplicate customer, invoice and credit identities before using an ambiguous route', () => {
    const data = sample(true)
    data.customers.push({ ...data.customers[0] })
    expect(() => setup(data, 'test')).toThrow(/customer/i)
    data.customers.pop()
    data.invoices.push({ ...data.invoices[0] })
    expect(() => setup(data, 'test')).toThrow(/invoice/i)
    data.invoices.pop()
    const note = { note: 'CN-1', amount: 100, customerId: data.customers[0].id }
    if (!data.policy) throw new Error('Missing training policy')
    data.policy.returnCredits = [note, note]
    expect(() => setup(data, 'test')).toThrow(/credit/i)
  })
})

describe('Receipt and recovery boundaries', () => {
  it('keeps missing and blank receipts provisional and protects the snapshot from refresh', () => {
    const s = shift()
    const event = sale(s)
    const saved = apply(s, event)
    for (const tail of [[], [ack(event, '   ')]]) {
      const queue = [ack(s.events[0], 'SHIFT'), ...tail]
      expect(projectedInvoices(saved, queue).has(event.id)).toBe(true)
      expect(canRefreshRoute(saved, queue)).toBe(false)
    }
    const queue = [ack(s.events[0], 'SHIFT'), ack(event, 'INV-1')]
    expect(canRefreshRoute(saved, queue)).toBe(true)
    expect(projectedInvoices(saved, queue).size).toBe(0)
  })

  it('propagates a held registration to its changes and invoices, but not a separate buyer', () => {
    const s = shift()
    const registration = newEvent(s, 'customer', {
      ...gps, photo, id: '', name: 'Fixture', address: 'Fixture', contactName: 'Test',
      phone: '0810000101', outstanding: 0, creditLimit: 0,
    })
    const holds = new InvoiceHolds()
    holds.hold(registration)
    const change = newEvent(s, 'customer', {
      id: '', request: 'customer_change', reason: 'Review', target: registration.id, changes: { name: 'New' },
    })
    expect(holds.next(change)).toBe('wait')
    const bill = sale(s, registration.id)
    expect(holds.next(bill)).toBe('wait')
    expect(holds.next(sale(s))).toBe('ready')
    const other = new InvoiceHolds()
    other.hold(bill)
    expect(other.next(sale(s, registration.id))).toBe('ready')
  })

  it('restores only confirmed aliases, including customer prices and return history, for the same account', () => {
    const s = shift()
    const shop = newEvent(s, 'customer', {
      ...gps, photo, id: '', name: 'Sample', address: 'Example', contactName: 'Test',
      phone: '0810000101', outstanding: 0, creditLimit: 0,
    })
    const bill = sale(s, shop.id)
    s.events.push(shop, bill)
    const fresh = setup(sample(true), s.deviceId)
    const invoice = fresh.invoices[0]
    const customerId = invoice.customerId
    fresh.products[0].customerPrices = { [customerId]: 123 }
    if (!fresh.policy) throw new Error('Missing training policy')
    fresh.policy.returnHistory = [{
      id: 'R', at: bill.createdAt, status: 'Pending', category: 'Damage', warehouse: 'Damaged',
      customerId, invoiceId: invoice.id, note: '', items: [],
    }]
    const queue = [ack(shop, customerId), ack(bill, invoice.id)]
    const before = structuredClone(fresh)
    expect(() => restoreAliases({ ...fresh, user: 'someone-else' }, s, queue)).toThrow(/account|owner/i)
    restoreAliases(fresh, s, queue.map(row => ({ ...row, status: 'Pending' })))
    expect(fresh).toEqual(before)
    restoreAliases(fresh, s, queue)
    expect(fresh.customers[3].id).toBe(shop.id)
    expect(fresh.invoices[0]).toMatchObject({ id: bill.id, customerId: shop.id })
    expect(fresh.policy.returnHistory[0].customerId).toBe(shop.id)
    expect(fresh.products[0].customerPrices).toEqual({ [shop.id]: 123 })
    expect(s.events.at(-1)).toEqual(bill)
  })
})

describe('Cancellations across shifts and restarts', () => {
  it('releases only the cancelled share of split tender, preserving current shift cash and stock', () => {
    const s = shift()
    const old = sale(s)
    const saved = apply(s, old)
    const snapshot = setup(sample(), s.deviceId)
    snapshot.sessionId = crypto.randomUUID()
    snapshot.events = saved.events
    snapshot.customers[0].outstanding = snapshot.customers[0].serverDue = 40000
    snapshot.invoices = [{ ...saved.invoices[0], id: 'OLD', reference: 'OLD', serverDue: 40000, outstanding: 40000 }]
    const queue = [ack(old, 'OLD')]
    restoreAliases(snapshot, saved, queue)
    const current = sale(snapshot)
    const active = apply(snapshot, current)
    const collection = newEvent(active, 'payment', {
      customerId: active.customers[0].id, method: 'Split', amount: 50000,
      allocations: [{ invoiceId: old.id, amount: 30000 }, { invoiceId: current.id, amount: 20000 }],
      payments: [
        { method: 'Cash', amount: 10000 },
        { method: 'Cheque', amount: 25000, bankId: 'Training Bank', branch: 'Test', chequeNo: '1',
          chequeDate: '2026-01-01', photo, backPhoto: photo },
        { method: 'Bank', amount: 15000, bankId: 'Training Bank', referenceNo: 'Proof', photo },
      ],
    })
    const paid = apply(active, collection)
    queue.push({ id: current.id, status: 'Pending' }, { id: collection.id, status: 'Pending' })
    const poll = changes(paid, 'OLD')
    poll.cancelled.push({ ...poll.cancelled[0] })
    const fixed = reconcileCancellations(paid, queue, poll)
    expect(fixed.invoices.map(i => i.id)).toEqual([current.id])
    expect(fixed.cancelledSales).toEqual([old.id])
    expect(fixed.customers[0]).toMatchObject({ pendingCheque: 5000, pendingBank: 15000, outstanding: 40000, serverDue: 0 })
    expect(operatingBalance(fixed.customers[0])).toBe(35000)
    expect(collectable(fixed.invoices[0], balance(fixed.invoices[0]))).toBe(20000)
    expect(sessionTotals(fixed)).toMatchObject({ sales: 45000, count: 1, cash: 15000, other: 40000 })
    expect(fixed.products).toEqual(paid.products)
    expect(fixed.events).toEqual(paid.events)
    const restored = JSON.parse(JSON.stringify(fixed))
    expect(reconcileCancellations(restored, queue, poll)).toBe(restored)
    expect(() => apply(restored, newEvent(restored, 'payment', collection.payload))).toThrow(/unavailable/)
  })

  it('does not treat a pending customer alias or ambiguous cancellation as authority', () => {
    const data = sample(true)
    const invoice = data.invoices[0]
    const state = setup(data, 'fixture')
    const queue: QueueRow[] = [{ id: invoice.customerId, reference: 'BUYER', status: 'Pending' }]
    expect(reconcileCancellations(state, queue, changes(state, invoice.id, 'BUYER'))).toBe(state)
    const invalid = changes(state, invoice.id, 'OTHER')
    invalid.cancelled.push({ reference: invoice.id, customerId: invoice.customerId })
    expect(() => reconcileCancellations(state, [], invalid)).toThrow(/cancellation/i)
    expect(() => reconcileCancellations(state, [], { cancelled: null })).toThrow(/cancellation/i)
  })

  it('keeps a pending non-cash allocation provisional until its own receipt arrives', () => {
    const s = shift()
    const event = sale(s)
    const saved = apply(s, event)
    const payment = newEvent(saved, 'payment', {
      method: 'Bank', bankId: 'Training Bank', amount: 1200, photo, referenceNo: 'Proof',
      customerId: event.payload.customerId, allocations: [{ invoiceId: event.id, amount: 1200 }],
    })
    const pending = apply(saved, payment)
    const confirmed = ack(event, 'INV')
    expect(projectedInvoices(pending, [confirmed, { id: payment.id, status: 'Conflict' }]).has(event.id)).toBe(true)
    expect(projectedInvoices(pending, [confirmed, ack(payment, 'PAY')]).size).toBe(0)
    expect(balance(pending.invoices[0])).toBe(40000)
  })
})

it('refuses stale or cross-customer receipts during recovery before they can restore cancelled debt', () => {
  const s = shift()
  const event = sale(s)
  const saved = apply(s, event)
  const fresh = setup(sample(), s.deviceId)
  fresh.invoices.push({ ...saved.invoices[0], id: 'OLD', reference: 'OLD' })
  const queue = [ack(event, 'OLD')]
  const cancelled = reconcileCancellations(saved, queue, changes(saved, 'OLD'))
  expect(() => restoreAliases(structuredClone(fresh), cancelled, queue)).toThrow(/cancelled/i)
  fresh.invoices[0].customerId = fresh.customers[1].id
  expect(() => restoreAliases(fresh, saved, queue)).toThrow(/customer/i)
  expect(cancelled.invoices).toHaveLength(0)
})

it('rejects overcollection against an inconsistent customer projection and does not free offline credit', () => {
  const s = shift()
  const event = sale(s)
  const saved = apply(s, event)
  saved.customers[0].outstanding = 5000
  const payment = newEvent(saved, 'payment', {
    customerId: event.payload.customerId, method: 'Cash', amount: 6000,
    allocations: [{ invoiceId: event.id, amount: 6000 }],
  })
  expect(() => apply(saved, payment)).toThrow(/balance/i)
  expect(saved.invoices[0].paid).toBe(5000)
  expect(saved.customers[0].outstanding).toBe(5000)
  expect(saved.events).toHaveLength(2)
})

it('recognises a cancelled local sale by its ERP number after a closed-shift route refresh', () => {
  const s = shift()
  const event = sale(s)
  const saved = apply(s, event)
  const fresh = setup(sample(), s.deviceId)
  fresh.events = saved.events
  fresh.invoices.push({ ...saved.invoices[0], id: 'OLD', reference: 'OLD', outstanding: 40000, serverDue: 40000 })
  fresh.customers[0].outstanding = fresh.customers[0].serverDue = 40000
  const result = reconcileCancellations(fresh, [ack(event, 'OLD')], changes(fresh, 'OLD'))
  expect(result.cancelledSales).toEqual([event.id])
  expect(result.invoices).toHaveLength(0)
  expect(result.customers[0].outstanding).toBe(0)
})

it('keeps an unacknowledged sale when its queue row is missing and the feed happens to match its UUID', () => {
  const s = shift()
  const event = sale(s)
  const saved = apply(s, event)
  expect(reconcileCancellations(saved, [], changes(saved, event.id))).toBe(saved)
})

it('keeps a contradictory pair of receipts provisional', () => {
  const s = shift()
  const event = sale(s)
  const saved = apply(s, event)
  const queue = [ack(s.events[0], 'SHIFT'), ack(event, 'ONE'), ack(event, 'TWO')]
  expect(projectedInvoices(saved, queue).has(event.id)).toBe(true)
  expect(canRefreshRoute(saved, queue)).toBe(false)
})

it('keeps ERP identifiers when only the pending sale survived a device replacement', () => {
  const s = shift()
  // The already-synced registration was on the old device, outside the pending backup.
  const bill = sale(s, crypto.randomUUID())
  const replacement: RecoveryState = { ...s, pendingRecovery: true, events: [bill] }
  const fresh = setup(sample(true), replacement.deviceId)
  const original = structuredClone(fresh)
  restoreAliases(fresh, replacement, [ack(bill, fresh.invoices[0].id)])
  expect(fresh).toEqual(original)
})
