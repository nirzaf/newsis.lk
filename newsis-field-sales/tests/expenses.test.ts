import { expect, test } from 'vitest'
import { ApiError } from '../packages/client'
import { checkAcknowledgement, checkSnapshot, expenseCents, expenseEditable, expenseMoney, retryExpense, type Expense, type ExpenseInput } from '../packages/expenses'

const id = '2a2d21b6-87c1-40de-a21b-89f351dd749f'
const mutationId = 'f275599c-be24-4bde-bef7-82d9ab731af8'
const input: ExpenseInput = { id, mutationId, revision: 0, category: 'Fuel', date:'2026-12-30', amount:12345, description:'Synthetic' }
const row: Expense = { id, agent: 'test-rep', salesperson:'Synthetic', category:'Fuel', categoryLabel:'Fuel',
  date:'2026-12-30', amount:12345, description:'Synthetic', status:'Pending', revision:1, hasReceipt:false, reason:'Approval required' }
test('exact cents, technical range only and precise report totals', () => {
  expect(expenseCents('99.99')).toBe(9999)
  expect(expenseCents('9999999999999.99')).toBe(999999999999999)
  expect(expenseMoney('999999999999999999')).toBe('LKR 9,999,999,999,999,999.99')
  for (const value of ['1.001','1e2','0','-1','1,000','99999999999999']) expect(() => expenseCents(value)).toThrow()
})
test('reject cross-owner and duplicate snapshot entries', () => {
  expect(checkSnapshot({ enabled:true, newEntriesAllowed:true, categories:[], expenses:[row] }, 'test-rep').expenses).toEqual([row])
  expect(checkSnapshot({ enabled:true, newEntriesAllowed:false, categories:[], expenses:[row] }, 'test-rep').newEntriesAllowed).toBe(false)
  expect(checkSnapshot({ enabled:true, categories:[], expenses:[row] }, 'test-rep').newEntriesAllowed).toBe(false) // old durable snapshot fails closed
  expect(() => checkSnapshot({ enabled:true, categories:[], expenses:[row,row] }, 'test-rep')).toThrow()
  expect(() => checkSnapshot({ enabled:true, categories:[], expenses:[row] }, 'other')).toThrow()
})
test('ambiguous acknowledgement does not clear the original upload', () => {
  expect(checkAcknowledgement({mutationId, expense:row},input,'test-rep')).toEqual(row)
  expect(() => checkAcknowledgement({mutationId:id,expense:row},input,'test-rep')).toThrow()
  expect(() => checkAcknowledgement({mutationId,expense:{...row,revision:0}},input,'test-rep')).toThrow()
})
test('transient failures retain original ID, back off, and observe Retry-After', () => {
  expect(retryExpense(new ApiError(503,'temporary'),0,1000)).toEqual({review:false,attempts:1,retryAt:16000})
  expect(retryExpense(new ApiError(429,'rate limited',200000),0,1000).retryAt).toBe(200000)
  expect(retryExpense(new ApiError(417,'receipt required'),0,1000).review).toBe(true)
  expect(retryExpense(new ApiError(403,'access revoked'),0,1000).review).toBe(false)
  expect(retryExpense(Error('lost ACK'),25,1000).retryAt).toBe(901000)
})
test('approved expenses are not editable even with permissive category', () => {
  const category = {id:'Fuel',label:'Fuel',enabled:true,limit:null,approvalRequired:true,autoApprove:null,receiptRequired:false,editPending:true,resubmitRejected:true}
  expect(expenseEditable(row,category)).toBe(true)
  expect(expenseEditable({...row,status:'Approved'},category)).toBe(false)
})
