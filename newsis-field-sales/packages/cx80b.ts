import { chooseBle, ThermalError, writeBle } from './ble-printer'
export { ThermalError }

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

// Only printable ASCII can enter text mode. Render other lines as pixels so
// customer data can never issue a cut, drawer or printer configuration command.
function* imageLine(text: string, width: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = 40
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new ThermalError('Cannot render this receipt on this device.')
  ctx.font = (width === 384 ? 19 : 21) + 'px monospace'
  ctx.textBaseline = 'middle'
  function render(row: string, context: CanvasRenderingContext2D) {
    context.fillStyle = 'white'
    context.fillRect(0, 0, width, 40)
    context.fillStyle = 'black'
    context.fillText(row, inset, 20)
    const pixels = context.getImageData(0, 0, width, 40).data
    const band = new Uint8Array(8 + width * 5)
    band.set([29, 118, 48, 0, width / 8, 0, 40, 0])
    for (let i = 0; i < width * 40; i++)
      if (pixels[4 * i] < 160) band[8 + (i >> 3)] |= 128 >> (i % 8)
    return band
  }
  const inset = width === 384 ? 12 : 36
  let row = ''
  for (const char of text) {
    if (row && ctx.measureText(row + char).width > width - 2 * inset) {
      yield render(row, ctx)
      row = ''
    }
    row += char
  }
  yield render(row, ctx)
}

export function* thermalData(text: string, roll: 58 | 80) {
  yield new Uint8Array([27, 64])
  const encoder = new TextEncoder()
  const columns = roll === 58 ? 30 : 42
  // Font A fits 32 or 48 characters. Center the entire fixed-width table.
  const margin = roll === 58 ? ' ' : '   '
  let pending = ''
  for (const line of text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[·–—]/g, '-').split('\n')) {
    if (/^[ -~]*$/.test(line)) {
      for (let i = 0; i < Math.max(1, line.length); i += columns)
        pending += (line ? margin : '') + line.slice(i, i + columns) + '\n'
    } else {
      if (pending) yield encoder.encode(pending)
      pending = ''
      yield* imageLine(line, roll === 58 ? 384 : 576)
    }
  }
  if (pending) yield encoder.encode(pending)
  yield new Uint8Array([10, 10, 10, 10])
}

export async function sendThermal(pages: string[], roll: 58 | 80, mark?: () => void) {
  if (busy || selecting) throw new ThermalError('Wait for the current receipt to finish.')
  busy = true
  let port: Port | undefined
  let opened = false
  try {
    if (ble) {
      function* bands() {
        for (const page of pages) yield* thermalData(page, roll)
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
        for (const band of thermalData(text, roll)) {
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
