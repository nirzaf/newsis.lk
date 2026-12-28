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
  await expect.poll(() => page.evaluate(index => {
    const bytes = (window as unknown as { thermalJobs: number[][] }).thermalJobs[index]
    if (!bytes || bytes.length < 10000) return null
    if (bytes.slice(-4).join() !== '10,10,10,10') return null
    let pos = 2
    while (bytes[pos] === 29) {
      if (bytes[pos + 1] !== 118 || bytes[pos + 2] !== 48) return null
      pos += 8 + bytes[pos + 4] * bytes[pos + 6]
    }
    if (pos !== bytes.length - 4 || bytes.filter(x => x).length < 1000) return null
    return bytes.slice(0, 7)
  }, job)).toEqual([27, 64, 29, 118, 48, 0, width === 80 ? 72 : 48])
}
