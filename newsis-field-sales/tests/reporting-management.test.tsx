import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import Dashboard from '../apps/management/Dashboard'
import { ManagementReports } from '../apps/management/ManagementReports'
import { rpc } from '../packages/client'

vi.mock('../packages/client', async (original) => ({
  ...(await original<typeof import('../packages/client')>()),
  rpc: vi.fn(),
}))

function show(role: string, dashboard = false) {
  const session = { roles: [role], user: 'synthetic', deviceId: 'office', expiresAt: Date.now() + 60_000 }
  render(
    <QueryClientProvider client={new QueryClient()}>
      {dashboard ? <Dashboard session={session} logout={vi.fn()} /> : <ManagementReports session={session} />}
    </QueryClientProvider>,
  )
  return session
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('Q109 protects management reports from field users', () => {
  show('Field Salesperson')
  expect(screen.queryByText('Management reports and targets')).toBeNull()
  expect(rpc).not.toHaveBeenCalled()
})

it('Q110–111 only loads reports on demand and prevents export with invalid dates', async () => {
  vi.mocked(rpc)
    .mockResolvedValueOnce({
      asOf: new Date().toISOString(),
      transactions: [],
      sessions: [],
      visits: [],
    })
    .mockResolvedValue({
      sections: {
        KPIs: { columns: ['Representative', 'Coverage %'], rows: [['Synthetic rep', 42.5]] },
        'Stock now': { columns: ['Warehouse', 'SKU', 'Actual units'], rows: [['Van', 'Product', -5]] },
        Visits: { columns: ['Route'], rows: [] },
      },
    })
  const session = show('Field Sales Manager', true)
  const reports = await screen.findByRole('button', { name: 'Reports & targets' })
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('dashboard', session)
  fireEvent.click(reports)
  expect(await screen.findByText('Management reports and targets')).toBeTruthy()
  expect(await screen.findByText('42.50%')).toBeTruthy()
  expect(rpc).toHaveBeenCalledWith(
    'management_reports',
    session,
    expect.objectContaining({ start: expect.any(String), end: expect.any(String) }),
  )
  const switchView = (value: string) =>
    fireEvent.change(screen.getByLabelText('Management report'), { target: { value } })
  switchView('Stock now')
  expect(screen.getByText('-5')).toBeTruthy()
  switchView('Visits')
  expect(screen.getByText('No matching records.')).toBeTruthy()
  expect(screen.getByText('All reports · Excel')).toBeTruthy()
  vi.mocked(rpc).mockRejectedValueOnce(new Error('Access denied'))
  fireEvent.click(screen.getByText('All reports · PDF'))
  expect(await screen.findByText('Access denied')).toBeTruthy()
  expect(rpc).toHaveBeenCalledWith('export_reports', session, expect.objectContaining({ format: 'pdf' }))
  fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2000-01-01' } })
  expect(screen.getByRole('alert').textContent).toContain('62 days')
  expect(screen.queryByText('All reports · Excel')).toBeNull()
})
