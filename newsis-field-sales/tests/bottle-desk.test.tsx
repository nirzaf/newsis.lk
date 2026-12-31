import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { BottleDesk } from '../apps/management/BottleDesk'
import { navigation } from '../apps/management/Workspace'
import { rpc } from '../packages/client'

vi.mock('../packages/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../packages/client')>()),
  rpc: vi.fn(),
}))

const desk = {
  enabled: true,
  user: 'store@example.com',
  canEditValues: false,
  types: [{ sku: 'PKG-BTL-100', name: 'Empty Bottle 100 ml', sizeMl: 100, baseValue: 1200 }],
  pendingTransfers: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      user: 'route1@example.com',
      vehicle: 'LORRY 1 DAG - NCH',
      source: 'LORRY 1 DAG EMPTIES - NCH',
      destination: 'BOTTLE STORE AWAITING INSPECTION - NCH',
      sentAt: '2026-12-31T05:00:00Z',
      status: 'Pending Acceptance',
      remark: '',
      lines: [{ sku: 'PKG-BTL-100', sent: 10, received: 0, accepted: 0, shortage: 0, excess: 0 }],
    },
  ],
  awaitingInspection: [{ sku: 'PKG-BTL-100', qty: 5 }],
  recentReturns: [],
}
const session = { roles: ['Field Warehouse Officer'], user: 'store', expiresAt: Date.now() + 60000, deviceId: 'office' }

function open() {
  vi.mocked(rpc).mockResolvedValue(desk)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BottleDesk session={session} manager={false} warehouse locked={false} />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('shows the bottle page to store, accounts and management roles only', () => {
  const pages = (m: boolean, a: boolean, w: boolean) => navigation(m, a, w).flatMap((g) => g.items)
  expect(pages(false, false, true)).toContain('bottles')
  expect(pages(false, true, false)).toContain('bottles')
  expect(pages(true, false, false)).toContain('bottles')
  expect(pages(false, false, false)).not.toContain('bottles')
})

it('records the counted quantity so a shortage is kept (acceptance 6)', async () => {
  open()
  vi.stubGlobal('confirm', () => true)
  fireEvent.change(await screen.findByLabelText('Counted Empty Bottle 100 ml'), { target: { value: '8' } })
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'Accepted' })
  fireEvent.click(screen.getByRole('button', { name: 'Accept counted bottles' }))
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('bottle_accept', session, {
      transferId: desk.pendingTransfers[0].id,
      received: { 'PKG-BTL-100': 8 },
      remark: '',
    }),
  )
})

it('approves only bottles awaiting inspection and reuses one inspection ID on retry (acceptance 7)', async () => {
  open()
  const approved = await screen.findByLabelText('Approved for reuse')
  fireEvent.change(approved, { target: { value: '6' } })
  expect(screen.getByRole('button', { name: 'Record inspection' })).toHaveProperty('disabled', true)
  fireEvent.change(approved, { target: { value: '4' } })
  fireEvent.change(screen.getByLabelText('Rejected'), { target: { value: '1' } })
  vi.mocked(rpc).mockRejectedValueOnce(new Error('Service unavailable'))
  fireEvent.click(screen.getByRole('button', { name: 'Record inspection' }))
  await screen.findByText('Service unavailable')
  vi.mocked(rpc).mockResolvedValueOnce({ id: 'x', lines: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Record inspection' }))
  await waitFor(() => expect(vi.mocked(rpc).mock.calls.filter(([name]) => name === 'bottle_inspect')).toHaveLength(2))
  const [first, second] = vi.mocked(rpc).mock.calls.filter(([name]) => name === 'bottle_inspect')
  expect(first[2]).toEqual(second[2])
  expect(first[2]).toMatchObject({ decisions: { 'PKG-BTL-100': { approved: 4, rejected: 1 } } })
})
