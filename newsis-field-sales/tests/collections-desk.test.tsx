import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CollectionsDesk } from '../apps/management/CollectionsDesk'
import * as api from '../packages/client'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const row = { id: 'advance', customer: 'Sample store', amount: 12000, status: 'Cleared', method: 'Cash' }
const session = { user: 'accounts' } as api.Session
const holdsQuery = 'collection_desk?holds=1&start=0'

function renderDesk(locked = false, holdsOnly = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CollectionsDesk session={session} locked={locked} holdsOnly={holdsOnly} />
    </QueryClientProvider>,
  )
}

async function desk(locked = false, canReview = true) {
  let credit = 12000
  const calls = vi.spyOn(api, 'rpc').mockImplementation(async (method, _session, body) => {
    if (method === holdsQuery) return { holds: [], more: false }
    if (method === 'allocate_advance') {
      credit -= (body as { amount: number }).amount
      return { balance: credit }
    }
    if (method === 'collection_desk?id=advance')
      return {
        ...row,
        credit,
        canReview,
        allocations: {},
        history: [],
        invoices: [{ invoice: 'INV', due: 8000, date: '2026-01-01' }],
      }
    if (method === 'collection_desk?start=0')
      return { rows: [row], advances: [{ ...row, balance: credit }], reminders: [], more: false }
    throw Error('Unexpected method')
  })
  renderDesk(locked)
  fireEvent.click(await screen.findByRole('button', { name: /Sample store/ }))
  fireEvent.change(await screen.findByLabelText(/^Invoice/), { target: { value: 'INV' } })
  return calls
}
it('keeps accounts allocation locked during browse-only mode and prohibits self-review', async () => {
  for (const [locked, canReview] of [
    [true, true],
    [false, false],
  ]) {
    const calls = await desk(locked, canReview)
    const apply = screen.getByRole('button', { name: 'Apply advance' }) as HTMLButtonElement
    expect(apply.disabled).toBe(true)
    fireEvent.click(apply)
    expect(calls.mock.calls.some(([method]) => method === 'allocate_advance')).toBe(false)
    cleanup()
    vi.restoreAllMocks()
  }
})
it('submits a bounded allocation with a unique reference and refreshes the remaining balance', async () => {
  const calls = await desk()
  const input = screen.getByLabelText('Apply (LKR)') as HTMLInputElement
  const apply = screen.getByRole('button', { name: 'Apply advance' }) as HTMLButtonElement
  expect(input.value).toBe('80.00')
  fireEvent.change(input, { target: { value: '81' } })
  expect(apply.disabled).toBe(true)
  expect(screen.getByRole('alert').textContent).toContain('80.00')
  fireEvent.change(input, { target: { value: '80' } })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.click(apply)
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('updated'))
  expect(calls).toHaveBeenCalledWith('allocate_advance', session, {
    id: 'advance',
    invoice: 'INV',
    amount: 8000,
    expected: 12000,
    requestId: expect.stringMatching(/^[a-f0-9-]{36}$/),
  })
  expect(screen.getByText(/Available advance/).textContent).toContain('40.00')
})

it('requires a bank statement reference for a legacy receipt and refreshes after clearance', async () => {
  const transfer = { ...row, id: 'legacy', method: 'Bank', status: 'Received', reference: '' }
  const calls = vi.spyOn(api, 'rpc').mockImplementation(async (method, _session, body) => {
    if (method === holdsQuery) return { holds: [], more: false }
    if (method === 'collection_desk?start=0')
      return { rows: [{ ...transfer }], advances: [], reminders: [], more: false }
    if (method === 'collection_desk?id=legacy')
      return { ...transfer, canReview: true, invoices: [], allocations: {}, history: [], credit: 0 }
    if (method === 'verify_collection') {
      if ((body as { reference: string }).reference === 'DUPLICATE') throw Error('Duplicate transfer')
      transfer.status = 'Cleared'
      transfer.reference = 'TX-99'
      return { status: 'Cleared' }
    }
    throw Error('Unexpected method')
  })
  renderDesk()
  fireEvent.change(await screen.findByLabelText(/^Review a receipt/), { target: { value: 'legacy' } })
  const input = await screen.findByLabelText('Bank transfer reference')
  const clear = screen.getByRole('button', { name: 'Verify and clear transfer' }) as HTMLButtonElement
  expect(clear.disabled).toBe(true)
  fireEvent.change(input, { target: { value: '  ' } })
  expect(clear.disabled).toBe(true)
  fireEvent.change(input, { target: { value: 'DUPLICATE' } })
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
  fireEvent.click(clear)
  expect(calls.mock.calls.some(([method]) => method === 'verify_collection')).toBe(false)
  fireEvent.click(clear)
  expect((await screen.findByRole('alert')).textContent).toContain('already used')
  expect(screen.queryByText('Register updated.')).toBeNull()
  fireEvent.change(input, { target: { value: ' TX-99 ' } })
  fireEvent.click(clear)
  await screen.findByText(/Bank · TX-99/)
  expect(screen.queryByLabelText('Bank transfer reference')).toBeNull()
  expect(calls.mock.calls.filter(([method]) => method === 'verify_collection')).toEqual([
    ['verify_collection', session, { id: 'legacy', status: 'Cleared', reference: 'DUPLICATE' }],
    ['verify_collection', session, { id: 'legacy', status: 'Cleared', reference: 'TX-99' }],
  ])
})

it('lets a supervisor resubmit a rejected hold without querying the finance register', async () => {
  const hold = {
    id: 'cheque',
    customer: 'Outlet',
    amount: 8000,
    prior: 'ref1',
    status: 'Rejected',
    reason: 'Missing proof',
  }
  const calls = vi.spyOn(api, 'rpc').mockImplementation(async (method) => {
    if (method === holdsQuery) return { holds: [{ ...hold }], more: false }
    if (method === 'verify_collection') {
      hold.status = 'Pending'
      hold.prior = 'ref2'
      return { reference: hold.prior }
    }
    throw Error('Unexpected method')
  })
  renderDesk(false, true)
  await screen.findByText(/Finance declined · Missing proof/)
  expect(screen.queryByLabelText(/^Review a receipt/)).toBeNull()
  const input = screen.getByLabelText('Reason for release')
  const submit = screen.getByRole('button', { name: 'Resubmit to finance' }) as HTMLButtonElement
  expect(submit.disabled).toBe(true)
  fireEvent.change(input, { target: { value: '  ' } })
  expect(submit.disabled).toBe(true)
  fireEvent.change(input, { target: { value: ' Proof supplied ' } })
  fireEvent.click(submit)
  await screen.findByText(/Awaiting finance review. Credit remains blocked/)
  expect(screen.queryByLabelText('Reason for release')).toBeNull()
  expect(calls.mock.calls.filter(([method]) => method !== holdsQuery)).toEqual([
    [
      'verify_collection',
      session,
      { id: 'cheque', status: 'Request review', prior: 'ref1', reason: 'Proof supplied' },
    ],
  ])
})
