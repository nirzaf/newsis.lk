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
it('locks a revoked device without clearing local financial events', async () => {
  const { store, latest } = await route()
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Revoked' })
  await expect(store.sync(true)).rejects.toMatchObject({ code: 403 })
  expect(push).not.toHaveBeenCalled()
  expect(latest().queue).toHaveLength(2)
})
