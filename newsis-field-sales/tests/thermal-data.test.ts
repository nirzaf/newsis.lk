import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library'
import { expect, it } from 'vitest'
import { thermalData } from '../packages/cx80b'
import { samplePage } from '../packages/print-sample'

for (const roll of [58, 80] as const) {
  for (const kind of ['sale', 'collection'] as const) {
    it('keeps ' + roll + ' mm ' + kind + ' compact, readable and scannable', () => {
      const { text, qr } = samplePage(kind, roll)
      const parts = [...thermalData(text, qr, roll)]
      expect(parts.reduce((n, p) => n + p.length, 0)).toBeLessThan(4096)
      const body = new TextDecoder().decode(parts[1])
      expect(body).toContain('SAMPLE - NO COMMERCIAL VALUE')
      expect(body).toContain(kind === 'sale' ? '2,403.00' : '500.00')
      expect(body).toContain(kind === 'sale' ? '1,403.00' : '903.00')
      expect(body.split('\n').every(row => row.length <= (roll === 58 ? 30 : 42))).toBe(true)
      const code = parts[3]
      expect([...code.slice(0,8)]).toEqual([29,118,48,0,16,0,128,0])
      const pixels = new Uint8ClampedArray(128 * 128)
      for (let i = 0; i < pixels.length; i++)
        pixels[i] = code[8 + (i >> 3)] & (128 >> (i % 8)) ? 0 : 255
      const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,128,128)))
      expect(new QRCodeReader().decode(bitmap).getText()).toBe(qr)
    })
  }
}
