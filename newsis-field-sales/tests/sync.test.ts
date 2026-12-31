import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { FieldStore, type Snapshot } from '../packages/store'
import { InvoiceHolds } from '../packages/invoice-holds'
import { sample, download, push, rpc, ApiError } from '../packages/client'
import * as location from '../packages/location'
import { expireEvidence, requireWindow } from '../packages/recovery'
import { deviceTotals, salesDay } from '../packages/reporting'
import { receipt } from '../packages/receipt'
import { sessionTotals } from '../apps/mobile/src/desk'
import { saveBrowser, loadBrowser } from '../packages/browser-store'
import type { NativeSnapshot } from '../plugins/native'
vi.mock('../packages/browser-store', () => ({ saveBrowser: vi.fn(), loadBrowser: vi.fn() }))
vi.mock('../packages/client', async (orig) => ({
  ...(await orig<typeof import('../packages/client')>()),
  push: vi.fn(),
  rpc: vi.fn(),
  download: vi.fn(),
}))
beforeEach(() => {
  vi.spyOn(location, 'currentFix').mockResolvedValue({ latitude: 7.2, longitude: 80.6, accuracy: 5 })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
async function route(initial = sample(), online = true, lifetime = 50_000) {
  let disk: NativeSnapshot = { version: 0, state: null, queue: [] }
  vi.mocked(loadBrowser).mockImplementation(async () => structuredClone(disk))
  vi.mocked(saveBrowser).mockImplementation(async (_, next) => {
    disk = structuredClone({ ...next, version: disk.version + 1 })
    return disk
  })
  vi.mocked(download).mockResolvedValue(initial)
  vi.mocked(rpc).mockResolvedValue({ status: 'Active' })
  vi.stubGlobal('navigator', {
    onLine: online,
    locks: { request: (_: string, _opts: object, go: (lock: boolean) => Promise<void>) => go(true) },
  })
  let saved: Snapshot
  const start = () =>
    new FieldStore({ user: 'training', roles: [], deviceId: 'test', expiresAt: Date.now() + lifetime }, (s) => {
      saved = s
    })
  const store = start()
  await store.initialize()
  await store.dispatch('checkin', {
    photo: 'data:image/jpeg;base64,YQ==',
    latitude: 7,
    longitude: 80,
    accuracy: 5,
    stock: Object.fromEntries(initial.products.map((p) => [p.sku, p.stock])),
  })
  const sale = await store.dispatch('sale', {
    cash: 15000,
    total: 45000,
    reference: '',
    customerId: 'training-0',
    lines: [{ sku: 'N045', qty: 1, price: 45000, discountBps: 0, taxBps: 0 }],
  })
  return { start, store, sale, latest: () => saved }
}
async function legacyQueue() {
  const { store, sale, start, latest } = await route()
  const preOrder = await store.dispatch('order', {
    customerId: sale.payload.customerId,
    lines: sale.payload.lines,
    total: sale.payload.total,
    delivery: '2099-01-01',
    reason: '',
    special: false,
  })
  store.stop()
  // Simulate an older persisted outbox, without enabling creation of special orders.
  const snapshot = structuredClone(latest())
  const legacy = {
    ...preOrder,
    id: 'legacy',
    payload: { ...preOrder.payload, special: true, reason: 'Old request' },
  }
  snapshot.state.events.splice(1, 0, legacy)
  snapshot.queue.splice(1, 0, { id: legacy.id, status: 'Pending' })
  vi.mocked(loadBrowser).mockResolvedValueOnce({ ...snapshot, state: JSON.stringify(snapshot.state) })
  const restored = start()
  await restored.initialize()
  return { restored, latest, start, legacy, sale, preOrder }
}

it.each([409, 417])(
  'isolates a legacy order rejection (%i) and preserves the remaining FIFO across restart',
  async (code) => {
    const { restored, start, latest, legacy, sale, preOrder } = await legacyQueue()
    vi.mocked(push)
      .mockResolvedValueOnce({ reference: 'SHIFT' })
      .mockRejectedValueOnce(new ApiError(code, 'Review required'))
      .mockResolvedValueOnce({ reference: 'INV-1' })
      .mockResolvedValueOnce({ reference: 'SO-1' })
    await restored.sync()
    expect(
      vi
        .mocked(push)
        .mock.calls.slice(1)
        .map(([, event]) => event),
    ).toEqual([legacy, sale, preOrder])
    expect(latest().queue.map((q) => q.reference)).toEqual(['SHIFT', undefined, 'INV-1', 'SO-1'])
    expect(latest().queue[1].status).toBe(code === 409 ? 'Conflict' : 'Failed')
    restored.stop()
    const restarted = start()
    await restarted.initialize()
    const next = await restarted.dispatch('order', preOrder.payload)
    vi.mocked(push).mockResolvedValueOnce({ reference: 'SO-2' })
    await restarted.sync()
    expect(push).toHaveBeenCalledTimes(5)
    expect(vi.mocked(push).mock.calls[4][1]).toEqual(next)
    expect(latest().state.events[1]).toEqual(legacy)
    const refreshed = sample()
    refreshed.products[0].stock = 17
    vi.mocked(download).mockResolvedValue(refreshed)
    if (code === 409) {
      vi.mocked(download).mockClear()
      await restarted.sync(true)
      expect(download).toHaveBeenCalledTimes(1)
      expect(latest().state.events[1]).toEqual(legacy)
      expect(latest().queue[1].status).toBe('Conflict')
      expect(push).toHaveBeenCalledTimes(5)
      vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', approvedIds: [legacy.id] })
    }
    vi.mocked(push).mockResolvedValueOnce({ reference: 'EXISTING-RECEIPT' })
    await restarted.sync(true)
    expect(
      vi
        .mocked(push)
        .mock.calls.slice(5)
        .map(([, event]) => event),
    ).toEqual([legacy])
    expect(latest().queue[1].reference).toBe('EXISTING-RECEIPT')
  },
)

it('keeps network backoff and access denial ahead of the financial tail even for a legacy order', async () => {
  const { restored, latest } = await legacyQueue()
  vi.mocked(push)
    .mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockRejectedValueOnce(new TypeError('offline'))
  await restored.sync()
  await restored.sync()
  expect(push).toHaveBeenCalledTimes(2)
  vi.mocked(push).mockRejectedValueOnce(new ApiError(403, 'Denied'))
  await expect(restored.sync(true)).rejects.toMatchObject({ code: 403 })
  expect(push).toHaveBeenCalledTimes(3)
  await restored.sync()
  expect(push).toHaveBeenCalledTimes(3)
  expect(
    latest()
      .queue.slice(1)
      .map((q) => q.status),
  ).toEqual(['Pending', 'Pending', 'Pending'])
})

it('reconciles a lost legacy receipt once and never passes a rejected Pre Order', async () => {
  const { restored, latest, legacy, preOrder, sale } = await legacyQueue()
  const tail = await restored.dispatch('sale', { ...sale.payload, reference: '', cash: sale.payload.total })
  vi.mocked(push)
    .mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockResolvedValueOnce({ reference: 'ORIGINAL' })
    .mockResolvedValueOnce({ reference: 'INV-1' })
    .mockRejectedValueOnce(new ApiError(417, 'Review required'))
  await restored.sync()
  await restored.sync()
  expect(latest().queue[1].reference).toBe('ORIGINAL')
  expect(
    latest()
      .queue.slice(-2)
      .map((q) => q.status),
  ).toEqual(['Failed', 'Pending'])
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SO-1' }).mockResolvedValueOnce({ reference: 'INV-2' })
  await restored.sync(true)
  expect(
    vi
      .mocked(push)
      .mock.calls.slice(1)
      .map(([, event]) => event),
  ).toEqual([legacy, sale, preOrder, preOrder, tail])
})

const bank = {
  method: 'Bank' as const,
  amount: 10000,
  bankId: 'Training Bank',
  referenceNo: 'TEST',
  photo: 'data:image/jpeg;base64,YWJj',
}

it('queues only fully covered mixed invoices with credit disabled and preserves uncleared exposure', async () => {
  const { store, latest, sale, start } = await route()
  const policy = latest().state.policy
  if (!policy) throw Error('Missing fixture policy')
  policy.creditSales = false
  policy.returnCredits = [{ note: 'CN-1', customerId: sale.payload.customerId, amount: 20000 }]
  const input = {
    ...sale.payload,
    reference: '',
    returnCredit: { note: 'CN-1', amount: 20000 },
    payments: [bank],
  }
  const before = structuredClone(latest())
  await expect(store.dispatch('sale', { ...input, cash: input.cash - 1 })).rejects.toThrow('Credit sales')
  await expect(store.dispatch('sale', { ...input, payments: [{ ...bank, photo: '' }] })).rejects.toThrow()
  expect(latest()).toEqual(before)
  const mixed = await store.dispatch('sale', input)
  store.stop()
  const restored = start()
  await restored.initialize()
  expect(latest().state.invoices.at(-1)).toMatchObject({ paid: 35000, pendingBank: 10000 })
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await restored.sync()
  expect(vi.mocked(push).mock.calls[2][1]).toEqual(mixed)
  expect(latest().queue.at(-1)?.status).toBe('Synced')
})

it('keeps a rejected mixed partial invoice ahead of later sales and retries its exact tender', async () => {
  const { store, latest, sale } = await route()
  const mixed = await store.dispatch('sale', { ...sale.payload, reference: '', payments: [bank] })
  const next = await store.dispatch('sale', { ...sale.payload, reference: '', cash: sale.payload.total })
  vi.mocked(push)
    .mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockResolvedValueOnce({ reference: 'INV-1' })
    .mockRejectedValueOnce(new ApiError(417, 'Full payment required'))
  await store.sync()
  await store.sync()
  expect(
    latest()
      .queue.slice(2)
      .map((q) => q.status),
  ).toEqual(['Failed', 'Pending'])
  vi.mocked(push).mockResolvedValueOnce({ reference: 'INV-2' }).mockResolvedValueOnce({ reference: 'INV-3' })
  await store.sync(true)
  expect(
    vi
      .mocked(push)
      .mock.calls.slice(2)
      .map(([, event]) => event),
  ).toEqual([mixed, mixed, next])
})

it('resumes after an interrupted acknowledgement without recreating the sale', async () => {
  const { store, start, sale, latest } = await route()
  expect(receipt(latest(), sale.id)).toContain('PROVISIONAL')
  vi.mocked(push)
    .mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockRejectedValueOnce(new TypeError('offline'))
  await store.sync()
  expect(latest().queue.map((q) => q.status)).toEqual(['Synced', 'Pending'])
  store.stop()
  const restored = start()
  await restored.initialize()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'INV-1' })
  await restored.sync(true)
  expect(vi.mocked(push).mock.calls[2][1]).toEqual(sale)
  expect(receipt(latest(), sale.id)).toContain('INV-1')
  expect(latest().state.products[0].stock).toBe(17)
  expect(latest().state.invoices).toHaveLength(1)
  expect(download).toHaveBeenCalledTimes(1)
})
it('stops at a conflict and retries the dependency before the invoice', async () => {
  const { store, latest } = await route()
  vi.mocked(push).mockRejectedValueOnce(new ApiError(417, 'inventory mismatch'))
  await store.sync()
  await store.sync()
  expect(latest().queue.map((q) => q.status)).toEqual(['Failed', 'Pending'])
  expect(push).toHaveBeenCalledTimes(1)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync(true)
  expect(latest().queue.map((q) => q.status)).toEqual(['Synced', 'Synced'])
})
it('restores only a same-shift draft with renewed device approval, never queue or postings', async () => {
  const { store, sale, latest } = await route()
  const draft = { customerId: sale.payload.customerId, lines: sale.payload.lines }
  await store.saveDraft(draft)
  await expect(store.recoverDraft(false)).rejects.toThrow('authorisation')
  const approved = sample()
  if (!approved.policy) throw Error('Missing fixture policy')
  approved.policy.recovery = true
  vi.mocked(download).mockResolvedValue(approved)
  const current = latest().state
  current.policy = approved.policy
  await store.recoverDraft(false)
  await expect(store.recoverDraft(true)).rejects.toThrow('empty')
  await store.saveDraft()
  vi.mocked(download).mockResolvedValueOnce(sample())
  await expect(store.recoverDraft(true)).rejects.toThrow('Support')
  const queue = structuredClone(latest().queue)
  await expect(store.recoverDraft(true)).resolves.toEqual(draft)
  expect(latest().queue).toEqual(queue)
  expect(latest().state.invoices).toEqual(current.invoices)
  await store.recoverDraft(false)
  await store.dispatch('order', {
    ...draft,
    delivery: '2099-01-01',
    special: false,
    reason: '',
    total: sale.payload.total,
  })
  expect(latest().state.recovery).toBeUndefined()
})

it('retains the exact failed head on conflict and unlocks later records only after manual review', async () => {
  const { store, latest, start } = await route()
  const original = latest().state.events[0]
  vi.mocked(push).mockRejectedValueOnce(new ApiError(409, 'Snapshot changed'))
  await store.sync()
  store.stop()
  const restarted = start()
  await restarted.initialize()
  await restarted.sync()
  expect(latest().queue.map((q) => q.status)).toEqual(['Conflict', 'Pending'])
  expect(push).toHaveBeenCalledTimes(1)
  await restarted.sync(true)
  expect(push).toHaveBeenCalledTimes(1)
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', approvedIds: [latest().queue[1].id] })
  await restarted.sync(true)
  expect(push).toHaveBeenCalledTimes(1)
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', approvedIds: [original.id] })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await restarted.sync(true)
  expect(vi.mocked(push).mock.calls[1][1]).toEqual(original)
  expect(latest().queue.map((q) => q.reference)).toEqual(['SHIFT', 'INV-1'])
})

it('does not publish a partial order or clear the saved draft when storage is full', async () => {
  const { store, latest, sale, start } = await route()
  const draft = { lines: sale.payload.lines, customerId: sale.payload.customerId }
  await store.saveDraft(draft)
  const prior = structuredClone(latest())
  vi.mocked(saveBrowser).mockRejectedValueOnce(new Error('Storage full'))
  await expect(
    store.dispatch('order', { ...draft, special: false, reason: '', delivery: '2099-01-01', total: 45000 }),
  ).rejects.toThrow('Storage')
  expect(latest()).toEqual(prior)
  store.stop()
  await start().initialize()
  expect(latest().queue).toEqual(prior.queue)
  expect(latest().state.draft).toEqual(draft)
})

it('locks a revoked device without clearing local financial events', async () => {
  const { store, latest } = await route()
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Revoked' })
  await expect(store.sync(true)).rejects.toMatchObject({ code: 403 })
  expect(push).not.toHaveBeenCalled()
  expect(latest().queue).toHaveLength(2)
})

it('refreshes contacts, full catalogue and history on a settled shift without duplicating its invoice', async () => {
  const { store, sale, latest, start } = await route()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const downloaded = sample(true)
  downloaded.products[0].stock = 17
  downloaded.customers[0].area = 'New Town'
  downloaded.customers[0].email = 'updated@example.com'
  downloaded.customers[0].outstanding = 30000
  downloaded.policy!.returnCredits = [{ note: 'CN-1', customerId: 'training-0', amount: 350 }]
  downloaded.policy!.pendingReturns = [
    { id: 'RTN-1', customerId: 'training-0', invoiceId: 'INV-1', sku: 'N045', freeIssue: false, qty: 1 },
  ]
  downloaded.invoices.push({
    ...latest().state.invoices[0],
    id: 'INV-1',
    reference: 'INV-1',
    outstanding: 30000,
  })
  vi.mocked(download).mockResolvedValue(downloaded)
  await store.sync(true)
  const { state } = latest()
  expect(state.sessionId).toBeTruthy()
  expect(state.products).toHaveLength(4)
  expect(state.customers[0].area).toBe('New Town')
  expect(state.customers[0].email).toBe('updated@example.com')
  expect(state.invoices.map((i) => i.id)).toEqual(['TRAINING-INV-001', sale.id])
  expect(state.invoices[1].reference).toBe('INV-1')
  expect(state.policy?.pendingReturns?.[0].invoiceId).toBe(sale.id)
  expect(state.policy?.returnCredits?.[0].customerId).toBe('training-0')
  store.stop()
  const restored = start()
  await restored.initialize()
  expect(latest().state).toEqual(state)
  const stockMismatch = structuredClone(downloaded)
  stockMismatch.products[0].stock = 200
  vi.mocked(download).mockResolvedValueOnce(stockMismatch)
  await expect(restored.sync(true)).rejects.toThrow('Vehicle stock changed')
  expect(latest().state.products[0].stock).toBe(17)
})
it('automatically downloads inspected returns and confirmed balances while an open shift has no pending uploads', async () => {
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const { store, sale, latest, start } = await route(sample(), true, 600_000)
  const returned = await store.dispatch('return', {
    invoiceId: sale.id, sku: 'N045', qty: 1, damaged: true, category: 'Damage', reason: 'Broken seal',
  })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockResolvedValueOnce({ reference: 'INV-1' }).mockResolvedValueOnce({ reference: 'RETURN-1' })
  await store.sync()
  expect(latest().queue.every(row => row.status === 'Synced')).toBe(true)
  expect(latest().state.policy?.pendingReturns?.[0]?.id).toBe(returned.id)
  const original = structuredClone(latest())
  const downloaded = sample()
  downloaded.products[0].stock = 17
  downloaded.customers[0].outstanding = 15000
  downloaded.policy!.pendingReturns = []
  downloaded.policy!.returnHistory = [{
    id: returned.id, at: new Date(now).toISOString(), customerId: sale.payload.customerId,
    invoiceId: 'INV-1', status: 'Approved', note: 'CN-1', category: 'Damage', warehouse: 'Quarantine',
    items: [{ sku: 'N045', qty: 1, freeIssue: false }],
  }]
  downloaded.invoices.push({
    ...original.state.invoices[0], id: 'INV-1', reference: 'INV-1', outstanding: 15000,
  })
  vi.mocked(download).mockResolvedValue(downloaded)
  vi.mocked(rpc).mockResolvedValue({ status: 'Active', openSession: original.state.sessionId, transferRevision: '' })
  now += 59_999
  await store.sync()
  expect(download).toHaveBeenCalledTimes(1)
  expect(latest().state.policy?.pendingReturns).toHaveLength(1)
  now += 1
  await Promise.all([store.sync(), store.sync(), store.sync()])
  expect(download).toHaveBeenCalledTimes(2)
  expect(latest().state.customers[0]).toMatchObject({ serverDue: 15000, outstanding: 15000 })
  expect(latest().state.invoices[0]).toMatchObject({ id: sale.id, reference: 'INV-1', outstanding: 15000 })
  expect(latest().state.policy?.pendingReturns).toEqual([])
  expect(latest().state.policy?.returnHistory?.[0]).toMatchObject({
    id: returned.id, invoiceId: 'INV-1', status: 'Approved', note: 'CN-1',
  })
  expect(latest().state.downloadedAt).toBe(now)
  expect(latest().state.events).toEqual(original.state.events)
  expect(latest().queue).toEqual(original.queue)
  expect(push).toHaveBeenCalledTimes(3)
  store.stop()
  const restarted = start()
  await restarted.initialize()
  await restarted.sync()
  expect(download).toHaveBeenCalledTimes(2)
  expect(push).toHaveBeenCalledTimes(3)
})

it('bounds failed periodic shift refreshes and never replaces an offline or draft snapshot', async () => {
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const { store, sale, latest } = await route(sample(), true, 600_000)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const draft = { customerId: sale.payload.customerId, lines: sale.payload.lines }
  await store.saveDraft(draft)
  now += 60_000
  await store.sync()
  expect(download).toHaveBeenCalledTimes(1)
  expect(latest().state.draft).toEqual(draft)
  await store.saveDraft()
  const online = navigator.onLine
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
  await store.sync()
  expect(download).toHaveBeenCalledTimes(1)
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true })
  const original = structuredClone(latest())
  const bad = sample()
  bad.products[0].stock = 18
  vi.mocked(download).mockResolvedValue(bad)
  await expect(store.sync()).rejects.toThrow('Vehicle stock changed')
  expect(latest().state.products).toEqual(original.state.products)
  expect(latest().queue).toEqual(original.queue)
  await store.sync()
  expect(download).toHaveBeenCalledTimes(2)
  expect(store.routeRefreshNotice()).toContain('Vehicle stock changed')
  const good = sample()
  good.products[0].stock = 17
  good.customers[0].outstanding = 25000
  good.invoices.push({ ...original.state.invoices[0], id: 'INV-1', reference: 'INV-1', outstanding: 25000 })
  vi.mocked(download).mockResolvedValue(good)
  // Explicit sync remains available even before the automatic retry deadline.
  await store.sync(true)
  expect(download).toHaveBeenCalledTimes(3)
  expect(latest().state.customers[0].serverDue).toBe(25000)
  expect(store.routeRefreshNotice()).toBe('')
  expect(latest().queue).toEqual(original.queue)
  expect(push).toHaveBeenCalledTimes(2)
})

it('backs off repeated failed automatic shift refreshes and resets after a successful pull', async () => {
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const { store, latest } = await route(sample(), true, 7_200_000)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const original = structuredClone(latest())
  const bad = sample()
  bad.products[0].stock = 18
  vi.mocked(download).mockResolvedValue(bad)
  const calls = () => vi.mocked(download).mock.calls.length
  const base = calls()
  // First automatic attempt after one minute fails, then waits 2, 4, 8 and 15 minutes.
  now += 60_000
  await expect(store.sync()).rejects.toThrow('Vehicle stock changed')
  expect(calls()).toBe(base + 1)
  for (const [minutes, failures] of [[2, 2], [4, 3], [8, 4], [15, 5], [15, 6]] as const) {
    now += minutes * 60_000 - 1
    await store.sync()
    expect(calls()).toBe(base + failures - 1)
    now += 1
    await expect(store.sync()).rejects.toThrow('Vehicle stock changed')
    expect(calls()).toBe(base + failures)
  }
  expect(latest().state.products).toEqual(original.state.products)
  expect(latest().queue).toEqual(original.queue)
  const good = sample()
  good.products[0].stock = 17
  vi.mocked(download).mockResolvedValue(good)
  now += 15 * 60_000
  await store.sync()
  expect(calls()).toBe(base + 7)
  expect(store.routeRefreshNotice()).toBe('')
  // After a success the normal one-minute interval applies again.
  now += 60_000
  await store.sync()
  expect(calls()).toBe(base + 8)
  expect(push).toHaveBeenCalledTimes(2)
})

it('preserves a draft saved during an automatic download and applies the new snapshot only after the draft is finished', async () => {
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const { store, sale, latest } = await route(sample(), true, 600_000)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const original = structuredClone(latest())
  const updated = sample()
  updated.products[0].stock = 17
  updated.customers[0].outstanding = 22000
  updated.invoices.push({
    ...original.state.invoices[0], id: 'INV-1', reference: 'INV-1', outstanding: 22000,
  })
  let arriving!: (value: typeof updated) => void
  let started!: () => void
  const beginning = new Promise<void>(resolve => { started = resolve })
  vi.mocked(download).mockImplementationOnce(() => new Promise(resolve => {
    arriving = resolve
    started()
  })).mockResolvedValue(updated)
  now += 60_000
  const refreshing = store.sync()
  await beginning
  const draft = { customerId: sale.payload.customerId, lines: sale.payload.lines }
  await store.saveDraft(draft)
  arriving(updated)
  await refreshing
  expect(latest().state.draft).toEqual(draft)
  expect(latest().state.downloadedAt).toBe(original.state.downloadedAt)
  expect(latest().state.events).toEqual(original.state.events)
  expect(latest().queue).toEqual(original.queue)
  expect(download).toHaveBeenCalledTimes(2)
  await store.saveDraft()
  now += 60_000
  await store.sync()
  expect(latest().state.draft).toBeUndefined()
  expect(latest().state.customers[0].serverDue).toBe(22000)
  expect(latest().state.events).toEqual(original.state.events)
  expect(latest().queue).toEqual(original.queue)
  expect(push).toHaveBeenCalledTimes(2)
})

it('preserves a pending mixed free and discounted sale across logout and replay', async () => {
  const { store, start, latest } = await route()
  const base = { sku: 'N045', price: 45000, qty: 1, discountBps: 0, taxBps: 0 }
  const event = await store.dispatch('sale', {
    customerId: 'training-0',
    reference: '',
    total: 44000,
    cash: 44000,
    lines: [
      { ...base, discountAmount: 1000 },
      { ...base, freeIssue: true },
    ],
  })
  store.stop()
  const restored = start()
  await restored.initialize()
  expect(latest().state.products[0].stock).toBe(15)
  expect(latest().state.invoices.at(-1)?.lines).toEqual(event.payload.lines)
  vi.mocked(push)
    .mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockResolvedValueOnce({ reference: 'INV-1' })
    .mockResolvedValueOnce({ reference: 'INV-2' })
  await restored.sync(true)
  expect(vi.mocked(push).mock.calls.at(-1)?.[1]).toEqual(event)
  expect(receipt(latest(), event.id)).toContain('FREE ISSUE')
  expect(latest().queue.at(-1)?.reference).toBe('INV-2')
})

it('locks a selected route while the day is open or its checkout is pending', async () => {
  const data = { ...sample(), routes: ['Kandy North', 'South'] }
  vi.mocked(loadBrowser).mockResolvedValue({ version: 0, state: null, queue: [] })
  vi.mocked(saveBrowser).mockImplementation(async (_, next) => ({ ...next, version: next.version + 1 }))
  vi.stubGlobal('navigator', { onLine: true })
  vi.mocked(download)
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce({ ...data, route: 'South', customers: [], invoices: [] })
  let current!: Snapshot
  const store = new FieldStore(
    { user: data.user, roles: [], deviceId: 'test', expiresAt: Date.now() + 50000 },
    (s) => {
      current = s
    },
  )
  await store.initialize()
  await expect(store.chooseRoute('Unassigned')).rejects.toThrow()
  await store.chooseRoute('South')
  expect(current.state.customers).toEqual([])
  const point = {
    latitude: 7,
    longitude: 80,
    accuracy: 5,
    stock: Object.fromEntries(data.products.map((p) => [p.sku, p.stock])),
  }
  await expect(store.dispatch('checkin', { ...point, route: 'Kandy North' })).rejects.toThrow()
  await store.dispatch('checkin', { ...point, route: 'South' })
  await expect(store.chooseRoute('Kandy North')).rejects.toThrow()
  await store.dispatch('checkout', { ...point, cash: 0, remark: '' })
  await expect(store.chooseRoute('Kandy North')).rejects.toThrow()
})

it('restores areas only for the original demo shops in an older saved route', async () => {
  const { latest } = await route()
  const state = structuredClone(latest().state)
  for (const shop of state.customers) delete shop.area
  state.customers.push({ ...state.customers[0], id: 'offline-shop' })
  vi.mocked(loadBrowser).mockResolvedValueOnce({ version: 3, state: JSON.stringify(state), queue: [] })
  let restored: Snapshot
  const demo = new FieldStore(
    { user: state.user, roles: [], deviceId: state.deviceId, demo: true, expiresAt: Date.now() + 50000 },
    (snapshot) => {
      restored = snapshot
    },
  )
  await demo.initialize()
  expect(restored!.state.customers[0].area).toBe('Katugastota')
  expect(restored!.state.customers.at(-1)?.area).toBeUndefined()
  demo.stop()
})

it('pauses an open shift and resumes the same outbox after authorization', async () => {
  const { store, sale, latest } = await route()
  const before = latest()
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', readOnly: true })
  await store.sync(true)
  expect(latest().state.readOnly).toBe(true)
  expect(latest().queue).toEqual(before.queue)
  expect(push).not.toHaveBeenCalled()
  await expect(store.saveDraft()).rejects.toThrow('Posting disabled')
  await expect(store.dispatch('sale', sale.payload)).rejects.toThrow('Posting disabled')
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', readOnly: false })
  vi.mocked(push).mockResolvedValue({ reference: 'confirmed' })
  await store.sync()
  expect(push).toHaveBeenCalledTimes(2)
  expect(latest().queue.map((q) => q.id)).toEqual(before.queue.map((q) => q.id))
  expect(latest().queue.every((q) => q.status === 'Synced')).toBe(true)
})

it('Q121 expires at 12 hours and on clock rollback without blocking exact outbox replay', async () => {
  const { store, latest, sale } = await route()
  const now = Date.now()
  const started = now - 12 * 3600000
  expect(() => requireWindow(latest().state, started, now - 1)).not.toThrow()
  expect(() => requireWindow(latest().state, started, now)).toThrow('expired')
  expect(() => requireWindow(latest().state, now + 1, now)).toThrow('expired')
  latest().state.workWindow = { at: started, hours: 12, permit: 'synthetic' }
  const before = structuredClone(latest())
  vi.stubGlobal('navigator', { ...navigator, onLine: false })
  await expect(store.dispatch('sale', sale.payload)).rejects.toThrow('expired')
  await expect(store.saveDraft()).rejects.toThrow('expired')
  expect(latest()).toEqual(before)
  vi.stubGlobal('navigator', { ...navigator, onLine: true })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'SALE' })
  await store.sync(true)
  expect(vi.mocked(push).mock.calls[1][1]).toEqual(sale)
  expect(latest().queue.every((row) => row.status === 'Synced')).toBe(true)
})

it('Q122 enforces per-transaction amount offline and leaves cash and age checks independent', async () => {
  const { store, latest, sale } = await route()
  latest().state.policy!.offlineTransactionLimit = 44999
  latest().state.workWindow = { at: Date.now(), hours: 1, permit: 'synthetic' }
  vi.stubGlobal('navigator', { ...navigator, onLine: false })
  await expect(store.dispatch('sale', { ...sale.payload, reference: '', cash: 45000 })).rejects.toThrow(
    'transaction limit',
  )
  latest().state.policy!.offlineTransactionLimit = 45000
  latest().state.policy!.offlineCreditLimit = 1
  await expect(store.dispatch('sale', { ...sale.payload, reference: '' })).rejects.toThrow(
    'offline allowance',
  )
  const accepted = await store.dispatch('sale', { ...sale.payload, reference: '', cash: 45000 })
  expect(accepted).toMatchObject({ offline: true, offlinePermit: 'synthetic' })
  expect(latest().queue).toHaveLength(3)
})

it('Q125 saves every pending record before the first posting, including the tail of a conflict', async () => {
  const { store, latest } = await route()
  const order: string[] = []
  vi.mocked(rpc).mockImplementation(async (name, _, body) => {
    if (name === 'register') return { status: 'Active', recovery: true }
    if (name !== 'backup_pending') throw Error('Unexpected method')
    order.push((body as { event: { id: string } }).event.id)
    return { state: 'Saved' }
  })
  vi.mocked(push).mockImplementationOnce(async (_, event) => {
    order.push('push-' + event.id)
    throw new ApiError(409, 'Review required')
  })
  const ids = latest().queue.map((q) => q.id)
  await store.sync()
  await store.sync(true)
  expect(order).toEqual([...ids, 'push-' + ids[0]])
  expect(latest().queue.map((q) => q.status)).toEqual(['Conflict', 'Pending'])
})

it('Q126 restores an approved replacement from durable backups and replays each original UUID once', async () => {
  const { latest, sale, store } = await route()
  const events = latest().state.events.map((event) => ({ ...event, deviceId: 'replacement' }))
  store.stop()
  let snapshot!: Snapshot
  const grant = { status: 'Active', pendingIds: events.map((e) => e.id), recovery: true }
  const session = {
    deviceId: 'replacement',
    user: 'training',
    roles: [],
    expiresAt: Date.now() + 50000,
    registration: grant,
  }
  vi.mocked(loadBrowser).mockResolvedValueOnce({ version: 0, state: null, queue: [] })
  const remaining = new Map(events.map((e) => [e.id, e]))
  vi.mocked(rpc).mockImplementation(async (name, _, body) => {
    if (name === 'register')
      return { ...grant, pendingIds: [...remaining.keys()], openSession: events[0].sessionId }
    if (name === 'restore_pending')
      return { state: 'Saved', event: remaining.get((body as { eventId: string }).eventId) }
    if (name === 'backup_pending') return { state: 'Saved' }
    throw Error('Unexpected request')
  })
  vi.mocked(push).mockImplementation(async (_, e) => {
    expect(remaining.get(e.id)).toEqual(e)
    remaining.delete(e.id)
    return { reference: e.id === sale.id ? 'INV-1' : 'SHIFT' }
  })
  const replacement = new FieldStore(session, (s) => {
    snapshot = s
  })
  await replacement.initialize()
  expect(snapshot.queue.map((q) => q.id)).toEqual(grant.pendingIds)
  await expect(replacement.dispatch('sale', sale.payload)).rejects.toThrow('recovered queue')
  await replacement.sync(true)
  await replacement.sync()
  expect(snapshot.state.pendingRecovery).toBeUndefined()
  expect(snapshot.state.sessionId).toBe(events[0].sessionId)
  expect(snapshot.queue.map((q) => q.reference)).toEqual(['SHIFT', 'INV-1'])
  expect(push).toHaveBeenCalledTimes(2)
})

it('Q29 removes only expired synced attendance evidence and GPS, respecting legal holds', async () => {
  const { latest, sale } = await route()
  const { state, queue } = latest()
  const now = Date.parse(sale.createdAt) + 90 * 86400000
  const incomplete = queue.map((q) => ({ ...q, status: 'Synced' as const }))
  expect(expireEvidence(state, incomplete, now)).toBe(state)
  const synced = incomplete.map(q => ({ ...q, reference: 'ERP-' + q.id }))
  state.events[1].location = { latitude: 1, longitude: 2, accuracy: 5 }
  expect(expireEvidence(state, queue, now)).toBe(state)
  state.policy!.legalHold = true
  expect(expireEvidence(state, synced, now)).toBe(state)
  state.policy!.legalHold = false
  const result = expireEvidence(state, synced, now)
  expect(result.events[0].payload).not.toHaveProperty('photo')
  expect(result.events[0].payload).not.toHaveProperty('latitude')
  expect(result.events[0].payload).toHaveProperty('stock')
  expect(result.events[1].location).toBeUndefined()
  expect(result.events[1].payload).toEqual(sale.payload)
  expect(result.events[1].id).toBe(sale.id)
  expect(expireEvidence(result, synced, now)).toBe(result)
})

it('Q15 accepts a route change only for the approved shift, origin and destination', async () => {
  const { store, latest } = await route()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const data = sample()
  data.products[0].stock = 17
  data.route = 'South'
  data.policy!.routeSwitch = { sessionId: 'another', from: latest().state.route, to: 'South' }
  vi.mocked(download).mockResolvedValue(data)
  await expect(store.sync(true)).rejects.toThrow('Assignment changed')
  data.policy!.routeSwitch.sessionId = latest().state.sessionId!
  await store.sync(true)
  expect(latest().state.route).toBe('South')
  expect(latest().state.events).toHaveLength(2)
})

it('Q15 drains the origin queue before accepting an approved route and tags new sales', async () => {
  const { store, sale, latest } = await route()
  const origin = latest().state.route
  const data = sample()
  data.products[0].stock = 17
  data.route = 'South'
  data.policy!.routeSwitch = { sessionId: latest().state.sessionId!, from: origin, to: data.route }
  vi.mocked(download).mockResolvedValue(data)
  vi.mocked(push)
    .mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync(true)
  expect(latest().state.route).toBe(origin)
  expect(latest().queue.at(-1)?.status).toBe('Pending')
  await store.sync(true)
  expect(vi.mocked(push).mock.calls[2][1]).toEqual(sale)
  expect(sale.route).toBe(origin)
  expect(latest().state.route).toBe(origin)
  expect(latest().queue.every((row) => row.status === 'Synced')).toBe(true)
  // A refresh must start with an already-settled queue.
  await store.sync(true)
  expect(latest().state.route).toBe(data.route)
  const next = await store.dispatch('sale', { ...sale.payload, reference: '', cash: 45000 })
  expect(next.route).toBe(data.route)
  expect(latest().state.events[1]).toEqual(sale)
})

it('syncs ERP transfers during a shift once, defers pending work and rejects unrelated stock', async () => {
  const initial = sample()
  const item = { ...initial.products[1], sku: 'T011', stock: 0, name: 'Shaving Foam' }
  initial.products.push(item)
  const { store, start, latest, sale } = await route(initial)
  const stock = () => latest().state.products.find((p) => p.sku === 'T011')!.stock
  const sessionId = latest().state.sessionId!
  function transfer(revision: string, balance: number, before: number) {
    vi.mocked(rpc).mockResolvedValue({ status: 'Active', openSession: sessionId, transferRevision: revision })
    const data = structuredClone(initial)
    data.products[0].stock = 17
    data.products.at(-1)!.stock = balance
    data.policy!.returnStock = revision ? {
      sessionId,
      changes: [{ sku: 'T011', qty: balance }],
      transferRevision: revision,
      transfers: [{ sku: 'T011', before, after: balance, at: '2026-12-29T01:35:25+05:30' }],
    } : { sessionId, changes: [] }
    vi.mocked(download).mockResolvedValue(data)
    return data
  }
  transfer('load', 12, 0)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  expect(stock()).toBe(0)
  expect(download).toHaveBeenCalledTimes(1)
  const draft = { customerId: sale.payload.customerId, lines: sale.payload.lines }
  await store.saveDraft(draft)
  await store.sync()
  expect(download).toHaveBeenCalledTimes(1)
  expect(latest().state.draft).toEqual(draft)
  await store.saveDraft()
  await store.sync()
  expect(stock()).toBe(12)
  await store.sync()
  expect(download).toHaveBeenCalledTimes(2)
  store.stop()
  const restored = start()
  await restored.initialize()
  await restored.sync()
  await restored.sync(true)
  expect(stock()).toBe(12)
  transfer('unload', 8, 12)
  await restored.sync()
  expect(stock()).toBe(8)
  const bad = transfer('load', 12, 0)
  bad.products[0].stock++
  await expect(restored.sync()).rejects.toThrow('Vehicle stock changed for N045')
  expect(stock()).toBe(8)
  bad.products[0].stock--
  await restored.sync()
  expect(stock()).toBe(12)
  transfer('', 0, 0)
  await restored.sync()
  expect(stock()).toBe(0)
  expect(latest().state.events[1]).toEqual(sale)
  expect(push).toHaveBeenCalledTimes(2)
})

it('refreshes a cancelled sale once, retains the original event and flags unrelated differences', async () => {
  const { store, latest, start, sale } = await route()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  expect(sessionTotals(latest().state).cash).toBe(15000)
  const data = sample()
  data.policy!.returnStock = {
    sessionId: latest().state.sessionId!,
    changes: [{ sku: 'N045', qty: 1 }],
    cancelledSales: [sale.id],
  }
  vi.mocked(download).mockResolvedValue(data)
  await store.sync(true)
  store.stop()
  const restored = start()
  await restored.initialize()
  await restored.sync(true)
  expect(latest().state.products[0].stock).toBe(18)
  expect(latest().state.events[1]).toEqual(sale)
  expect(sessionTotals(latest().state)).toMatchObject({ cash: 0, sales: 0, count: 0 })
  expect(push).toHaveBeenCalledTimes(2)
  data.products[0].stock = 19
  await expect(restored.sync(true)).rejects.toThrow('Vehicle stock changed for N045')
  await restored.dispatch('checkout', {
    photo: 'data:image/jpeg;base64,YQ==', latitude: 7, longitude: 80, accuracy: 5, stock: {}, cash: 0, remark: '',
  })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'CLOSED' })
  vi.mocked(download).mockResolvedValue(sample())
  await restored.sync(true)
  expect(latest().state.policy?.returnStock).toBeUndefined()
  restored.stop()
  const reopened = start()
  await reopened.initialize()
  await reopened.sync(true)
  const day = salesDay(sale.createdAt)
  expect(latest().state.events[1]).toEqual(sale)
  expect(latest().state.cancelledSales).toEqual([sale.id])
  expect(deviceTotals(latest().state, latest().queue, { start: day, end: day })).toMatchObject({
    cash: 0, sales: 0, other: 0,
  })
})

it('Q82 refreshes only verified stock changes once across retries and restart', async () => {
  const { store, latest, start } = await route()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const data = sample()
  const sessionId = latest().state.sessionId!
  const changes = [{ sku: 'N045', qty: 1 }]
  data.policy!.returnCredits = [{ note: 'CN-1', customerId: 'training-0', amount: 45000 }]
  data.policy!.returnStock = { sessionId: 'wrong-shift', changes }
  vi.mocked(download).mockResolvedValue(data)
  await expect(store.sync(true)).rejects.toThrow('return history')
  data.policy!.returnStock.sessionId = sessionId
  await store.sync(true)
  await store.sync(true)
  expect(latest().state.products[0].stock).toBe(18)
  expect(latest().state.policy?.returnCredits).toEqual(data.policy!.returnCredits)
  store.stop()
  const restored = start()
  await restored.initialize()
  data.products[0].stock = 19
  await expect(restored.sync(true)).rejects.toThrow('Vehicle stock changed')
  expect(latest().state.products[0].stock).toBe(18)
  data.products[0].stock = 17
  delete data.policy!.returnStock
  await expect(restored.sync(true)).rejects.toThrow('return history')
  data.policy!.returnStock = { sessionId, changes: [...changes, ...changes] }
  await expect(restored.sync(true)).rejects.toThrow('Duplicate vehicle')
  data.policy!.returnStock = { sessionId, changes: [{ sku: 'N045', qty: -1 }] }
  data.products[0].stock = 16
  await restored.sync(true)
  expect(latest().state.products[0].stock).toBe(16)
  expect(latest().queue).toHaveLength(2)
})

it('Q24 captures a fresh transaction fix outside the strict payload and stores nothing on GPS failure', async () => {
  const { store, latest, sale } = await route()
  // Pending pre-upgrade snapshots can lack a policy version. New sales still require GPS.
  delete latest().state.policy!.version
  const fix = { latitude: 7.1, longitude: 80.5, accuracy: 6 }
  const capture = vi.mocked(location.currentFix).mockClear()
    .mockRejectedValueOnce(Error('No location fix'))
    .mockResolvedValueOnce(fix)
  const input = { ...sale.payload, reference: '', cash: 45000 }
  await expect(store.dispatch('sale', input)).rejects.toThrow('No location fix')
  expect(latest().queue).toHaveLength(2)
  const captured = await store.dispatch('sale', input)
  expect(capture).toHaveBeenNthCalledWith(2, false)
  expect(captured.payload).not.toHaveProperty('location')
  expect(captured.location).toEqual(fix)
  expect(latest().state.events.at(-1)).toEqual(captured)
})

it('Q127 preserves the unsynced queue through offline check-out, restart and ordered delivery', async () => {
  const { store, latest, start } = await route()
  latest().state.policy!.version = 1
  latest().state.workWindow = { at: Date.now(), hours: 12, permit: 'synthetic' }
  vi.stubGlobal('navigator', { ...navigator, onLine: false })
  const ids = latest().queue.map((q) => q.id)
  const close = await store.dispatch('checkout', {
    photo: 'data:image/jpeg;base64,YQ==',
    latitude: 7,
    longitude: 80,
    accuracy: 5,
    stock: {},
    cash: 15000,
    remark: '',
  })
  ids.push(close.id)
  expect(latest().state.sessionId).toBeNull()
  store.stop()
  const restarted = start()
  await restarted.initialize()
  expect(latest().queue.map((q) => q.id)).toEqual(ids)
  expect(latest().queue.every((q) => q.status === 'Pending')).toBe(true)
  vi.stubGlobal('navigator', { ...navigator, onLine: true })
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await restarted.sync()
  expect(vi.mocked(push).mock.calls.map(([, event]) => event.id)).toEqual(ids)
  expect(latest().queue.every((q) => q.status === 'Synced')).toBe(true)
})

it('refreshes discount limits and removes a zero-stock web parent without losing the shift or sale', async () => {
  const { store, latest, sale } = await route()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync()
  const shift = latest().state.sessionId
  const old = sample()
  old.products[0].stock = 17
  old.products[0].maxDiscountBps = 0
  old.products.push({ ...old.products[0], sku: 'WEB-PARENT', catalogOnly: true, stock: 0 })
  vi.mocked(download).mockResolvedValue(old)
  await store.sync(true)
  expect(latest().state.products.at(-1)?.sku).toBe('WEB-PARENT')
  const fresh = sample()
  fresh.products[0].stock = 17
  vi.mocked(download).mockResolvedValue(fresh)
  await store.sync(true)
  expect(latest().state.sessionId).toBe(shift)
  expect(latest().state.products.map(p => p.sku)).not.toContain('WEB-PARENT')
  expect(latest().state.products[0]).toMatchObject({ sku: 'N045', stock: 17, maxDiscountBps: 10000 })
  expect(latest().state.events[1]).toEqual(sale)
  expect(push).toHaveBeenCalledTimes(2)
  store.stop()
})

it('V4-12 keeps the exact sale, collection, return and visit across lost acknowledgements and restart', async () => {
  const { store, start, latest, sale } = await route()
  const customerId = sale.payload.customerId
  const payment = await store.dispatch('payment', {
    customerId, method: 'Cash', amount: 1000, allocations: [{ invoiceId: sale.id, amount: 1000 }],
  })
  await store.dispatch('return', {
    invoiceId: sale.id, sku: 'N045', qty: 1, damaged: true, category: 'Damage', reason: 'Broken seal',
  })
  await store.dispatch('visit', {
    customerId: 'training-1', arrival: payment.createdAt, outcome: 'closed', remark: 'Closed today',
    latitude: 7, longitude: 80, accuracy: 5,
  })
  const events = structuredClone(latest().state.events)
  const accepted = new Map<string, unknown>()
  vi.mocked(push).mockImplementation(async (_, event) => {
    if (!accepted.has(event.id)) {
      accepted.set(event.id, structuredClone(event))
      throw new TypeError('Connection lost after server commit')
    }
    expect(event).toEqual(accepted.get(event.id))
    return { reference: 'ERP-' + event.id }
  })
  let current = store
  for (let i = 0; i < events.length; i++) {
    await current.sync(true)
    expect(latest().queue[i]).toMatchObject({ id: events[i].id, status: 'Pending' })
    current.stop()
    current = start()
    await current.initialize()
  }
  await current.sync(true)
  expect([...accepted.keys()]).toEqual(events.map((e) => e.id))
  expect(latest().queue.map((q) => q.status)).toEqual(events.map(() => 'Synced'))
  expect(latest().state.invoices.filter((inv) => inv.id === sale.id)).toHaveLength(1)
  expect(push).toHaveBeenCalledTimes(events.length * 2)
  current.stop()
})

it('holds multi-item depot loads offline, restores the UUID and syncs once after reconnect', async () => {
  const { store, start, latest } = await route()
  const payload = {
    source: 'Training depot', destination: latest().state.warehouse,
    lines: [{ sku: 'N045', qty: 3 }, { sku: 'N066', qty: 2 }],
  }
  Object.assign(navigator, { onLine: false })
  const before = structuredClone(latest().state.products)
  const load = await store.dispatch('load', payload)
  expect(latest().state.products).toEqual(before)
  expect(latest().state.policy?.depot?.available).toMatchObject({ N045: 27, N066: 18 })
  await expect(store.dispatch('load', { ...payload, lines: [{ sku: 'N045', qty: 28 }] })).rejects.toThrow(/Insufficient depot stock/)
  await expect(store.dispatch('load', { ...payload, destination: 'other' })).rejects.toThrow(/assigned vehicle/)
  await expect(store.dispatch('load', { ...payload, lines: [...payload.lines, ...payload.lines] })).rejects.toThrow(/distinct/)
  store.stop()
  const restored = start()
  await restored.initialize()
  expect(latest().queue.at(-1)).toMatchObject({ id: load.id, status: 'Pending' })
  await restored.sync()
  expect(push).not.toHaveBeenCalled()
  Object.assign(navigator, { onLine: true })
  vi.mocked(push).mockImplementation(async (_, event) => ({ reference: event.id }))
  await restored.sync()
  await restored.sync()
  expect(vi.mocked(push).mock.calls.filter(([, event]) => event.id === load.id)).toHaveLength(1)
  expect(latest().queue.at(-1)).toMatchObject({ status: 'Synced', reference: load.id })
  restored.stop()
})

it('refreshes bank choices without rebasing a draft, retrying a conflict or advancing route policy', async () => {
  const initial = sample()
  initial.policy!.version = 1
  const { store, sale, latest, start } = await route(initial)
  const draft = { customerId: sale.payload.customerId, lines: sale.payload.lines }
  await store.saveDraft(draft)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockRejectedValueOnce(new ApiError(409, 'Conflict'))
  vi.mocked(rpc).mockResolvedValue({ status: 'Active' })
  await store.sync()
  await store.sync() // Let the existing conflict backup finish before comparing queue snapshots.
  const { queue, state } = structuredClone(latest())
  expect(queue[1].status).toBe('Conflict')
  const banks = Array.from({ length: 30 }, (_, i) => 'Bank ' + i)
  const directory = { banks, chequeBanks: banks, checkoutMethods: ['Bank', 'Cheque'], bankRevision: 2 }
  vi.mocked(rpc).mockImplementation(async (method) =>
    method === 'register' ? { status: 'Active', bankDirectory: directory } : { state: 'Pending' })
  await store.sync()
  expect(latest().state).toEqual({ ...state, policy: { ...state.policy, ...directory } })
  expect(latest().queue).toEqual(queue)
  expect(latest().state.draft).toEqual(draft)
  vi.mocked(saveBrowser).mockClear()
  await store.sync()
  expect(saveBrowser).not.toHaveBeenCalled()
  for (const invalid of [{ ...directory, bankRevision: 1, chequeBanks: [] }, { ...directory, banks: [] }]) {
    vi.mocked(rpc).mockResolvedValue({ status: 'Active', bankDirectory: invalid })
    await store.sync()
  }
  expect(latest().state.policy?.chequeBanks).toEqual(banks)
  vi.mocked(rpc).mockResolvedValue({ status: 'Active', bankDirectory: { ...directory, bankRevision: 3, chequeBanks: [], checkoutMethods: ['Bank'] } })
  await store.sync()
  store.stop()
  vi.stubGlobal('navigator', { onLine: false })
  await start().initialize()
  expect(latest().state.policy).toMatchObject({ version: 1, bankRevision: 3, chequeBanks: [], checkoutMethods: ['Bank'] })
  expect(latest().queue).toEqual(queue)
  expect(push).toHaveBeenCalledTimes(2)
  expect(download).toHaveBeenCalledTimes(1)
})

it('posts independent sales past a conflict, then automatically retries only the approved UUID and its dependants', async () => {
  const { store, latest, start, sale } = await route()
  const customerId = sale.payload.customerId
  const payment = await store.dispatch('payment', {
    customerId, method: 'Cash', amount: 1000, allocations: [{ invoiceId: sale.id, amount: 1000 }],
  })
  const goods = await store.dispatch('return', {
    invoiceId: sale.id, sku: 'N045', qty: 1, damaged: true, category: 'Damage', reason: 'Broken seal',
  })
  const independent = await store.dispatch('sale', { ...sale.payload, reference: '', customerId: 'training-1', cash: 45000 })
  const close = await store.dispatch('checkout', {
    photo: 'data:image/jpeg;base64,YQ==', latitude: 7, longitude: 80, accuracy: 5, stock: {}, cash: 61000, remark: '',
  })
  const original = structuredClone(sale)
  const shift = latest().state.events[0]
  let approvedIds: string[] = []
  vi.mocked(rpc).mockImplementation(async () => ({ status: 'Active', approvedIds }))
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' })
    .mockRejectedValueOnce(new ApiError(409, 'Replenish stock'))
    .mockImplementation(async (_, e) => ({ reference: 'ERP-' + e.id }))
  const attempts = () => vi.mocked(push).mock.calls.map(([, event]) => event)
  await store.sync()
  expect(attempts()).toEqual([shift, original, independent])
  expect(latest().queue.map((q) => q.status)).toEqual(['Synced', 'Conflict', 'Pending', 'Pending', 'Synced', 'Pending'])
  expect(download).toHaveBeenCalledTimes(1)
  store.stop()
  const restarted = start()
  await restarted.initialize()
  approvedIds = [independent.id]
  await restarted.sync(true)
  expect(attempts()).toEqual([shift, original, independent])
  approvedIds = [original.id]
  await restarted.sync()
  await restarted.sync()
  expect(attempts()).toEqual([shift, original, independent, original, payment, goods, close])
  expect(latest().queue.every((q) => q.status === 'Synced')).toBe(true)
  expect(latest().queue[1].reference).toBe('ERP-' + original.id)
})

it.each([417, 503])('isolates HTTP %i for an invoice while preserving its retry policy', async (code) => {
  const { store, sale, latest } = await route()
  const independent = await store.dispatch('sale', { ...sale.payload, customerId: 'training-1', reference: '', cash: 45000 })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockRejectedValueOnce(new ApiError(code, 'Rejected'))
    .mockResolvedValue({ reference: 'OTHER' })
  await store.sync()
  await store.sync()
  expect(vi.mocked(push).mock.calls.slice(1).map(([, e]) => e)).toEqual([sale, independent])
  expect(latest().queue.map((q) => q.status)).toEqual(['Synced', code === 417 ? 'Failed' : 'Pending', 'Synced'])
  await store.sync(true)
  expect(vi.mocked(push).mock.calls[3][1]).toEqual(sale)
})

it('never sends an invoice whose backup was rejected, but checkpoints and posts other stops', async () => {
  const { store, sale, latest } = await route()
  const independent = await store.dispatch('sale', { ...sale.payload, customerId: 'training-1', reference: '', cash: 45000 })
  vi.mocked(rpc).mockImplementation(async (name, _, body) => {
    if (name === 'register') return { status: 'Active', recovery: true }
    if ((body as { event: { id: string } }).event.id === sale.id) throw new ApiError(413, 'Too large')
    return { state: 'Saved' }
  })
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await store.sync(true)
  expect(vi.mocked(push).mock.calls.map(([, e]) => e.id)).toEqual([latest().queue[0].id, independent.id])
  expect(latest().queue.map((q) => q.status)).toEqual(['Synced', 'Failed', 'Synced'])
})

it('holds a renewed conflict until a new approval and never bypasses read-only access', async () => {
  const { store, sale, latest } = await route()
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockRejectedValue(new ApiError(409, 'Missing cost'))
  await store.sync()
  vi.mocked(rpc).mockResolvedValue({ status: 'Active', approvedIds: [sale.id], readOnly: true })
  await store.sync()
  expect(push).toHaveBeenCalledTimes(2)
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', approvedIds: [sale.id], readOnly: false })
    .mockResolvedValue({ status: 'Active', approvedIds: [], readOnly: false })
  await store.sync()
  await store.sync()
  expect(push).toHaveBeenCalledTimes(3)
  expect(latest().queue[1].status).toBe('Conflict')
})

it('applies a prior shift cancellation exactly once on the next automatic check and protects the new cash total', async () => {
  const { store, latest, sale } = await route()
  vi.mocked(push).mockResolvedValue({ reference: 'POSTED' })
  await store.sync()
  const snapshot = sample()
  const sessionId = latest().state.sessionId!
  const old = crypto.randomUUID()
  snapshot.policy!.returnStock = {
    sessionId, changes: [{ sku: 'N045', qty: 1 }], cancelledSales: [old], transferRevision: 'reversal',
  }
  vi.mocked(rpc).mockResolvedValue({ status: 'Active', openSession: sessionId, transferRevision: 'reversal' })
  vi.mocked(download).mockResolvedValue(snapshot)
  expect(latest().state.products[0].stock).toBe(17)
  await store.sync()
  expect(latest().state.products[0].stock).toBe(18)
  expect(latest().state.cancelledSales).toEqual([old])
  expect(sessionTotals(latest().state).cash).toBe(sale.payload.cash)
  await store.sync()
  expect(download).toHaveBeenCalledTimes(2)
  expect(push).toHaveBeenCalledTimes(2)
  snapshot.products[0].stock++
  await expect(store.sync(true)).rejects.toThrow('Vehicle stock changed')
  expect(latest().state.products[0].stock).toBe(18)
})

it.each([401, 403, 429])('pauses the entire pass for HTTP %i even if the current record is a sale', async (code) => {
  const { store, sale, latest } = await route()
  await store.dispatch('sale', { ...sale.payload, reference: '', customerId: 'training-1', cash: 45000 })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockRejectedValueOnce(new ApiError(code, 'Access'))
  if (code === 429) await store.sync()
  else await expect(store.sync()).rejects.toMatchObject({ code })
  expect(push).toHaveBeenCalledTimes(2)
  expect(latest().queue.map((q) => q.status)).toEqual(['Synced', 'Pending', 'Pending'])
})

it('holds same-stop work, cancellation requests, split allocations and later shifts without freezing other stops', async () => {
  const { sale } = await route()
  const holds = new InvoiceHolds()
  holds.hold({ ...sale, stopId: 'stop' })
  expect(holds.next({ ...sale, stopId: 'stop', id: 'same-stop' })).toBe('wait')
  expect(holds.next({
    ...sale, type: 'order', id: 'cancel', stopId: undefined,
    payload: { ...sale.payload, review: 'cancel_invoice', targetId: sale.id, reason: 'Duplicate', delivery: '', special: false },
  })).toBe('wait')
  expect(holds.next({
    ...sale, type: 'payment', id: 'collection', stopId: 'another-stop',
    payload: { customerId: sale.payload.customerId, amount: 200, method: 'Cash',
      allocations: [{ invoiceId: 'older', amount: 100 }, { invoiceId: sale.id, amount: 100 }] },
  })).toBe('wait')
  expect(holds.next({
    ...sale, type: 'return', id: 'return', stopId: undefined,
    payload: { invoiceId: 'older', sku: 'N045', qty: 1, damaged: true, reason: 'Leak' },
  })).toBe('wait')
  expect(holds.next({ ...sale, stopId: 'another-stop', id: 'linked' })).toBe('wait')
  expect(holds.next({ ...sale, stopId: 'separate', id: 'separate' })).toBe('ready')
  expect(holds.next({ ...sale, stopId: 'new', id: 'new', sessionId: 'tomorrow' })).toBe('stop')
})

function cancelledFixture() {
  const data = sample(true)
  const bill = data.invoices[0]
  Object.assign(bill, { outstanding: 20000, paid: bill.total - 20000, dueDate: '2020-01-01' })
  Object.assign(data.customers[3], { outstanding: 35000, overdue: true })
  data.invoices.push({ ...bill, id: 'KEEP', reference: 'KEEP', outstanding: 15000, dueDate: '2099-01-01' })
  return { data, bill, poll: { user: data.user, route: data.route, warehouse: data.warehouse,
    cancelled: [{ reference: bill.id, customerId: bill.customerId }] } }
}

it('removes only explicitly cancelled debt with a draft and unsent work, once across restart', async () => {
  const { data, bill, poll } = cancelledFixture()
  const { store, start, latest, sale } = await route(data)
  const draft = { customerId: sale.payload.customerId, lines: sale.payload.lines }
  await store.saveDraft(draft)
  const before = structuredClone(latest())
  const access = { status: 'Active', invoiceChanges: true }
  vi.mocked(rpc).mockResolvedValueOnce(access).mockResolvedValueOnce({ ...poll, route: 'Different route' })
  await store.refreshBanks()
  expect(latest()).toEqual(before)
  vi.mocked(rpc).mockResolvedValueOnce(access).mockResolvedValueOnce(poll)
  await store.refreshBanks()
  expect(latest().state.customers[3]).toMatchObject({ serverDue: 15000, outstanding: 15000, overdue: false })
  expect(latest().state.invoices.map(i => i.id)).toEqual(['KEEP', sale.id])
  expect(latest().state.draft).toEqual(draft)
  expect(latest().state.products).toEqual(before.state.products)
  expect(latest().state.events).toEqual(before.state.events)
  expect(latest().queue).toEqual(before.queue)
  expect(latest().state.downloadedAt).toBe(before.state.downloadedAt)
  expect(latest().lastSync).toBe(before.lastSync)
  store.stop()
  const resumed = start()
  await resumed.initialize()
  vi.mocked(rpc).mockResolvedValueOnce(access).mockResolvedValueOnce(poll)
  await resumed.refreshBanks()
  expect(latest().state.customers[3].outstanding).toBe(15000)
  await expect(resumed.dispatch('payment', {
    customerId: bill.customerId, amount: 100, method: 'Cash', allocations: [{ invoiceId: bill.id, amount: 100 }],
  })).rejects.toThrow(/Invoice unavailable/)
  expect(latest().queue).toEqual(before.queue)
})

it('keeps cancellation updates when the same sync rejects a mismatched vehicle count', async () => {
  const { data, poll } = cancelledFixture()
  const { store, latest, sale } = await route(data)
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'ERP-SALE' })
  await store.sync()
  const sessionId = latest().state.sessionId
  const access = { status: 'Active', invoiceChanges: true, openSession: sessionId, transferRevision: 'changed' }
  const stock = structuredClone(latest().state.products)
  vi.mocked(rpc).mockResolvedValueOnce(access).mockResolvedValueOnce({
    ...poll, cancelled: [...poll.cancelled, { reference: 'ERP-SALE', customerId: sale.payload.customerId }],
  })
  await expect(store.sync()).rejects.toThrow(/Vehicle stock changed/)
  expect(latest().state.products).toEqual(stock)
  expect(latest().state.invoices.map(i => i.id)).toEqual(['KEEP'])
  expect(latest().state.customers[3]).toMatchObject({ serverDue: 15000, outstanding: 15000 })
  expect(latest().state.customers[0]).toMatchObject({ serverDue: 0, outstanding: 0 })
  expect(latest().state.cancelledSales).toEqual([sale.id])
  expect(latest().state.events[1]).toEqual(sale)
  expect(latest().queue[1].reference).toBe('ERP-SALE')
})

it('checks again before saving a collection and preserves an earlier queued cash allocation', async () => {
  const { data, bill, poll } = cancelledFixture()
  const { store, latest } = await route(data)
  const cash = { customerId: bill.customerId, method: 'Cash' as const, amount: 5000,
    allocations: [{ invoiceId: bill.id, amount: 5000 }] }
  const payment = await store.dispatch('payment', cash)
  const before = structuredClone(latest().queue)
  latest().state.policy!.version = 2
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', invoiceChanges: true }).mockResolvedValueOnce(poll)
  await expect(store.dispatch('payment', cash)).rejects.toThrow(/Invoice unavailable/)
  expect(latest().state.customers[3]).toMatchObject({ serverDue: 15000, outstanding: 15000 })
  expect(latest().queue).toEqual(before)
  expect(latest().state.events.at(-1)).toEqual(payment)
})

it('retries a failed cancellation read without blocking uploads or trusting a mismatched customer', async () => {
  const { data, bill, poll } = cancelledFixture()
  const { store, latest } = await route(data)
  const access = { status: 'Active', invoiceChanges: true }
  vi.mocked(rpc).mockResolvedValueOnce(access).mockRejectedValueOnce(new ApiError(503, 'Unavailable'))
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'ERP-SALE' })
  await store.sync()
  expect(latest().queue.every(q => q.status === 'Synced')).toBe(true)
  vi.mocked(rpc).mockResolvedValueOnce(access).mockResolvedValueOnce({
    ...poll, cancelled: [{ reference: bill.id, customerId: 'other' }],
  })
  await store.sync()
  expect(latest().state.customers[3].serverDue).toBe(35000)
  vi.mocked(rpc).mockResolvedValueOnce(access).mockResolvedValueOnce(poll)
  await store.sync()
  expect(latest().state.customers[3].serverDue).toBe(15000)
  expect(push).toHaveBeenCalledTimes(2)
})

it.each([
  { state: 'Unknown' },
  { state: 'Saved', eventId: 'another-event' },
  { state: 'Saved', reference: 'another-invoice' },
  { state: 'Saved', conflict: 'another-review' },
])('does not turn malformed backup results into a durable checkpoint and continues another stop %j', async malformed => {
  const { store, sale, latest } = await route()
  const other = await store.dispatch('sale', { ...sale.payload, customerId: 'training-1', reference: '', cash: 45000 })
  vi.mocked(rpc).mockImplementation(async (name, _, body) => {
    if (name === 'register') return { status: 'Active', recovery: true }
    if ((body as { event: { id: string } }).event.id === sale.id) return malformed
    return { state: 'Saved' }
  })
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await store.sync()
  expect(vi.mocked(push).mock.calls.map(([, e]) => e.id)).toEqual([latest().queue[0].id, other.id])
  expect(latest().queue[1]).toMatchObject({ status: 'Pending', issue: 'backup', retryAt: expect.any(Number) })
})

it.each([
  { openSession: { id: 'other' } }, { openSession: '' }, { transferRevision: 12 },
  { invoiceChanges: 'true' }, { offlinePermit: { permit: 'invalid' } }, { offlineHours: 99 },
  { approvedIds: [' '] }, { pendingIds: [' pending '] },
])('rejects malformed registration hints before they mutate a saved queue or permit %j', async hint => {
  const { store, latest } = await route()
  const original = structuredClone(latest())
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', ...hint })
  await expect(store.sync()).rejects.toMatchObject({ code: 502 })
  expect(latest().state).toEqual(original.state)
  expect(latest().queue).toEqual(original.queue)
  expect(push).not.toHaveBeenCalled()
  vi.mocked(rpc).mockResolvedValue({ status: 'Active' })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockResolvedValueOnce({ reference: 'INV-1' })
  await store.sync(true)
  expect(latest().queue.every(row => row.status === 'Synced')).toBe(true)
  expect(vi.mocked(push).mock.calls.map(([, event]) => event.id)).toEqual(original.state.events.map(event => event.id))
})

it('isolates transient backup failures without losing the held allocation or hammering backup', async () => {
  const { store, sale, latest, start } = await route()
  await store.dispatch('payment', { customerId: sale.payload.customerId, method: 'Cash', amount: 1000,
    allocations: [{ invoiceId: sale.id, amount: 1000 }] })
  const other = await store.dispatch('sale', { ...sale.payload, customerId: 'training-1', reference: '', cash: 45000 })
  let rejected = 0
  vi.mocked(rpc).mockImplementation(async (name, _, body) => {
    if (name === 'register') return { status: 'Active', recovery: true }
    if ((body as { event: { id: string } }).event.id === sale.id && ++rejected === 1) throw new ApiError(503, 'unavailable')
    return { state: 'Saved' }
  })
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await store.sync()
  store.stop()
  const next = start()
  await next.initialize()
  await next.sync()
  expect(rejected).toBe(1)
  expect(vi.mocked(push).mock.calls.map(([, e]) => e.id)).toEqual([latest().queue[0].id, other.id])
  await next.sync(true)
  expect(latest().queue.every(q => q.status === 'Synced')).toBe(true)
})

it('honours a server embargo across manual retries and restart, then resumes automatically', async () => {
  const { store, latest, start } = await route()
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  vi.mocked(push).mockRejectedValueOnce(Object.assign(new ApiError(429, 'wait'), { retryAt: now + 30000 }))
    .mockResolvedValue({ reference: 'OK' })
  await store.sync()
  store.stop()
  const next = start()
  await next.initialize()
  await next.sync(true)
  expect(push).toHaveBeenCalledTimes(1)
  clock.mockReturnValue(now + 30001)
  await next.sync()
  expect(latest().queue.every(q => q.status === 'Synced')).toBe(true)
})

it('keeps a rejected backup for review without treating it as permission to post', async () => {
  const { store, latest, sale } = await route()
  vi.mocked(rpc).mockImplementation(async (name, _, body) => name === 'register'
    ? { status: 'Active', recovery: true }
    : { state: (body as { event: { id: string } }).event.id === sale.id ? 'Rejected' : 'Saved' })
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await store.sync()
  await store.sync(true)
  expect(push).toHaveBeenCalledTimes(1)
  expect(latest().queue[1]).toMatchObject({ status: 'Conflict', issue: 'rejected' })
})

it('coalesces simultaneous foreground and reconnect passes before requesting a web lock', async () => {
  const { store } = await route()
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await Promise.all([store.sync(), store.sync(true), store.sync()])
  expect(push).toHaveBeenCalledTimes(2)
})

it('detects an invalid reference and recovers the exact receipt after a local acknowledgement write abort', async () => {
  const { store, start, sale, latest } = await route()
  const results = new Map<string, string>()
  vi.mocked(push).mockImplementation(async (_, event) => {
    if (event.id === sale.id && !results.has(event.id))
      vi.mocked(saveBrowser).mockRejectedValueOnce(new Error('synthetic disk error'))
    results.set(event.id, 'ERP-' + event.id)
    return { reference: results.get(event.id)! }
  })
  await expect(store.sync()).rejects.toThrow()
  expect(latest().queue[1].status).not.toBe('Synced')
  store.stop()
  const next = start()
  await next.initialize()
  await next.sync()
  expect(latest().queue[1]).toMatchObject({ id: sale.id, reference: 'ERP-' + sale.id, status: 'Synced' })
  expect(results.size).toEqual(2)
})

it('drains 1,001 mixed offline entries across dropped acknowledgements, 503s and process restarts', async () => {
  const initial = sample()
  initial.products[0].stock = 300
  const { start, store, latest, sale } = await route(initial, false)
  const started = performance.now()
  // Preserve the serialized store across restarts, but don't keep a test spy
  // copy of every intermediate 1,000-record snapshot in the Vitest call log.
  const save = vi.mocked(saveBrowser)
  const persist = save.getMockImplementation()!
  save.mockImplementation((key, value) => {
    save.mockClear()
    return persist(key, value)
  })
  Object.assign(navigator, { onLine: false })
  let random = 71
  for (let i = 0; i < 250; i++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0
    const customerId = 'training-' + (i ? random >>> 30 : 0)
    const bill = i ? await store.dispatch('sale', { ...sale.payload, customerId, reference: '', cash: 44000 }) : sale
    const collect = await store.dispatch('payment', { customerId, amount: 1000, method: 'Cash',
      allocations: [{ invoiceId: bill.id, amount: 1000 }] })
    await store.dispatch('return', { invoiceId: bill.id, sku: 'N045', qty: 1, damaged: true,
      category: 'Damage', reason: 'Broken seal' })
    await store.dispatch('visit', { customerId, arrival: collect.createdAt, outcome: 'closed', remark: 'Follow up',
      latitude: 7, longitude: 80, accuracy: 5, sequenceReason: 'Route order' })
  }
  expect(latest().queue).toHaveLength(1001)
  expect(latest().state.products[0].stock).toBe(50)
  await store.sync()
  expect(push).not.toHaveBeenCalled()
  const queued = performance.now()
  const expected = new Map(latest().state.events.map((e,i) => [e.id, i]))
  const posted = new Set<string>()
  const interrupted = new Set<string>()
  const ordering: string[] = []
  vi.mocked(push).mockImplementation(async (_, e) => {
    const i = expected.get(e.id)!
    const prerequisite = e.type === 'payment' ? e.payload.allocations[0].invoiceId
      : e.type === 'return' ? e.payload.invoiceId : null
    if (prerequisite && !posted.has(prerequisite)) ordering.push(e.id)
    if (i % 131 === 1 && !interrupted.has(e.id)) {
      interrupted.add(e.id)
      throw new ApiError(503, 'Transient')
    }
    const retry = posted.has(e.id)
    posted.add(e.id)
    if (!retry && i % 107 === 0) throw new TypeError('lost acknowledgement')
    return { reference: 'posted-' + i }
  })
  const clock = vi.spyOn(Date, 'now')
  let time = Date.now()
  Object.assign(navigator, { onLine: true })
  let current = store
  let restarts = 0
  for (; restarts < 32 && current.hasPendingUploads(); restarts++) {
    current.stop()
    clock.mockReturnValue(time += 20000)
    current = start()
    await current.initialize()
    await current.sync()
  }
  expect(ordering).toEqual([])
  expect(interrupted.size).toBe(8)
  expect(posted.size).toBe(expected.size)
  expect(vi.mocked(push).mock.calls.length).toBe(1019)
  expect(latest().queue.every((row, i) => row.status === 'Synced' && row.reference === 'posted-' + i)).toBe(true)
  expect(latest().state.products[0].stock).toBe(50)
  console.info('Synthetic outbox timings (ms)', { enqueue: Math.round(queued - started), drain: Math.round(performance.now() - queued), restarts })
}, 60000)

it('turns a raw HTTP conflict on a backed-up row into an actual supervisor review, then recovers a late receipt', async () => {
  const { store, latest, sale } = await route()
  let late = false
  const requests: string[] = []
  vi.mocked(rpc).mockImplementation(async (name, _, body) => {
    if (name === 'register') return { status: 'Active', recovery: true }
    if ((body as { conflict: boolean }).conflict) {
      requests.push('review')
      return { state: 'Recorded' }
    }
    return { state: 'Saved' }
  })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'shift' }).mockImplementation(async (_, event) => {
    expect(event.id).toBe(sale.id)
    if (!late) throw Object.assign(new ApiError(409, 'Review'), { needsReview: true })
    return { reference: 'original' }
  })
  await store.sync()
  expect(latest().queue[1].status).toBe('Conflict')
  late = true
  await store.sync()
  expect(requests).toEqual(['review'])
  expect(latest().queue[1]).toMatchObject({ status: 'Synced', reference: 'original' })
})

it('limits repeated upstream faults and resumes the tail without an aggressive server loop', async () => {
  const { store, latest, sale } = await route()
  for (let n = 1; n <= 9; n++)
    await store.dispatch('sale', { ...sale.payload, customerId: 'training-' + (n % 4), cash: 45000, reference: '' })
  vi.mocked(push).mockResolvedValueOnce({ reference: 'shift' }).mockRejectedValue(new ApiError(503, 'busy'))
  await store.sync()
  expect(push).toHaveBeenCalledTimes(4)
  expect(latest().syncHealth?.retryAt).toBeGreaterThan(Date.now())
  vi.mocked(push).mockResolvedValue({ reference: 'OK' })
  await store.sync(true)
  expect(latest().queue.every(q => q.status === 'Synced')).toBe(true)
})

it('never resets the ledger or downloads over a nonempty orphan queue', async () => {
  const { store, start, latest } = await route()
  store.stop()
  const disk = { ...latest(), state: null }
  vi.mocked(loadBrowser).mockResolvedValueOnce(disk)
  vi.mocked(saveBrowser).mockClear()
  vi.mocked(download).mockClear()
  await expect(start().initialize()).rejects.toThrow(/saved|support/i)
  expect(saveBrowser).not.toHaveBeenCalled()
  expect(download).not.toHaveBeenCalled()
})

it('refuses cross-account restore and restore status corruption without replacing the ledger', async () => {
  const { store, start, latest, sale } = await route()
  store.stop()
  const snapshot = structuredClone(latest())
  snapshot.state.events.pop()
  snapshot.queue.pop()
  snapshot.queue[0] = { id: snapshot.queue[0].id, reference: 'shift', status: 'Synced' }
  const disk = { ...snapshot, state: JSON.stringify(snapshot.state) }
  vi.mocked(loadBrowser).mockResolvedValue(disk)
  for (const bad of [{ state: 'Saved', event: { ...sale, deviceId: 'other' } }, { state: 'unexpected', event: sale }]) {
    const next = start()
    await next.initialize()
    vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active', recovery: true, pendingIds: [sale.id] })
      .mockResolvedValueOnce(bad)
    await expect(next.sync()).rejects.toThrow(/recovery/i)
    expect(latest().queue).toHaveLength(1)
    expect(push).not.toHaveBeenCalled()
    next.stop()
  }
})

it('holds a damaged sale receipt, retains evidence and still drains an independent stop', async () => {
  const { store, sale, latest, start } = await route()
  const next = await store.dispatch('sale', { ...sale.payload, reference: "", customerId: 'training-1' })
  const disk = structuredClone(latest())
  Object.assign(disk.queue[0], { status: 'Synced', reference: 'SHIFT' })
  Object.assign(disk.queue[1], { status: 'Synced', reference: 'null' })
  vi.mocked(loadBrowser).mockResolvedValue({ ...disk, state: JSON.stringify(disk.state) })
  vi.mocked(push).mockResolvedValue({ reference: 'ERP-2' })
  const restarted = start()
  await restarted.initialize()
  await restarted.sync(true)
  expect(vi.mocked(push).mock.calls.map(([,e]) => e.id)).toEqual([next.id])
  expect(latest().queue[1]).toMatchObject({ id: sale.id, status: 'Failed', issue: 'damaged' })
  expect(restarted.hasPendingUploads()).toBe(true)
  expect(latest().state.events[1]).toEqual(sale)
})

it('fails closed on a broken snapshot without publishing or replacing it', async () => {
  const { latest, start } = await route()
  const disk = structuredClone(latest())
  vi.mocked(loadBrowser).mockResolvedValue({ ...disk, state: JSON.stringify({ ...disk.state, events: null }) })
  vi.mocked(saveBrowser).mockClear()
  await expect(start().initialize()).rejects.toThrow(/Keep.*contact support/i)
  expect(saveBrowser).not.toHaveBeenCalled()
  expect(latest()).toEqual(disk)
})

it('holds a dependency cycle and lets an unrelated customer post', async () => {
  const { latest, start, store, sale } = await route()
  const other = await store.dispatch('sale', { ...sale.payload, reference: "", customerId: 'training-1' })
  const valid = await store.dispatch('sale', { ...sale.payload, reference: "", customerId: 'training-2' })
  const disk = structuredClone(latest())
  Object.assign(disk.state.events[1].payload, { creditApproval: other.id })
  Object.assign(disk.state.events[2].payload, { creditApproval: sale.id })
  vi.mocked(loadBrowser).mockResolvedValue({ ...disk, state: JSON.stringify(disk.state) })
  vi.mocked(push).mockImplementation(async (_,e) => ({ reference: 'ERP-' + e.id }))
  const restored = start()
  await restored.initialize()
  await restored.sync()
  expect(vi.mocked(push).mock.calls.map(([,e]) => e.id)).toEqual([disk.queue[0].id, valid.id])
  expect(latest().queue.slice(1,3).map(q => q.issue)).toEqual(['dependency','dependency'])
})

it('refuses to reprint a cancelled local sale as a valid invoice', async () => {
  const { latest, sale } = await route()
  const cancelled = structuredClone(latest())
  cancelled.state.cancelledSales = [sale.id]
  expect(() => receipt(cancelled, sale.id, true)).toThrow(/cancelled/i)
})

it('delivers a forward visit anchor before its dependent without changing either transaction', async () => {
  const { start, store, sale, latest } = await route()
  const dependent = await store.dispatch('sale', { ...sale.payload, reference: '' })
  expect(dependent.stopId).toBe(sale.id)
  const disk = structuredClone(latest())
  disk.queue = [disk.queue[0], disk.queue[2], disk.queue[1]]
  vi.mocked(loadBrowser).mockResolvedValue({ ...disk, state: JSON.stringify(disk.state) })
  vi.mocked(push).mockImplementation(async (_,e) => ({ reference: 'ERP-' + e.id }))
  const restored = start()
  await restored.initialize()
  await restored.sync()
  await restored.sync()
  expect(vi.mocked(push).mock.calls.map(([,e]) => e.id)).toEqual([disk.queue[0].id, sale.id, dependent.id])
  expect(latest().queue.every(q => q.status === 'Synced')).toBe(true)
})

it('isolates a malformed allocation while protecting the buyer and other linked work', async () => {
  const { start, store, sale, latest } = await route()
  const p = await store.dispatch('payment', { customerId: sale.payload.customerId, method: 'Cash',
    allocations: [{ invoiceId: sale.id, amount: 500 }], amount: 500 })
  const independent = await store.dispatch('sale', { ...sale.payload, customerId: 'training-1', reference: '' })
  await store.dispatch('sale', { ...sale.payload, reference: '' })
  const disk = structuredClone(latest())
  Object.assign(disk.state.events[2].payload, { allocations: [null, ...p.payload.allocations] })
  vi.mocked(loadBrowser).mockResolvedValue({ ...disk, state: JSON.stringify(disk.state) })
  vi.mocked(push).mockImplementation(async (_,e) => ({ reference: 'ERP-' + e.id }))
  const restored = start()
  await restored.initialize()
  await restored.sync()
  expect(vi.mocked(push).mock.calls.map(([,e]) => e.id)).toEqual([disk.queue[0].id, sale.id, independent.id])
  expect(latest().queue[2].issue).toBe('damaged')
  expect(latest().queue[4].issue).toBe('dependency')
})

it.each([new ApiError(408, 'Request timeout'), new TypeError('DNS or TLS failure'), new DOMException('slow', 'TimeoutError')])(
  'preserves the pending receipt through an interrupted request and retry after restart (%#)', async error => {
    const { latest, start, store, sale } = await route()
    vi.mocked(push).mockResolvedValueOnce({ reference: 'SHIFT' }).mockRejectedValueOnce(error)
    await store.sync()
    const row = latest().queue[1]
    expect(row).toMatchObject({ status: 'Pending', issue: 'temporary' })
    expect(row.retryAt).toBeGreaterThan(Date.now())
    expect(row.error).not.toContain(error.message)
    const resumed = start()
    await resumed.initialize()
    await resumed.sync()
    expect(push).toHaveBeenCalledTimes(2)
    vi.spyOn(Date,'now').mockReturnValue(row.retryAt! + 1)
    vi.mocked(push).mockResolvedValueOnce({ reference: 'INV' })
    await resumed.sync()
    expect(vi.mocked(push).mock.calls[2][1]).toEqual(sale)
    expect(latest().queue[1]).toMatchObject({ id: sale.id, status: 'Synced', reference: 'INV' })
  },
)

it('waits for an earlier bottle collection before sending a bottle transfer and keeps other stops moving', async () => {
  // ERPNext checks the vehicle empties balance when it receives a transfer. A
  // transfer sent while the sale that collected those bottles is still waiting
  // is rejected as a validation failure, which used to strand the transfer and
  // every later record until a manual retry.
  const { store, start, latest } = await route(sample(), true, 3_600_000)
  const bottles = await store.dispatch('sale', {
    cash: 0, total: 45000, reference: '', customerId: 'training-1',
    lines: [{ sku: 'N045', qty: 1, price: 45000, discountBps: 0, taxBps: 0 }],
    bottleReturns: [{ sku: 'PKG-BTL-005', qty: 2, baseValue: 200, value: 200 }],
  })
  const transfer = await store.dispatch('bottle_transfer', { lines: [{ sku: 'PKG-BTL-005', qty: 2 }] })
  const later = await store.dispatch('sale', {
    cash: 45000, total: 45000, reference: '', customerId: 'training-2',
    lines: [{ sku: 'N045', qty: 1, price: 45000, discountBps: 0, taxBps: 0 }],
  })
  let collected = false
  let available = true
  vi.mocked(push).mockImplementation(async (_, event) => {
    if (event.id === bottles.id) {
      if (!available) throw new ApiError(503, 'Service unavailable. Changes are queued.')
      collected = true
    }
    if (event.id === transfer.id && !collected)
      throw new ApiError(417, 'Request rejected. Review the record before retrying.')
    return { reference: 'ERP-' + event.type + '-' + event.id.slice(0, 8) }
  })
  available = false
  await store.sync()
  const row = (id: string) => latest().queue.find(q => q.id === id)!
  expect(vi.mocked(push).mock.calls.map(([, e]) => e.id)).not.toContain(transfer.id)
  expect(row(transfer.id)).toMatchObject({ status: 'Pending', issue: 'dependency' })
  expect(row(later.id).status).toBe('Synced')
  // The next automatic pass, after the sale's retry time, delivers both in order.
  available = true
  store.stop()
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 20 * 60_000)
  const restarted = start()
  await restarted.initialize()
  await restarted.sync()
  expect(row(bottles.id).status).toBe('Synced')
  expect(row(transfer.id).status).toBe('Synced')
  const order = vi.mocked(push).mock.calls.map(([, e]) => e.id)
  expect(order.filter(id => id === transfer.id)).toHaveLength(1)
  expect(order.lastIndexOf(bottles.id)).toBeLessThan(order.indexOf(transfer.id))
})


it('fails closed on a damaged bottle collection payload without aborting the browser outbox scan with an exception', async () => {
  const { drainBrowser } = await import('../packages/web-outbox')
  const damaged = { id: 'damaged', type: 'sale', deviceId: 'test', sessionId: 'shift', payload: null } as unknown as import('../packages/contracts').FieldEvent
  const transfer = { id: 'transfer', type: 'bottle_transfer', deviceId: 'test', sessionId: 'shift',
    payload: { lines: [{ sku: 'PKG-BTL-005', qty: 1 }] } } as unknown as import('../packages/contracts').FieldEvent
  const saved = vi.fn(async () => {})
  await expect(drainBrowser(
    { user: 'training', deviceId: 'test', roles: [], expiresAt: Date.now() + 60_000 },
    { status: 'Active' }, [{ id: 'damaged', status: 'Pending' }, { id: 'transfer', status: 'Pending' }],
    [damaged, transfer], false, saved, () => {},
  )).resolves.toBeUndefined()
  expect(saved).toHaveBeenCalledWith('damaged', expect.objectContaining({ status: 'Failed', issue: 'damaged' }), undefined)
  expect(push).not.toHaveBeenCalled()
})
