import { expect, it } from 'vitest'
import { sample } from '../packages/client'
import type { Payloads } from '../packages/contracts'
import { setup, apply, newEvent } from '../packages/engine'

function start() {
  const state = setup(sample(true), 'test-device')
  state.sessionId = crypto.randomUUID()
  const request: Payloads['return'] = {
    invoiceId: '',
    customerId: state.customers[0].id,
    sku: 'N045',
    qty: 1,
    damaged: true,
    category: 'Expiry',
    condition: 'Expired',
    reason: 'Expiry',
  }
  return { state, request }
}

it('Q77–Q81 keeps the optional photo and treats a missing invoice as a management request only', () => {
  const { state, request } = start()
  const event = newEvent(state, 'return', request)
  const pending = apply(state, event)
  expect(pending.customers).toEqual(state.customers)
  expect(pending.invoices).toEqual(state.invoices)
  expect(pending.products).toEqual(state.products)
  expect(pending.policy?.pendingReturns?.[0].id).toBe(event.id)
  expect(apply(pending, event)).toBe(pending)
  expect(() => apply(pending, newEvent(pending, 'return', request))).toThrow('management approval')
  expect(() => apply(state, newEvent(state, 'return', { ...request, customerId: 'other' }))).toThrow(
    'assigned',
  )
  expect(() => apply(state, newEvent(state, 'return', { ...request, condition: 'Good' }))).toThrow(
    'condition',
  )
  expect(() => apply(state, newEvent(state, 'return', { ...request, qty: 0 }))).toThrow('quantity')
  if (state.policy) state.policy.allowUnlinkedReturns = false
  expect(() => apply(state, event)).toThrow('original invoice')
})

it('Q79, Q82–Q86 reserves eligible pieces against an old invoice until a fresh ERP snapshot', () => {
  const { state, request } = start()
  const original = state.invoices[0]
  original.createdAt = '2015-10-20T10:00:00Z'
  original.lines = [{ sku: request.sku, qty: 3, discountBps: 0, taxBps: 0, price: 45000 }]
  original.returned = { N045: 1 }
  const p = { ...request, customerId: original.customerId, invoiceId: original.id, qty: 2 }
  const pending = apply(state, newEvent(state, 'return', { ...p, resolution: 'replacement' }))
  expect(state.policy?.pendingReturns).toBeUndefined()
  expect(pending.invoices).toEqual(state.invoices)
  expect(pending.products).toEqual(state.products)
  expect(() => apply(pending, newEvent(pending, 'return', p))).toThrow('eligible')
  original.outstanding = 500
  expect(() => apply(state, newEvent(state, 'return', { ...p, resolution: 'refund' }))).toThrow(
    'paid invoice',
  )
  original.outstanding = 0
  expect(
    apply(state, newEvent(state, 'return', { ...p, resolution: 'refund' })).policy?.pendingReturns,
  ).toHaveLength(1)
  if (state.policy) {
    state.policy.allowReturnRefunds = false
    state.policy.allowReplacements = false
  }
  for (const resolution of ['refund', 'replacement'] as const)
    expect(() => apply(state, newEvent(state, 'return', { ...p, resolution }))).toThrow('settlement')
})

it.each(['Damage', 'Expiry', 'Incorrect item', 'Excess supply', 'Manufacturing defect', 'Other'] as const)(
  'Q80–Q81 allows %s without making evidence compulsory',
  (category) => {
    const { state, request } = start()
    const condition = category === 'Expiry' ? 'Expired' : category === 'Damage' ? 'Damaged' : 'Good'
    const payload = {
      ...request,
      category,
      condition,
      damaged: condition !== 'Good',
    } satisfies Payloads['return']
    const result = apply(state, newEvent(state, 'return', payload))
    expect(result.events.at(-1)?.payload).toEqual(payload)
    expect(result.policy?.pendingReturns).toHaveLength(1)
    expect(result.products).toEqual(state.products)
  },
)

it('7–9 reserves all invoice lines atomically and rejects unsafe market returns', () => {
  const { state, request } = start()
  const invoice = state.invoices[0]
  if (!state.policy) throw new Error('Missing policy')
  state.policy.returnWarehouses = { Good: 'Van', Damaged: 'Inspection', Expired: 'Expired' }
  const free = { sku: 'N045', freeIssue: true, qty: 1 }
  const p = { ...request, invoiceId: invoice.id, customerId: invoice.customerId,
    warehouse: 'Expired', additionalItems: [free] }
  for (const patch of [
    { warehouse: 'Van' }, { category: 'Other' as const, reason: '   ' },
    { category: 'Other' as const, reason: 'Other' }, { category: undefined },
    { category: 'Unsold stock' as const }, { additionalItems: [free, free] },
    { additionalItems: [{ ...free, qty: 2 }] }, { resolution: 'replacement' as const },
  ]) expect(() => apply(state, newEvent(state, 'return', { ...p, ...patch }))).toThrow()
  expect(state.policy.pendingReturns).toBeUndefined()
  const event = newEvent(state, 'return', p)
  const pending = apply(state, event)
  expect(pending.policy?.pendingReturns?.map(i => i.id)).toEqual([event.id, event.id])
  expect(apply(pending, event)).toBe(pending)
  expect(() => apply(pending, newEvent(pending, 'return', p))).toThrow('eligible')
  expect(pending.products).toEqual(state.products)
  expect(pending.invoices).toEqual(state.invoices)
})
