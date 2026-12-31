import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { Native } from '../plugins/native'
import { sample } from '../packages/client'
import { setup, newEvent, apply } from '../packages/engine'
import { signal } from '../packages/observability'
vi.mock('../packages/observability', () => ({ signal: vi.fn() }))
vi.mock('../plugins/native', () => ({
  isAndroid: true,
  Native: { registration: vi.fn(), invoiceChanges: vi.fn(), bootstrap: vi.fn(), commit: vi.fn(), resume: vi.fn(), load: vi.fn(), sync: vi.fn(), logout: vi.fn() },
}))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it('resumes offline, drains on reconnect and hides the route after a device rejection', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const state = setup(sample(), 'emulator')
  const checkin = newEvent(state, 'checkin', {
    photo: 'data:image/jpeg;base64,YQ==',
    stock: { N045: 18, N066: 12, N061: 24 },
    latitude: 7,
    longitude: 80,
    accuracy: 4,
  })
  const snapshot = { version: 1, state: JSON.stringify(apply(state, checkin)) }
  const account = {
    deviceId: 'emulator',
    user: 'training',
    roles: ['Field Salesperson'],
    expiresAt: Date.now() + 60000,
  }
  vi.mocked(Native.resume).mockResolvedValue(account)
  vi.mocked(Native.load)
    .mockResolvedValueOnce({ ...snapshot, queue: [{ id: checkin.id, status: 'Pending' }] })
    .mockResolvedValue({
      ...snapshot,
      queue: [{ id: checkin.id, status: 'Synced', reference: 'SHIFT' }],
      lastSync: Date.now(),
    })
  vi.mocked(Native.sync).mockResolvedValueOnce(undefined).mockRejectedValueOnce({ code: 'AUTH_REQUIRED' })
  render(<App />)
  await screen.findByText(/1 pending/)
  expect(Native.sync).not.toHaveBeenCalled()
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(Native.sync).toHaveBeenCalledTimes(1))
  await screen.findByText(/0 pending/)
  await waitFor(() => expect(signal).toHaveBeenCalledWith('sync'))
  online.mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await screen.findByText('Welcome back')
  expect(screen.queryByText('Kandy North')).toBeNull()
  expect(Native.logout).toHaveBeenCalledOnce()
})

it('does not report a successful sync for an unchanged receipt time or a remaining upload', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const state = setup(sample(), 'emulator')
  const start = newEvent(state, 'checkin', {
    photo: 'data:image/jpeg;base64,YQ==', stock: { N045: 18, N066: 12, N061: 24 },
    latitude: 7, longitude: 80, accuracy: 4,
  })
  const lastSync = Date.now() - 1000
  const snapshot = { version: 3, state: JSON.stringify(apply(state, start)), lastSync }
  const pending = { id: start.id, status: 'Conflict' as const }
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 60000,
  })
  vi.mocked(Native.load)
    .mockResolvedValueOnce({ ...snapshot, queue: [pending] })
    .mockResolvedValueOnce({ ...snapshot, queue: [pending], lastSync: lastSync + 100 })
    .mockResolvedValue({ ...snapshot, queue: [{ ...pending, status: 'Synced', reference: 'SHIFT' }],
      lastSync: lastSync + 100 })
  render(<App />)
  await waitFor(() => expect(Native.load).toHaveBeenCalledTimes(2))
  await screen.findByText(/1 failed/)
  fireEvent(window, new Event('online'))
  await screen.findByText(/0 pending/)
  expect(Native.sync).toHaveBeenCalledTimes(2)
  expect(signal).not.toHaveBeenCalledWith('sync')
})

it('applies an open-shift transfer through Android bootstrap and a state-only ledger commit', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const data = sample()
  data.policy!.version = 1
  data.products[1].stock = 0
  const state = setup(data, 'emulator')
  state.sessionId = 'shift'
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 60000,
  })
  vi.mocked(Native.load).mockResolvedValue({ version: 3, state: JSON.stringify(state), queue: [] })
  vi.mocked(Native.registration).mockResolvedValue({
    status: 'Active', openSession: 'shift', transferRevision: 'loaded',
  })
  data.products[1].stock = 12
  data.policy!.returnStock = {
    sessionId: 'shift', changes: [{ sku: 'N066', qty: 12 }], transferRevision: 'loaded',
    transfers: [{ sku: 'N066', before: 0, after: 12, at: '2026-12-29T01:35:25+05:30' }],
  }
  vi.mocked(Native.bootstrap).mockResolvedValue({ data: JSON.stringify(data) })
  vi.mocked(Native.commit).mockResolvedValue({ version: 4 })
  render(<App />)
  await waitFor(() => expect(Native.commit).toHaveBeenCalledOnce())
  const [commit] = vi.mocked(Native.commit).mock.calls[0]
  expect(commit).toMatchObject({ version: 3, events: [] })
  expect(JSON.parse(commit.state).products[1].stock).toBe(12)
  fireEvent.click(screen.getByText(/0 pending/))
  fireEvent.click(await screen.findByText(/Vehicle transfers/))
  expect(screen.getByText('0 → 12')).toBeTruthy()
  expect(screen.getByText(/N066 · 29 Dec/)).toBeTruthy()
})

it('automatically refreshes a stale settled Android shift without transfer changes or another invoice upload', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const data = sample()
  data.policy!.version = 1
  const state = setup(data, 'emulator')
  state.sessionId = 'shift'
  state.downloadedAt = Date.now() - 65_000
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 60_000,
  })
  vi.mocked(Native.load).mockResolvedValue({
    version: 3, state: JSON.stringify(state), queue: [], lastSync: Date.now() - 1000,
  })
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active', openSession: 'shift', transferRevision: '' })
  data.customers[0].outstanding = 5000
  vi.mocked(Native.bootstrap).mockResolvedValue({ data: JSON.stringify(data) })
  vi.mocked(Native.commit).mockResolvedValue({ version: 4 })
  render(<App />)
  await waitFor(() => expect(Native.commit).toHaveBeenCalledOnce())
  const [commit] = vi.mocked(Native.commit).mock.calls[0]
  expect(commit.events).toEqual([])
  expect(JSON.parse(commit.state).customers[0]).toMatchObject({ outstanding: 5000, serverDue: 5000 })
  expect(Native.sync).not.toHaveBeenCalled()
  expect(Native.bootstrap).toHaveBeenCalledOnce()
})

it('refreshes Android banks on resume during a draft without a route download', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const data = sample()
  data.policy!.version = 1
  const state = setup(data, 'emulator')
  state.sessionId = 'shift'
  state.draft = { customerId: 'training-0', lines: [{ sku: 'N045', qty: 1, price: 45000, discountBps: 0, taxBps: 0 }] }
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 60000,
  })
  vi.mocked(Native.load).mockResolvedValue({ version: 3, state: JSON.stringify(state), queue: [] })
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active' })
  vi.mocked(Native.commit).mockResolvedValue({ version: 4 })
  render(<App />)
  await waitFor(() => expect(Native.sync).toHaveBeenCalledOnce())
  const bankDirectory = { banks: ['HNB'], chequeBanks: ['HNB'], checkoutMethods: ['Cheque'], bankRevision: 2 }
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active', bankDirectory })
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() => expect(Native.commit).toHaveBeenCalledOnce())
  const [commit] = vi.mocked(Native.commit).mock.calls[0]
  expect(commit.events).toEqual([])
  expect(JSON.parse(commit.state)).toMatchObject({ draft: state.draft, policy: { version: 1, ...bankDirectory } })
  expect(Native.bootstrap).not.toHaveBeenCalled()
})

it.each([1, 2])('uses an offline Android bank edit at revision %i without extending the work window', async (bankRevision) => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const data = sample()
  data.policy!.version = 1
  const state = setup(data, 'emulator')
  const bankDirectory = { bankRevision, banks: ['Bank B'], chequeBanks: ['Bank B'], checkoutMethods: ['Cheque'] }
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 60000,
  })
  vi.mocked(Native.load).mockResolvedValue({ version: 3, state: JSON.stringify(state), queue: [], bankDirectory })
  vi.mocked(Native.commit).mockResolvedValue({ version: 4 })
  render(<App />)
  await waitFor(() => expect(Native.commit).toHaveBeenCalledOnce())
  const [commit] = vi.mocked(Native.commit).mock.calls[0]
  expect(commit.events).toEqual([])
  expect(JSON.parse(commit.state)).toEqual(JSON.parse(JSON.stringify({ ...state, policy: { ...state.policy, ...bankDirectory } })))
  expect(Native.registration).not.toHaveBeenCalled()
  expect(Native.bootstrap).not.toHaveBeenCalled()
})

it('persists Android cancellations without touching a draft, queue or stock after reconnect', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const data = sample(true)
  const bill = data.invoices[0]
  data.policy!.version = 1
  bill.paid = 0
  bill.outstanding = bill.total
  data.customers[3].outstanding = bill.total
  const state = setup(data, 'emulator')
  state.sessionId = 'shift'
  state.draft = { customerId: bill.customerId, lines: [bill.lines[0]] }
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 60000,
  })
  vi.mocked(Native.load).mockResolvedValue({ version: 3, state: JSON.stringify(state), queue: [] })
  vi.mocked(Native.registration).mockResolvedValue({
    status: 'Active', openSession: 'shift', transferRevision: 'conflict', invoiceChanges: true,
  })
  vi.mocked(Native.invoiceChanges).mockResolvedValue({
    user: state.user, route: state.route, warehouse: state.warehouse,
    cancelled: [{ reference: bill.reference, customerId: bill.customerId }],
  })
  vi.mocked(Native.commit).mockResolvedValue({ version: 4 })
  render(<App />)
  await screen.findByText(/0 pending/)
  expect(Native.invoiceChanges).not.toHaveBeenCalled()
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(Native.commit).toHaveBeenCalledOnce())
  expect(Native.invoiceChanges).toHaveBeenCalledWith({ route: state.route })
  const [write] = vi.mocked(Native.commit).mock.calls[0]
  expect(write).toMatchObject({ version: 3, events: [] })
  const saved = JSON.parse(write.state)
  expect(saved.invoices).toEqual([])
  expect(saved.customers[3]).toMatchObject({ outstanding: 0, serverDue: 0 })
  expect(saved.products).toEqual(state.products)
  expect(saved.draft).toEqual(state.draft)
  expect(Native.bootstrap).not.toHaveBeenCalled()
})

it('freezes the Android pending shift on read-only registration and resumes that same queue on reauthorisation', async () => {
  const { FieldStore } = await import('../packages/store')
  const state = setup(sample(), 'emulator')
  state.policy!.version = 1
  const checkin = newEvent(state, 'checkin', {
    photo: 'data:image/jpeg;base64,YQ==', stock: { N045: 18, N066: 12, N061: 24 },
    latitude: 7, longitude: 80, accuracy: 4,
  })
  const disk = { state: JSON.stringify(apply(state, checkin)), version: 1, queue: [{ id: checkin.id, status: 'Pending' as const }] }
  vi.mocked(Native.load).mockImplementation(async () => structuredClone(disk))
  vi.mocked(Native.commit).mockImplementation(async (next) => {
    expect(next.events).toEqual([])
    disk.state = next.state
    return { version: ++disk.version }
  })
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active', readOnly: false })
  const store = new FieldStore({ deviceId: 'emulator', user: 'training', roles: [], expiresAt: Date.now()+60000 }, () => {})
  await store.initialize()
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active', readOnly: true })
  await store.sync(true)
  expect(JSON.parse(disk.state).readOnly).toBe(true)
  expect(Native.sync).not.toHaveBeenCalled()
  await expect(store.dispatch('checkout', { stock: {}, cash: 0, remark: '', photo: 'photo', latitude: 7,
    longitude: 80, accuracy: 4 })).rejects.toThrow(/Posting disabled/)
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active', readOnly: false })
  await store.sync()
  expect(Native.sync).toHaveBeenCalledOnce()
  expect(JSON.parse(disk.state).readOnly).toBe(false)
  expect(JSON.parse(disk.state).events).toEqual([checkin])
  expect(store.hasPendingUploads()).toBe(true)
})

it('keeps downloading Android route data between shifts while the app stays open', async () => {
  // Before check-in the browser refreshes a settled route every 15 minutes. An
  // Android device left open used to refresh only bank choices until restart.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const data = sample()
  data.policy!.version = 1
  const state = setup(data, 'emulator')
  vi.mocked(Native.resume).mockResolvedValue({
    deviceId: 'emulator', user: 'training', roles: ['Field Salesperson'], expiresAt: Date.now() + 3_600_000,
  })
  vi.mocked(Native.load).mockResolvedValue({ version: 3, state: JSON.stringify(state), queue: [] })
  vi.mocked(Native.registration).mockResolvedValue({ status: 'Active' })
  vi.mocked(Native.bootstrap).mockResolvedValue({ data: JSON.stringify(data) })
  vi.mocked(Native.commit).mockResolvedValue({ version: 4 })
  render(<App />)
  await waitFor(() => expect(Native.bootstrap).toHaveBeenCalledOnce())
  await waitFor(() => expect(Native.commit).toHaveBeenCalledOnce())
  // A recent download is not repeated on every foreground poll.
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() => expect(Native.registration).toHaveBeenCalledTimes(3))
  expect(Native.bootstrap).toHaveBeenCalledOnce()
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 16 * 60_000)
  data.customers[0].outstanding = 7000
  vi.mocked(Native.bootstrap).mockResolvedValue({ data: JSON.stringify(data) })
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() => expect(Native.bootstrap).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(Native.commit).toHaveBeenCalledTimes(2))
  const [commit] = vi.mocked(Native.commit).mock.calls[1]
  expect(commit.events).toEqual([])
  expect(JSON.parse(commit.state).customers[0].outstanding).toBe(7000)
})


it('does not consume an Android idle refresh slot while the server has requested backoff', async () => {
  const { FieldStore } = await import('../packages/store')
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const state = setup(sample(), 'emulator')
  const retryAt = now + 120_000
  vi.mocked(Native.load).mockResolvedValue({ version: 3, state: JSON.stringify(state), queue: [],
    syncHealth: { lastAttempt: now, retryAt, serverLimit: true, attempts: 1 },
  })
  const store = new FieldStore({ deviceId: 'emulator', user: 'training', roles: [], expiresAt: now + 600_000 }, () => {})
  await store.initialize()
  expect(store.claimIdleRouteDownload()).toBe(false)
  now = retryAt
  expect(store.claimIdleRouteDownload()).toBe(true)
  expect(store.claimIdleRouteDownload()).toBe(false)
})
