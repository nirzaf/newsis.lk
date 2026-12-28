// Allow only known serial receive characteristics. Never probe by writing customer data.
const profiles: [number | string, number | string][] = [
  [0x18f0, 0x2af1], [0xff00, 0xff02], [0xffe0, 0xffe1],
  [0xfff0, 0xfff2], [0xae30, 0xae01],
  ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', '6e400002-b5a3-f393-e0a9-e50e24dcca9e'],
]

interface Characteristic {
  properties: { write: boolean; writeWithoutResponse: boolean }
  writeValueWithResponse(data: Uint8Array): Promise<void>
  writeValueWithoutResponse(data: Uint8Array): Promise<void>
}
interface Server {
  connected: boolean
  connect(): Promise<Server>
  disconnect(): void
  getPrimaryService(id: number | string): Promise<{
    getCharacteristic(id: number | string): Promise<Characteristic>
  }>
}
interface Bluetooth {
  requestDevice(options: { acceptAllDevices: true; optionalServices: (number | string)[] }):
    Promise<{ name?: string; gatt?: Server }>
}

export class ThermalError extends Error {}

async function channel(server: Server) {
  if (!server.connected) await server.connect()
  for (const [service, rx] of profiles) {
    try {
      const output = await (await server.getPrimaryService(service)).getCharacteristic(rx)
      if (output.properties.write || output.properties.writeWithoutResponse) return output
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'NotFoundError') throw error
    }
  }
  throw new ThermalError('No supported BLE print service. Select your receipt printer or use Bluetooth Classic.')
}

export async function chooseBle() {
  const api = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
  if (!api?.requestDevice) throw new ThermalError('BLE is unavailable here. Use Chrome on Android or NEWSIS Sales Live.')
  let server: Server | undefined
  try {
    const device = await api.requestDevice({ acceptAllDevices: true, optionalServices: profiles.map(([id]) => id) })
    server = device.gatt
    if (!server) throw new ThermalError('This device does not offer BLE printing.')
    await channel(server)
    return { name: device.name || 'BLE printer', server }
  } catch (error) {
    server?.disconnect()
    if (error instanceof ThermalError) throw error
    throw new ThermalError('No BLE printer connected. Check Nearby devices, turn on the printer and close other printer apps.')
  }
}

export async function writeBle(server: Server, bands: Iterable<Uint8Array>, mark?: () => void) {
  try {
    const output = await channel(server)
    let started = false
    for (const band of bands) {
      // Web Bluetooth does not expose negotiated MTU. Use the minimum ATT payload.
      for (let i = 0; i < band.length; i += 20) {
        if (!server.connected) throw new Error('Disconnected')
        if (!started) {
          mark?.()
          started = true
        }
        const packet = band.slice(i, i + 20)
        if (output.properties.write) await output.writeValueWithResponse(packet)
        else {
          await output.writeValueWithoutResponse(packet)
          await new Promise(resolve => setTimeout(resolve, 12))
        }
      }
    }
  } finally {
    server.disconnect()
  }
}
