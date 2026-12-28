import { expect, it } from 'vitest'
import { thermalData } from '../packages/cx80b'
import { samplePage } from '../packages/print-sample'

for (const roll of [58, 80] as const) {
  for (const kind of ['sale', 'collection'] as const) {
    it('keeps ' + roll + ' mm ' + kind + ' centered without a thermal QR', () => {
      const { text } = samplePage(kind, roll)
      const parts = [...thermalData(text, roll)]
      expect(parts.reduce((n, p) => n + p.length, 0)).toBeLessThan(4096)
      const body = new TextDecoder().decode(parts[1])
      expect(body).toContain('SAMPLE - NO COMMERCIAL VALUE')
      expect(body).toContain(kind === 'sale' ? '2,403.00' : '500.00')
      expect(body).toContain(kind === 'sale' ? '1,403.00' : '903.00')
      const margin = roll === 58 ? 1 : 3
      const columns = roll === 58 ? 32 : 48
      const rows = body.split('\n').filter(Boolean)
      expect(rows.every(row => row.startsWith(' '.repeat(margin)) && row.length <= columns - margin)).toBe(true)
      expect(rows).toContain(' '.repeat(margin) + '-'.repeat(columns - 2 * margin))
      expect(rows.join(' ').replace(/ +/g, ' ')).toContain('crossed "Account Payee".')
      expect(parts).toHaveLength(3)
      expect([...parts[0]]).toEqual([27, 64])
      expect([...parts[2]]).toEqual([10,10,10,10])
      expect(body).not.toContain('\x1d')
    })
  }
}
