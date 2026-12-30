import { expect, it } from 'vitest'
import { displayError, rowError, syncStatus } from '../packages/sync-status'

it('counts only receipts confirmed by ERP and shows the later global retry deadline', () => {
  expect(syncStatus([
    { id: 'a', status: 'Synced', reference: 'ACC-INV' },
    { id: 'b', status: 'Failed' }, { id: 'c', status: 'Conflict' },
    { id: 'd', status: 'Conflict', issue: 'rejected' },
    { id: 'e', status: 'Synced', reference: ' null ' },
    { id: 'f', status: 'Pending', retryAt: 50, lastAttempt: 23 },
  ], { lastAttempt: 22, attempts: 2, retryAt: 55, serverLimit: true }, 30))
    .toEqual({ synced: 1, attention: 3, approval: 1, pending: 5, last: 23, next: 55 })
})

it('hides old technical messages, malformed payloads, storage and runtime exceptions', () => {
  for (const error of ['Traceback SQL', 'SQLITE_BUSY', '<html>Bad Gateway</html>', '{"message":"private"}',
    'SELECT customer FROM table', 'java.lang.IllegalStateException', 'at Object.async (test.js:23)']) {
    expect(rowError({ id: 'a', status: 'Failed', error })).toMatch(/original record/)
  }
  expect(displayError(new DOMException('private', 'QuotaExceededError'))).toMatch(/Storage full/)
  expect(displayError(new SyntaxError('internal'))).not.toContain('internal')
})
