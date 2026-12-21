import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { Native } from '../plugins/native'
import { sample } from '../packages/client'
import { setup, newEvent, apply } from '../packages/engine'
vi.mock('../plugins/native', () => ({
  isAndroid: true,
  Native: { resume: vi.fn(), load: vi.fn(), sync: vi.fn(), logout: vi.fn() },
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
  online.mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await screen.findByText('Welcome back')
  expect(screen.queryByText('Kandy North')).toBeNull()
  expect(Native.logout).toHaveBeenCalledOnce()
})
