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
function open(role: string, response: object = data) {
  const session = { roles: [role], user: 'test', expiresAt: Date.now() + 6000, deviceId: 'office' }
  vi.mocked(rpc).mockResolvedValue(response)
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
  vi.unstubAllGlobals()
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

it('reviews and publishes only changed transaction settings from a legacy revision', async () => {
  const session = open('Field Sales Manager')
  const settings = {
    version: 4,
    values: { orders: true, submitOrders: false, specialOrders: true, approvalRoles: {} },
    roles: { special_order: ['Manager'], cancel_order: ['Manager'] },
    history: [{ version: 4, by: 'Manager', at: 'Yesterday', reason: 'Old rule', changes: { specialOrders: [false, true] } }],
  }
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.mocked(rpc).mockResolvedValueOnce(settings)
  fireEvent.click(await screen.findByRole('button', { name: 'Business settings' }))
  const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
  await screen.findByRole('tab', { name: 'Orders & credit' })
  tab('Approval authorities')
  expect(screen.getByText('Cancel order')).toBeTruthy()
  expect(screen.queryByText(/special/i)).toBeNull()
  tab('Orders & credit')
  const check = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })
  const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Default transaction type' })
  expect(select.value).toBe('invoice')
  expect(Array.from(select.options, (o) => o.text)).toEqual(['Pre Order', 'Sales Invoice'])
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  expect(check('Automatically submit Pre Orders to ERPNext').checked).toBe(false)
  fireEvent.change(select, { target: { value: 'order' } })
  fireEvent.click(check('Enable Pre Orders'))
  expect(screen.getByRole('alert').textContent).toMatch(/choose Sales Invoice/)
  fireEvent.click(check('Enable Pre Orders'))
  tab('Payments & cheques')
  expect(check('Allow Credit Sales').checked).toBe(true)
  fireEvent.click(check('Allow Credit Sales'))
  const reason = 'Require full payment on invoices'
  fireEvent.change(screen.getByLabelText('Reason for changing policy'), { target: { value: reason } })
  const dialog = screen.getByText('Review changes').closest('dialog') as HTMLDialogElement
  dialog.showModal = () => { dialog.open = true }
  dialog.close = () => { dialog.open = false }
  fireEvent.click(screen.getByRole('button', { name: 'Review 2 changes' }))
  expect(dialog.open).toBe(true)
  expect(dialog.textContent).toContain('Sales Invoice')
  expect(dialog.textContent).toContain('Pre Order')
  const changes = { defaultTransaction: 'order', creditSales: false }
  vi.mocked(rpc).mockResolvedValueOnce({ version: 5 }).mockResolvedValueOnce({
    ...settings, version: 5, values: { ...settings.values, ...changes },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Publish 2 changes' }))
  await screen.findByText('Published version 5.')
  expect(rpc).toHaveBeenCalledWith('save_business_settings', session, { version: 4, changes, reason })
  expect(check('Allow Credit Sales').checked).toBe(false)
  tab('Revision history')
  expect(screen.getByText('Special Orders (legacy)')).toBeTruthy()
})

it('keeps legacy requests rejectable with notes and preserves other approvals', async () => {
  const session = open('Field Sales Manager')
  const row = { state: 'Pending', roles: ['Manager'], history: [], canDecide: true }
  vi.mocked(rpc).mockResolvedValueOnce({ rows: [
    { ...row, kind: 'special_order', id: 'legacy', subject: 'Old draft' },
    { ...row, kind: 'cancel_order', id: 'cancel', subject: 'Current order' },
  ] })
  fireEvent.click(await screen.findByRole('button', { name: 'Approval centre' }))
  await screen.findByText(/Legacy Special Order/)
  expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1)
  const reject = screen.getAllByRole<HTMLButtonElement>('button', { name: 'Reject' })[0]
  expect(reject.disabled).toBe(true)
  const reason = 'Retired process'
  fireEvent.change(screen.getAllByLabelText('Decision notes')[0], { target: { value: reason } })
  vi.mocked(rpc).mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [] })
  fireEvent.click(reject)
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('decide_request', session, {
    id: 'legacy', decision: 'Rejected', reason,
  }))
})

it('keeps orders out of invoiced sales and avoids recategorising unmarked historical rows', async () => {
  const order = { ...data.transactions[0], type: 'order', amount: 50000 }
  open('Field Accounts Officer', {
    ...data,
    transactions: [...data.transactions, order, { ...order, special: false }, { ...order, special: true }],
  })
  await screen.findByRole('cell', { name: 'Pre Order' })
  for (const name of ['Sales Invoice', 'Legacy Special Order', 'Order'])
    expect(screen.getByRole('cell', { name })).toBeTruthy()
  const stats = screen.getByRole('region', { name: 'Field performance' })
  expect(stats.textContent).toContain('SalesLKR 123.00')
  expect(stats.textContent).toContain('Invoices1')
  fireEvent.change(screen.getByLabelText('Filter records'), { target: { value: 'Pre Order' } })
  expect(screen.getByRole('cell', { name: 'Pre Order' })).toBeTruthy()
  expect(screen.queryByRole('cell', { name: 'Sales Invoice' })).toBeNull()
})
