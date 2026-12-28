import { expect, type Page } from '@playwright/test'

// Intercept only the hardware boundary. Capture the actual ESC/POS stream from the application.
export async function pairPrinter(page: Page) {
  await page.evaluate(() => {
    const jobs: number[][] = []
    Object.assign(window, { thermalJobs: jobs })
    const id = '00001101-0000-1000-8000-00805f9b34fb'
    Object.defineProperty(navigator, 'serial', { configurable: true, value: {
      requestPort: async (options: { filters: { bluetoothServiceClassId: string }[] }) => {
        if (options.filters[0].bluetoothServiceClassId !== id) throw Error('Incorrect service')
        return {
          getInfo: () => ({ bluetoothServiceClassId: id }),
          open: async () => { jobs.push([]) },
          get writable() {
            return new WritableStream<Uint8Array>({ write(chunk) { jobs[jobs.length - 1].push(...chunk) } })
          },
          close: async () => {},
        }
      },
    } })
  })
}
export async function checkReceipt(page: Page, job: number, width: 58 | 80) {
  await expect.poll(() => page.evaluate(({ index, width }) => {
    const bytes = (window as unknown as { thermalJobs: number[][] }).thermalJobs[index]
    if (!bytes || bytes.slice(-7).join() !== '27,97,0,10,10,10,10') return null
    const end = bytes.length - 7
    const qr = end - (128 * 16 + 8)
    const prefix = bytes.slice(qr - 3, qr + 8)
    const body = bytes.slice(2, qr - 3)
    let text = ''
    for (let i = 0; i < body.length;) {
      if (body[i] === 29) {
        if (body.slice(i, i + 6).join() !== '29,118,48,0,' + (width === 80 ? 72 : 48) + ',0') return null
        i += 8 + body[i + 4] * body[i + 6]
        if (i > body.length) return null
      } else text += String.fromCharCode(body[i++])
    }
    if (!text.includes('Newsis Ceylon Herbal') || !text.includes('-'.repeat(width === 80 ? 42 : 30))) return null
    if (text.split('\n').some(row => row.length > (width === 80 ? 42 : 30))) return null
    if (bytes.slice(qr + 8, end).filter(x => x).length < 300) return null
    return [...bytes.slice(0, 2), ...prefix]
  }, { index: job, width })).toEqual([27, 64, 27, 97, 1, 29, 118, 48, 0, 16, 0, 128, 0])
}
