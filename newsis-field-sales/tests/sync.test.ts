import { afterEach, expect, it, vi } from 'vitest'
import { FieldStore, type Snapshot } from '../packages/store'
import { sample, download, push, rpc, ApiError } from '../packages/client'
import { receipt } from '../packages/receipt'
import { saveBrowser, loadBrowser } from '../packages/browser-store'
import type { NativeSnapshot } from '../plugins/native'
vi.mock('../packages/browser-store', () => ({ saveBrowser: vi.fn(), loadBrowser: vi.fn() }))
vi.mock('../packages/client', async (orig) => ({
  ...(await orig<typeof import('../packages/client')>()),
  push: vi.fn(),
  rpc: vi.fn(),
  download: vi.fn(),
}))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
async function route() {
  let disk: NativeSnapshot = { version: 0, state: null, queue: [] }
  vi.mocked(loadBrowser).mockImplementation(async () => structuredClone(disk))
  vi.mocked(saveBrowser).mockImplementation(async (_, next) => {
    disk = structuredClone({ ...next, version: disk.version + 1 })
    return disk
  })
  vi.mocked(download).mockResolvedValue(sample())
  vi.mocked(rpc).mockResolvedValue({ status: 'Active' })
  vi.stubGlobal('navigator', {
    onLine: true,
    locks: { request: (_: string, _opts: object, go: (lock: boolean) => Promise<void>) => go(true) },
  })
  let saved: Snapshot
  const start = () =>
    new FieldStore({ user: 'training', roles: [], deviceId: 'test', expiresAt: Date.now() + 50000 }, (s) => {
      saved = s
    })
  const store = start()
  await store.initialize()
  await store.dispatch('checkin', {
    photo: 'data:image/jpeg;base64,YQ==',
    latitude: 7,
    longitude: 80,
    accuracy: 5,
    stock: { N045: 18, N066: 12, N061: 24 },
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
