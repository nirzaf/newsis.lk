import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const bridge = vi.hoisted(() => ({
  expenseLoad: vi.fn(), expenseSave: vi.fn(), expenseSync: vi.fn(), expenseRpc: vi.fn(),
}))
vi.mock('../plugins/native', () => ({ isAndroid: true, Native: bridge }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove: async () => undefined }) } }))
import { useExpenses, type ExpenseJournal, type ExpenseInput } from '../packages/expenses'

const input: ExpenseInput = { id: '2a2d21b6-87c1-40de-a21b-89f351dd749f',
  mutationId: 'f275599c-be24-4bde-bef7-82d9ab731af8', revision: 0, category: 'Fuel', date: '2026-12-31', amount: 15000, description:'Synthetic' }
const owner = JSON.stringify(['rep', 'device'])
const session = { user:'rep', deviceId:'device', expiresAt: Date.now() + 600_000, roles:['Field Salesperson'] }
const initial = (): ExpenseJournal => ({
  snapshot: { enabled:true, newEntriesAllowed:true, categories:[], expenses:[] }, queue:[],
  serverPauseUntil: 0, nextSnapshotAt: 0,
})
let saved: ExpenseJournal
let version: number
beforeEach(() => {
  vi.resetAllMocks()
  Object.defineProperty(navigator, 'onLine', { configurable:true, value:true })
  saved = initial(); version = 1
  bridge.expenseLoad.mockImplementation(async () => ({ version, body: JSON.stringify(saved) }))
  bridge.expenseSave.mockImplementation(async ({ body, version: expected }) => {
    expect(expected).toBe(version); saved = JSON.parse(body); version++
    return { version }
  })
  bridge.expenseSync.mockResolvedValue({ error: '' })
})

test('Android sync uses one native drain and only the shared journal', async () => {
  const { result, unmount } = renderHook(() => useExpenses(session))
  await waitFor(() => expect(result.current.available).toBe(true))
  await waitFor(() => expect(result.current.syncing).toBe(false))
  await act(async () => result.current.save(input))
  await waitFor(() => expect(result.current.journal.queue).toHaveLength(1))
  expect(bridge.expenseSave).toHaveBeenCalledWith(expect.objectContaining({ owner }))
  expect(saved.queue[0].entry).toEqual(input)
  expect(bridge.expenseSync).toHaveBeenCalledWith({ owner, manual:false })
  expect(bridge.expenseRpc).not.toHaveBeenCalled()
  unmount()
})

test('an explicit worker CAS collision rebases the exact new mutation', async () => {
  const { result, unmount } = renderHook(() => useExpenses(session))
  await waitFor(() => expect(result.current.available).toBe(true))
  await waitFor(() => expect(result.current.syncing).toBe(false))
  bridge.expenseSave.mockImplementationOnce(async () => {
    const confirmed = { ...input, id:'30aa6736-fc99-4768-a072-41898ffd9348', agent:'rep', salesperson:'Rep',
      categoryLabel:'Fuel', status:'Approved' as const, revision:1, hasReceipt:false, reason:'Approved' }
    saved.snapshot!.expenses.push(confirmed); version++
    throw { code:'EXPENSE_CAS' }
  })
  await act(async () => result.current.save(input))
  expect(saved.queue[0].entry).toEqual(input)
  expect(saved.snapshot?.expenses[0].id).toBe('30aa6736-fc99-4768-a072-41898ffd9348')
  expect(bridge.expenseSave).toHaveBeenCalledTimes(2)
  unmount()
})

test('resume reads confirmed worker updates and manual refresh delegates', async () => {
  const { result, unmount } = renderHook(() => useExpenses(session))
  await waitFor(() => expect(result.current.available).toBe(true))
  await waitFor(() => expect(result.current.syncing).toBe(false))
  saved.snapshot!.expenses.push({ ...input, agent:'rep', salesperson:'Rep', categoryLabel:'Fuel',
    status:'Pending', revision:1, hasReceipt:false, reason:'Review' }); version++
  await act(async () => result.current.retry())
  await waitFor(() => expect(result.current.journal.snapshot?.expenses).toHaveLength(1))
  expect(bridge.expenseSync).toHaveBeenCalledWith({ owner, manual:true })
  expect(bridge.expenseRpc).not.toHaveBeenCalled()
  unmount()
})
