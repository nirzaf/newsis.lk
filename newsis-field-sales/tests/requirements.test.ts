import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (name: string) => readFileSync('docs/requirements/' + name + '.md', 'utf8')
const table = (name: string) =>
  read(name)
    .split('\n')
    .filter((line) => /^\|Q\d+\|/.test(line))
    .map((row) => row.split('|').slice(1, -1))
const ids = Array.from({ length: 130 }, (_, i) => 'Q' + String(i + 1).padStart(2, '0'))
const results = [
  'Verified',
  'Implemented — awaiting external verification',
  'Partially implemented',
  'Blocked',
  'Not applicable by client decision',
]
const native = 'apps/mobile/android/app/src/androidTest/java/lk/newsis/sales/'

it('links every answered decision to its own scenario, test files and explicit status', () => {
  const decisions = table('CLIENT_DECISIONS')
  const matrix = table('IMPLEMENTATION_MATRIX')
  const scenarios = read('ACCEPTANCE_TESTS').replaceAll('\r\n', '\n')
  expect(decisions.map((row) => row[0])).toEqual(ids)
  expect(matrix.map((row) => row[0])).toEqual(ids)
  expect([...scenarios.matchAll(/^## (Q\d+)\n\n\S.+/gm)].map((match) => match[1])).toEqual(ids)
  for (const [i, id] of ids.entries()) {
    const row = matrix[i]
    const decision = decisions[i]
    expect(decision, id).toHaveLength(5)
    expect(decision[3].trim(), id).not.toBe('')
    expect(row, id).toHaveLength(9)
    expect(
      row.every((cell) => cell.trim() && cell !== '—'),
      id,
    ).toBeTruthy()
    expect(row[1], id).toBe([decision[3], decision[4]].filter(Boolean).join(' · '))
    expect(row[6], id).toBe('[' + id + '](ACCEPTANCE_TESTS.md#' + id.toLowerCase() + ')')
    expect(results, id).toContain(row[8])
    expect(row[8] === results[4], id).toBe(decision[3] === 'Not applicable')
    for (const test of row[7].split(' · ')) {
      const dir = test.endsWith('.py')
        ? 'newsis_field_sales/newsis_field_sales/tests/'
        : test.endsWith('.kt')
          ? native
          : 'tests/'
      expect(existsSync(dir + test), id + ' points to missing ' + test).toBe(true)
    }
  }
  expect(read('BUSINESS_RULES')).toContain('Q130')
})
