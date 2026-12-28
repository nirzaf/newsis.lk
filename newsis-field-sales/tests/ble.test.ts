import { expect, it, vi } from 'vitest'
import { writeBle } from '../packages/ble-printer'

function fixture(write = true, writeWithoutResponse = false) {
  const output = {
    properties: { write, writeWithoutResponse },
    writeValueWithResponse: vi.fn(async (_data: Uint8Array) => {}),
    writeValueWithoutResponse: vi.fn(async (_data: Uint8Array) => {}),
  }
  const server = {
    connected: true, connect: vi.fn(), disconnect: vi.fn(),
    getPrimaryService: async () => ({ getCharacteristic: async () => output }),
  }
  return { output, server }
}

it('paces BLE commands without response and preserves packet boundaries', async () => {
  const { server, output } = fixture(false, true)
  const mark = vi.fn()
  await writeBle(server, [new Uint8Array(41)], mark)
  expect(output.writeValueWithoutResponse.mock.calls.map(([x]) => x.length)).toEqual([20,20,1])
  expect(mark).toHaveBeenCalledOnce()
  expect(server.disconnect).toHaveBeenCalledOnce()
})

it('never retries a partial BLE job or sends the next packet after disconnect', async () => {
  const { server, output } = fixture()
  output.writeValueWithResponse.mockImplementationOnce(async () => { server.connected = false })
  const mark = vi.fn()
  await expect(writeBle(server, [new Uint8Array(64)], mark)).rejects.toThrow()
  expect(output.writeValueWithResponse).toHaveBeenCalledOnce()
  expect(mark).toHaveBeenCalledOnce()
  expect(server.disconnect).toHaveBeenCalledOnce()
})

it('refuses read-only services without marking a receipt printed', async () => {
  const { server, output } = fixture(false, false)
  const mark = vi.fn()
  await expect(writeBle(server, [new Uint8Array(10)], mark)).rejects.toThrow('No supported BLE')
  expect(output.writeValueWithResponse).not.toHaveBeenCalled()
  expect(mark).not.toHaveBeenCalled()
  expect(server.disconnect).toHaveBeenCalledOnce()
})
