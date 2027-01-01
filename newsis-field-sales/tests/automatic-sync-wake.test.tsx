import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Snapshot } from '../packages/store'
import App from '../src/App'
import { setup } from '../packages/engine'
import { sample } from '../packages/client'

const mocks = vi.hoisted(() => ({
  publish: undefined as undefined | ((snapshot: Snapshot) => void),
  initial: undefined as Snapshot | undefined,
  sync: vi.fn(),
  resume: vi.fn(),
  stop: vi.fn(),
  idle: false,
  claimIdle: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('../plugins/native', () => ({ isAndroid: true, Native: { resume: mocks.resume, logout: vi.fn() } }))
vi.mock('../packages/observability', () => ({ signal: vi.fn() }))
vi.mock('../packages/store', () => ({
  FieldStore: class {
    constructor(_session: unknown, publish: (snapshot: Snapshot) => void) { mocks.publish = publish }
    async initialize() { mocks.publish!(mocks.initial!) }
    sync = mocks.sync
    lastConfirmedSync() { return 0 }
    hasPendingUploads() { return true }
    routeRefreshNotice() { return '' }
    canPollTransfers() { return !mocks.idle }
    claimIdleRouteDownload = mocks.claimIdle
    refresh = mocks.refresh
    stop = mocks.stop
  },
}))
vi.mock('../apps/mobile/src/Mobile', () => ({
  default: ({ queue }: Snapshot) => <div>{queue.map(row => row.id + ':' + row.status).join(',') || 'Empty queue'}</div>,
}))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  mocks.publish = undefined
  mocks.idle = false
})

it('coalesces new committed identities into a follow-up while never retriggering on the same queue status', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const snapshot = { version: 1, state: setup(sample(), 'emulator'), queue: [] }
  mocks.initial = snapshot
  mocks.resume.mockResolvedValue({ user: 'training', deviceId: 'emulator', roles: [], expiresAt: Date.now() + 60_000 })
  let firstDone!: () => void
  let secondDone!: () => void
  mocks.sync.mockImplementationOnce(() => new Promise<void>(resolve => { firstDone = resolve }))
    .mockImplementationOnce(() => new Promise<void>(resolve => { secondDone = resolve }))
    .mockResolvedValue(undefined)
  render(<App />)
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(1))
  await act(async () => mocks.publish!({ ...snapshot, version: 2, queue: [{ id: 'first', status: 'Pending' }] }))
  await act(async () => mocks.publish!({ ...snapshot, version: 3, queue: [{ id: 'first', status: 'Pending' }, { id: 'second', status: 'Pending' }] }))
  expect(mocks.sync).toHaveBeenCalledTimes(1)
  await act(async () => firstDone())
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(2))
  expect(mocks.sync).toHaveBeenNthCalledWith(2, false)
  await act(async () => mocks.publish!({ ...snapshot, version: 4, queue: [{ id: 'second', status: 'Syncing' }] }))
  await act(async () => mocks.publish!({ ...snapshot, version: 5, queue: [{ id: 'second', status: 'Pending' }] }))
  await screen.findByText('second:Pending')
  await act(async () => secondDone())
  expect(mocks.sync).toHaveBeenCalledTimes(2)
  // Neither the manual flag nor a changed status on a previously seen UUID
  // can turn a transport retry into an immediate repeated attempt.
})

it('holds a newly committed offline identity until reconnect and then drains once', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const snapshot = { version: 1, state: setup(sample(), 'emulator'), queue: [] }
  mocks.initial = snapshot
  mocks.resume.mockResolvedValue({ user: 'training', deviceId: 'emulator', roles: [], expiresAt: Date.now() + 60_000 })
  mocks.sync.mockResolvedValue(undefined)
  render(<App />)
  // The constructor exposes publish before initialize delivers the first snapshot.
  await screen.findByText('Empty queue')
  await act(async () => mocks.publish!({ ...snapshot, version: 2, queue: [{ id: 'offline', status: 'Pending' }] }))
  await screen.findByText('offline:Pending')
  expect(mocks.sync).not.toHaveBeenCalled()
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
  expect(mocks.sync).toHaveBeenCalledWith(false)
  await act(async () => mocks.publish!({ ...snapshot, version: 3, queue: [{ id: 'offline', status: 'Synced', reference: 'PAY-1' }] }))
  expect(mocks.sync).toHaveBeenCalledOnce()
})

it('does not lose the next idle route download while another sync pass is busy', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const snapshot = { version: 1, state: setup(sample(), 'emulator'), queue: [] }
  mocks.initial = snapshot
  mocks.idle = true
  mocks.resume.mockResolvedValue({ user: 'training', deviceId: 'emulator', roles: [], expiresAt: Date.now() + 60_000 })
  mocks.refresh.mockResolvedValue(undefined)
  mocks.claimIdle.mockReturnValue(true)
  let completed!: () => void
  mocks.sync.mockImplementationOnce(() => new Promise<void>(resolve => { completed = resolve }))
    .mockResolvedValue(undefined)
  render(<App />)
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(mocks.claimIdle).not.toHaveBeenCalled()
  expect(mocks.sync).toHaveBeenCalledOnce()
  await act(async () => completed())
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(2))
  expect(mocks.claimIdle).toHaveBeenCalledOnce()
  expect(mocks.sync).toHaveBeenNthCalledWith(2, false)
})
