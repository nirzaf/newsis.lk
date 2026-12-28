import { chooseBle, ThermalError, writeBle } from './ble-printer'
export { ThermalError }
import { BarcodeFormat, QRCodeWriter } from '@zxing/library'

// The CX80B exposes the standard Bluetooth Classic Serial Port Profile.
const spp = '00001101-0000-1000-8000-00805f9b34fb'
interface Port {
  open(options: { baudRate: number }): Promise<void>
  writable: WritableStream<Uint8Array> | null
  close(): Promise<void>
  getInfo(): { bluetoothServiceClassId?: string | number }
}
interface Serial {
  requestPort(options: { filters: { bluetoothServiceClassId: string }[] }): Promise<Port>
}

let chosen: Port | undefined
let busy = false
let ble: Awaited<ReturnType<typeof chooseBle>> | undefined
let selecting = false
export function printerLabel() {
  return ble ? 'BLE · ' + ble.name : chosen ? 'Bluetooth Classic' : ''
}

export async function choosePrinter(lowEnergy: boolean) {
  if (busy || selecting) throw new ThermalError('Wait for the current printer operation to finish.')
  selecting = true
  ble?.server.disconnect()
  ble = undefined
  chosen = undefined
  try {
    if (lowEnergy) ble = await chooseBle()
    else await selectPrinter()
  } finally {
    selecting = false
  }
}

function browserSerial() {
  return (navigator as Navigator & { serial?: Serial }).serial
}

async function selectPrinter() {
  const serial = browserSerial()
  if (!serial?.requestPort)
    throw new ThermalError('Bluetooth serial printing is unavailable here. Open sales.newsis.lk in current Chrome on Android or desktop.')
  try {
    const port = await serial.requestPort({ filters: [{ bluetoothServiceClassId: spp }] })
    const id = port.getInfo().bluetoothServiceClassId
    if (id !== 0x1101 && id !== spp) throw new ThermalError('Choose the paired printer’s Bluetooth serial port.')
    chosen = port
    return port
  } catch (error) {
    if (error instanceof ThermalError) throw error
    throw new ThermalError('No printer selected. Pair your printer in Android or use Find BLE printer under More → Printer.')
  }
}

// Render text as pixels so customer text cannot be interpreted as printer commands.
// Small bands avoid clipping long bills and limit peak memory on inexpensive phones.
export function* raster(text: string, qr: string, roll: 58 | 80) {
  const width = roll === 58 ? 384 : 576
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = 128
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new ThermalError('Cannot render this receipt on this device.')
  const font = roll === 58 ? 19 : 21
  ctx.font = font + 'px monospace'
  ctx.textBaseline = 'top'
  const lines: string[] = []
  for (const line of text.split('\n')) {
    let row = ''
    for (const char of line) {
      if (row && ctx.measureText(row + char).width > width - 16) {
        lines.push(row)
        row = ''
      }
      row += char
    }
    lines.push(row)
  }
  const lineHeight = font + 8
  const matrix = new QRCodeWriter().encode(qr, BarcodeFormat.QR_CODE, 192, 192, new Map())
  const top = 16 + lines.length * lineHeight
  const height = top + matrix.getHeight()
  yield new Uint8Array([27, 64])
  for (let y = 0; y < height; y += 128) {
    const rows = Math.min(128, height - y)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, width, rows)
    ctx.fillStyle = 'black'
    for (let i = Math.max(0, Math.floor((y - 8) / lineHeight)); i < lines.length && i * lineHeight < y + rows; i++)
      ctx.fillText(lines[i], 8, 8 + i * lineHeight - y)
    for (let j = Math.max(0, y - top); j < Math.min(matrix.getHeight(), y + rows - top); j++)
      for (let x = 0; x < matrix.getWidth(); x++)
        if (matrix.get(x, j)) ctx.fillRect(Math.floor((width - matrix.getWidth()) / 2) + x, top + j - y, 1, 1)
    const pixels = ctx.getImageData(0, 0, width, rows).data
    const band = new Uint8Array(8 + (width / 8) * rows)
    band.set([29, 118, 48, 0, width / 8, 0, rows, 0])
    for (let i = 0; i < width * rows; i++)
      if (pixels[4 * i] < 160) band[8 + (i >> 3)] |= 128 >> (i % 8)
    yield band
  }
  yield new Uint8Array([10, 10, 10, 10])
}

export async function sendThermal(pages: string[], qr: string, roll: 58 | 80, mark?: () => void) {
  if (busy || selecting) throw new ThermalError('Wait for the current receipt to finish.')
  busy = true
  let port: Port | undefined
  let opened = false
  try {
    if (ble) {
      function* bands() {
        for (const page of pages) yield* raster(page, qr, roll)
      }
      return await writeBle(ble.server, bands(), mark)
    }
    port = chosen ?? await selectPrinter()
    await port.open({ baudRate: 115200 })
    opened = true
    if (!port.writable) throw new Error('Unavailable')
    const writer = port.writable.getWriter()
    try {
      let started = false
      for (const text of pages) {
        for (const band of raster(text, qr, roll)) {
          if (!started) {
            mark?.()
            started = true
          }
          for (let i = 0; i < band.length; i += 1024)
            await writer.write(band.slice(i, i + 1024))
        }
      }
      await writer.close()
    } finally {
      writer.releaseLock()
    }
  } catch (error) {
    chosen = undefined
    if (error instanceof ThermalError) throw error
    throw new ThermalError('Printer unavailable. Check power, pairing and paper. Check for a partial receipt before retrying.')
  } finally {
    if (opened) await port?.close().catch(() => {})
    busy = false
  }
}
