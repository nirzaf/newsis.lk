import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SupervisorReports, supervisorCsv } from '../apps/management/SupervisorReports'
import { rpc } from '../packages/client'

vi.mock('../packages/client', () => ({ rpc: vi.fn() }))
function show(role = 'Field Sales Manager') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SupervisorReports
        session={{ user: 'test', roles: [role], deviceId: 'office', expiresAt: Date.now() + 60000 }}
      />
    </QueryClientProvider>,
  )
}
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
it('keeps supervisor queries off rep sessions', () => {
  show('Field Salesperson')
  expect(rpc).not.toHaveBeenCalled()
})
it('changes report, combines filters, rejects reversed dates and hides stale rows', async () => {
  vi.mocked(rpc)
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValue({
      rows: [
        { Bank: 'One', Status: 'Received', 'Amount (cents)': 12345 },
        { Bank: 'Two', Status: 'Deposited', 'Amount (cents)': 500 },
      ],
    })
  show()
  await screen.findByText('No matching records.')
  const select = screen.getByLabelText('Supervisor report')
  expect(select.querySelectorAll('option')).toHaveLength(6)
  fireEvent.change(select, { target: { value: 'cheques' } })
  await screen.findByText('123.45')
  expect(rpc).toHaveBeenLastCalledWith(
    'supervisor_reports',
    expect.anything(),
    expect.objectContaining({ report: 'cheques' }),
  )
  fireEvent.change(screen.getByLabelText('Filter Bank'), { target: { value: 'one' } })
  expect(screen.queryByText('Two')).toBeNull()
  fireEvent.change(screen.getByLabelText('Filter Status'), { target: { value: 'deposited' } })
  expect(screen.getByText('No matching records.')).toBeTruthy()
  fireEvent.click(screen.getByText('Clear filters'))
  expect(screen.getByText('Two')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2000-01-01' } })
  expect(screen.queryByText('Two')).toBeNull()
  expect((screen.getByText('Export filtered CSV') as HTMLButtonElement).disabled).toBe(true)
})
it('quotes CSV cells and neutralizes formulas while exporting LKR', () => {
  expect(supervisorCsv(['Reason', 'Amount (cents)'], [{ Reason: ' =x,"a"', 'Amount (cents)': 105 }])).toBe(
    '"Reason","Amount (LKR)"\r\n"\' =x,""a""","1.05"',
  )
})
