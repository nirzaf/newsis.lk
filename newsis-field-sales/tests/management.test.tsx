import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import Dashboard from '../apps/management/Dashboard'
import { rpc } from '../packages/client'
vi.mock('../packages/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../packages/client')>()),
  rpc: vi.fn(),
}))
const data = {
  asOf: new Date().toISOString(),
  routes: [{ user: 'A', route: 'North', warehouse: 'Van', target: 1500 }],
  transactions: [{ user: 'A', type: 'sale', createdAt: new Date().toISOString(), amount: 12300 }],
  sessions: [],
  visits: [],
  devices: [
    { deviceId: 'first', user: 'A', status: 'Pending' },
    { deviceId: 'old', user: 'A', status: 'Revoked' },
  ],
  stock: [{ warehouse: 'Van', sku: 'N001', stock: 5 }],
}
function open(role: string) {
  const session = { roles: [role], user: 'test', expiresAt: Date.now() + 6000, deviceId: 'office' }
  vi.mocked(rpc).mockResolvedValue(data)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Dashboard session={session} logout={vi.fn()} />
    </QueryClientProvider>,
  )
  return session
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})
it('filters the device register and sends only a confirmed approval', async () => {
  const session = open('Field Sales Manager')
  fireEvent.click(await screen.findByText('Devices'))
  expect(screen.getAllByText('Approve')).toHaveLength(1)
  fireEvent.change(screen.getByLabelText('Filter records'), { target: { value: 'first' } })
  expect(screen.queryByText('old')).toBeNull()
  // jsdom lacks native dialog methods. Browser tests exercise the real modal.
  const dialog = screen.getByText('Approve').parentElement?.querySelector('dialog') as HTMLDialogElement
  dialog.showModal = () => { dialog.open = true }
  dialog.close = () => { dialog.open = false }
  fireEvent.click(screen.getByText('Approve'))
  fireEvent.click(screen.getByText('Cancel'))
  expect(rpc).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Approve'))
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Active' })
  fireEvent.click(screen.getByRole('button', { name: 'Approve device' }))
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('device_status', session, { deviceId: 'first', status: 'Active' }),
  )
})
it('restricts stock operator to stock and preserves transfer ID on ambiguous failure', async () => {
  const session = open('Field Warehouse Officer')
  fireEvent.click(await screen.findByText('Review'))
  expect(screen.queryByText('Devices')).toBeNull()
  expect(screen.queryByText('Collections')).toBeNull()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(rpc).mockRejectedValueOnce(new Error('Lost response'))
  fireEvent.change(screen.getByLabelText('Pieces'), { target: { value: '2' } })
  fireEvent.click(screen.getByText('Transfer stock'))
  await screen.findByRole('alert')
  const body = vi.mocked(rpc).mock.calls[1][2]
  expect(body).toMatchObject({
    warehouse: 'Van',
    direction: 'Load',
    quantities: { N001: 2 },
    transferId: expect.any(String),
  })
  fireEvent.click(screen.getByText('Retry same transfer'))
  await waitFor(() => expect(vi.mocked(rpc).mock.calls[2]).toEqual(['transfer', session, body]))
})

it('shows only authorised workspaces and keeps tabs and sidebar in sync', async () => {
  open('Field Accounts Officer')
  const sales = await screen.findByRole('tab', { name: 'Sales activity' })
  expect(sales.getAttribute('aria-selected')).toBe('true')
  for (const name of ['Routes', 'Devices', 'Business settings', 'Van stock', 'Reports & targets']) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Receivables' }))
  const selected = screen.getByRole('tab', { name: 'Receivables', selected: true })
  fireEvent.keyDown(selected, { key: 'End' })
  expect(screen.getByRole('button', { name: 'Settlements' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('tab', { name: 'Settlements', selected: true })).toBe(document.activeElement)
  expect(rpc).toHaveBeenCalledTimes(1)
})
