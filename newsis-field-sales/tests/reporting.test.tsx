import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DashboardSummary, Reports } from '../apps/mobile/src/Reports'
import { Context, type Desk, money } from '../apps/mobile/src/desk'
import { sample } from '../packages/client'
import type { FieldEvent, State } from '../packages/contracts'
import { setup } from '../packages/engine'
import {
  ageing,
  basisPoints,
  deviceTotals,
  monthToDate,
  postedTotals,
  postedIndicators,
  monthlyProgress,
  reportSchema,
  salesDay,
} from '../packages/reporting'

const end = '2026-02-02'
const today = { start: end, end }
const now = '2026-02-01T18:30:00Z'
const first = { date: '2026-02-01', sales: 12100, collections: 700, invoices: 3, cancelled: 1 }
const report = {
  start: '2026-01-01',
  end,
  days: [
    { ...first, date: '2026-01-31', sales: 99000 },
    first,
    { ...first, date: end, sales: -100, collections: 1100, invoices: 0, cancelled: 0 },
  ],
}
const base = { deviceId: 'fixture', sessionId: 'shift', createdAt: now }
const customerId = 'training-0'
const gps = { photo: 'PRIVATE', latitude: 7, longitude: 81, accuracy: 10 }
const item = { sku: 'X', qty: 1, price: 100, discountBps: 0, taxBps: 0 }
function fixture() {
  const data = sample()
  if (!data.policy) throw Error('Practice policy missing')
  const state = setup({ ...data, report, policy: { ...data.policy, target: 15000 } }, base.deviceId)
  state.events = [
    { ...base, id: 'shift', type: 'checkin', payload: { ...gps, stock: {}, route: state.route } },
    {
      ...base,
      id: 'visit',
      type: 'visit',
      payload: { ...gps, customerId, arrival: now, outcome: 'closed', remark: 'PRIVATE' },
    },
    {
      ...base,
      id: 'sale',
      type: 'sale',
      payload: {
        customerId,
        reference: 'R',
        total: 90,
        cash: 10,
        lines: [
          { ...item, discountAmount: 10 },
          { ...item, sku: 'FREE', freeIssue: true },
        ],
        payments: [{ method: 'Card', amount: 20, referenceNo: 'PRIVATE' }],
      },
    },
    {
      ...base,
      id: 'receipt',
      type: 'payment',
      payload: {
        customerId,
        method: 'Split',
        amount: 40,
        allocations: [],
        payments: [
          { method: 'Cash', amount: 20 },
          { method: 'Card', amount: 20, referenceNo: 'PRIVATE' },
        ],
      },
    },
    { ...base, id: 'out', type: 'checkout', payload: { ...gps, cash: 30, stock: {}, remark: 'PRIVATE' } },
  ]
  return state
}
function show(state: State, home = false, demo = false) {
  const noop = async () => {}
  const desk: Desk = {
    state,
    demo,
    queue: [{ id: 'visit', status: 'Conflict' }],
    online: false,
    syncing: false,
    busy: false,
    cart: { customerId: '', lines: [] },
    go: vi.fn(),
    done: noop,
    update: noop,
    back: noop,
    run: noop,
    chooseRoute: noop,
    saveDraft: noop,
    sync: noop,
    logout: noop,
    print: noop,
    dispatch: vi.fn(),
  }
  render(<Context.Provider value={desk}>{home ? <DashboardSummary /> : <Reports />}</Context.Provider>)
  return desk
}
const choose = (value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Report' }), { target: { value } })
beforeEach(() => {
  vi.setSystemTime(new Date(now))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('uses Colombo midnight, inclusive dates and complete posting windows only', () => {
  expect(salesDay(Date.parse(now) - 1)).toBe('2026-02-01')
  expect(salesDay(now)).toBe(end)
  expect(postedTotals(report, today)?.sales).toBe(-100)
  expect(postedTotals(report, monthToDate(end))).toEqual({
    sales: 12000,
    collections: 1800,
    invoices: 3,
    cancelled: 1,
  })
  expect(postedTotals(report, { start: '2025-12-01', end })).toBeUndefined()
  expect(postedTotals(report, { start: end, end: '2026-02-03' })).toBeUndefined()
  expect(postedTotals(report, { start: report.start, end: report.start })?.sales).toBe(0)
  expect(reportSchema.safeParse({ ...report, days: [first, first] }).success).toBe(false)
  expect(reportSchema.safeParse({ ...report, days: [{ ...first, sales: 1.2 }] }).success).toBe(false)
  expect(basisPoints(1, 0)).toBeUndefined()
  expect(basisPoints(2, 3)).toBe(6667)
})

it('matches recorded sales to the same visit, ignoring aliases, orders, other routes and replays', () => {
  const state = fixture()
  const visit = state.events.find((e) => e.type === 'visit')
  if (!visit) throw Error('Missing visit')
  visit.payload.outcome = 'sale'
  state.routes = [state.route, 'Other']
  const sale: FieldEvent = {
    ...base,
    id: 'second',
    type: 'sale',
    payload: {
      customerId: 'temp',
      lines: [item, { ...item, sku: 'Y' }],
      cash: 0,
      total: 200,
      reference: 'B',
    },
  }
  state.events.push(
    {
      ...base,
      id: 'temp',
      type: 'customer',
      payload: { ...state.customers[0], id: 'temp', contactName: 'Synthetic owner', photo: 'PRIVATE' },
    },
    sale,
    sale,
    {
      ...base,
      id: 'other',
      sessionId: 'other',
      type: 'checkin',
      payload: { ...gps, stock: {}, route: 'Other' },
    },
    { ...sale, id: 'foreign', sessionId: 'other' },
    { ...sale, id: 'wrong-device', deviceId: 'another' },
    { ...sale, id: 'old', createdAt: '2026-02-01T18:29:59Z' },
    { ...sale, id: 'removed', payload: { ...sale.payload, customerId: 'removed' } },
    {
      ...base,
      id: 'draft',
      type: 'order',
      payload: { customerId, lines: [item], total: 100, special: false, delivery: end, reason: '' },
    },
  )
  const result = deviceTotals(state, [{ id: 'temp', status: 'Synced', reference: customerId }], today)
  expect(result).toMatchObject({
    sales: 290,
    cash: 30,
    other: 40,
    visits: 1,
    productiveCalls: 1,
    skusPerCall: 2,
    utilisation: 333,
    coverage: 2500,
    productiveOutlets: 1,
    pending: 3,
  })
  expect(result.reach).toEqual([
    { sku: 'X', units: 2 },
    { sku: 'Y', units: 1 },
  ])
  expect(JSON.stringify(result)).not.toContain('PRIVATE')
})

it('keeps sales, collections and attendance on their original routes within one shift', () => {
  const state = fixture()
  const original = state.route
  const other = 'Other'
  state.routes = [original, other]
  // A legacy check-in and receipt lack event-level routes. This same outlet is
  // served again after a switch, so a customer filter cannot separate the visits.
  const sale = state.events.find((e) => e.type === 'sale')
  const visit = state.events.find((e) => e.type === 'visit')
  const endShift = state.events.find((e) => e.type === 'checkout')
  if (!sale || !visit || !endShift) throw Error('Missing shift events')
  sale.route = original
  visit.payload.outcome = 'sale'
  endShift.route = other
  state.events.push(
    { ...visit, id: 'other-visit', route: other },
    { ...sale, id: 'other-device', route: other, deviceId: 'foreign' },
  )
  state.route = other
  expect(deviceTotals(state, [], today)).toMatchObject({
    sales: 0, cash: 0, other: 0, productiveCalls: 0, visits: 1, pending: 0,
  })
  state.events.push({
    ...sale,
    id: 'other-sale',
    route: other,
    payload: { customerId, reference: 'Other bill', total: 200, cash: 200, lines: [{ ...item, qty: 2 }] },
  })
  const switched = deviceTotals(state, [], today)
  expect(switched).toMatchObject({
    sales: 200, cash: 200, other: 0, productiveCalls: 1, visits: 1, pending: 1,
    reach: [{ sku: 'X', units: 2 }],
  })
  expect(switched.history.map((row) => row.id).sort()).toEqual(['other-visit', 'out'])
  state.route = original
  const before = deviceTotals(state, [], today)
  expect(before).toMatchObject({
    sales: 90, cash: 30, other: 40, productiveCalls: 1, visits: 1, pending: 2,
    reach: [{ sku: 'X', units: 1 }],
  })
  expect(before.history.map((row) => row.id).sort()).toEqual(['shift', 'visit'])
})

it('uses immutable server balances and distinguishes unknown dates from current or overdue invoices', () => {
  const state = fixture()
  state.customers[0].serverDue = 900
  state.invoices = [0, 1, 30, 31, 60, 61, 90, 91, undefined].map((days, i) => ({
    id: String(i),
    reference: `INV-${i}`,
    customerId,
    createdAt: now,
    total: 100,
    paid: 100,
    serverDue: 100,
    outstanding: 0,
    lines: [],
    dueDate:
      days === undefined ? undefined : new Date(Date.parse(end) - days * 86400000).toISOString().slice(0, 10),
  }))
  state.invoices.push({ ...state.invoices[0], id: 'local', serverDue: undefined, outstanding: 100 })
  expect(ageing(state)?.buckets.map((b) => b.amount)).toEqual([100, 200, 200, 200, 100, 100])
  show(state)
  choose('Ageing')
  expect(screen.getByText(money(900))).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox', { name: 'Ageing band' }), { target: { value: '4' } })
  expect(screen.getByText(/INV-7/)).toBeTruthy()
  expect(screen.queryByText(/INV-6/)).toBeNull()
})

it('ignores obsolete counting settings and cannot confirm a visit with an unrelated sale', () => {
  const state = fixture()
  state.report = { ...report, productiveCall: 'invoice', coverage: 'visited' }
  const sale = state.events.find((e) => e.type === 'sale')
  if (!sale) throw Error('Fixture sale missing')
  state.events.push(
    { ...sale, id: 'second' },
    {
      ...base,
      id: 'visit2',
      type: 'visit',
      payload: { ...gps, customerId: 'training-1', arrival: now, outcome: 'sale', remark: '' },
    },
  )
  expect(deviceTotals(state, [], today)).toMatchObject({
    productiveCalls: 0,
    productiveOutlets: 1,
    coverage: 2500,
    sales: 180,
  })
  expect(reportSchema.safeParse({ ...state.report, coverage: 'unknown' }).success).toBe(false)
})

it('shows only posted figures against target and navigates to reports', () => {
  const desk = show(fixture(), true)
  expect(screen.getByText(money(12000))).toBeTruthy()
  expect(screen.getByText(money(1100))).toBeTruthy()
  expect(screen.getByText('80.00%')).toBeTruthy()
  expect(screen.queryByText(money(90))).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Reports' }))
  expect(desk.go).toHaveBeenCalledWith('Reports')
})

it('separates posted and recorded figures, updates filters and hides private evidence', () => {
  show(fixture())
  expect(screen.getByText(money(12000))).toBeTruthy()
  expect(screen.getByText(money(90))).toBeTruthy()
  expect(screen.getByText(money(70))).toBeTruthy()
  choose('KPIs')
  expect(screen.getAllByText('25.00%')).toHaveLength(2)
  fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2026-01-31' } })
  expect(screen.getByRole('alert')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Today' }))
  choose('Attendance history')
  expect(screen.getByText('Duty on')).toBeTruthy()
  expect(screen.getByText('Duty off')).toBeTruthy()
  choose('Visit history')
  expect(screen.getByText(/Shop closed/)).toBeTruthy()
  expect(screen.getByText('Conflict')).toBeTruthy()
  expect(document.body.innerHTML).not.toContain('PRIVATE')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'No matching shop' } })
  expect(screen.getByText(/No matching records/)).toBeTruthy()
})

it('keeps old snapshots usable without inventing postings or balances', () => {
  const state = fixture()
  delete state.report
  delete state.downloadedAt
  delete state.policy
  show(state, true)
  expect(screen.getByText('Device activity')).toBeTruthy()
  expect(screen.getAllByText(money(90))).toHaveLength(2)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(ageing(state)).toBeUndefined()
})

it('never renders retained financial data in browse-only mode', () => {
  const state = { ...fixture(), readOnly: true }
  show(state, true)
  show(state)
  expect(document.body.textContent).toBe('')
})

const analytics = {
  ...report,
  assigned: 4,
  metrics: [
    {
      date: first.date,
      buyers: [0],
      visits: 2,
      calls: 1,
      skuCount: 3,
      gross: 10000,
      discount: 1000,
      units: [{ sku: 'A', units: 15 }],
    },
    {
      date: end,
      buyers: [0, 1],
      visits: 3,
      calls: 1,
      skuCount: 2,
      gross: 5000,
      discount: 100,
      units: [
        { sku: 'A', units: 10 },
        { sku: 'B', units: 2 },
      ],
    },
  ],
  targets: [
    {
      month: '2026-02',
      route: '',
      product: '',
      category: '',
      sales: 15000,
      collections: 4000,
      days: [first, report.days[2]],
    },
    {
      month: '2026-02',
      route: 'R1',
      product: 'A',
      category: 'Daily',
      sales: 6000,
      collections: 0,
      days: [first],
    },
  ],
}
it('Q96–108 rolls up confirmed days, distinct buyers, discounted amounts, units, cancellations and returns', () => {
  const parsed = reportSchema.parse(analytics)
  expect(postedIndicators(parsed, monthToDate(end))).toEqual({
    visits: 5,
    productiveCalls: 2,
    productiveOutlets: 2,
    skusPerCall: 2.5,
    coverage: 5000,
    utilisation: 733,
    reach: [
      { sku: 'A', units: 25 },
      { sku: 'B', units: 2 },
    ],
  })
  expect(postedIndicators(parsed, today)?.productiveOutlets).toBe(2)
  expect(postedIndicators(parsed, { start: '2025-01-01', end })).toBeUndefined()
  const periods = monthlyProgress(parsed, end)
  expect(periods[0]).toMatchObject({
    sales: 12000,
    collections: 1800,
    salesProgress: 8000,
    collectionProgress: 4500,
  })
  expect(periods[0].days.map((d) => d.salesProgress)).toEqual([8067, 8000])
  expect(periods[1]).toMatchObject({ scope: 'R1 · A · Daily', sales: 12100, collectionProgress: undefined })
  expect(
    reportSchema.safeParse({ ...analytics, metrics: [analytics.metrics[0], analytics.metrics[0]] }).success,
  ).toBe(false)
  expect(postedIndicators({ ...parsed, assigned: 0, metrics: [] }, today)).toMatchObject({
    coverage: undefined,
    utilisation: undefined,
    skusPerCall: undefined,
  })
  show({ ...fixture(), report: parsed })
  choose('KPIs')
  for (const value of [
    'ERPNext · Confirmed activity',
    '25 units',
    '2.50',
    '7.33%',
    '25.00%',
    '50.00%',
    '80.00%',
    '45.00%',
  ]) {
    expect(screen.getByText(value)).toBeTruthy()
  }
  expect(screen.queryByText('1 unit')).toBeNull()
})
