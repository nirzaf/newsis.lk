import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Attendance, Directory, Home } from '../apps/mobile/src/Route'
import { attendanceQR } from '../apps/mobile/src/attendanceQR'
import { Context, type Desk, when } from '../apps/mobile/src/desk'
import { sample } from '../packages/client'
import { apply, newEvent, setup } from '../packages/engine'
import type { State } from '../packages/contracts'

vi.mock('../packages/environment', () => ({ production: true }))
vi.mock('../apps/mobile/src/Capture', async (original) => ({
  ...(await original<typeof import('../apps/mobile/src/Capture')>()),
  Barcode: ({ onCode }: { onCode: (value: string) => void }) => (
    <button type="button" onClick={() => onCode('test-stop-ව')}>Scan fixture</button>
  ),
  Photo: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange('data:image/jpeg;base64,YWJj')}>Selfie fixture</button>
  ),
}))

const instant = '2026-01-08T06:00:00.000Z'
const gps = { latitude: 7, longitude: 80, accuracy: 3 }
const stock = { N045: 18, N066: 12, N061: 24 }
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
const click = (name: RegExp) => fireEvent.click(button(name))
function assigned(qr = true) {
  const data = sample()
  if (!data.policy) throw new Error('Missing sample policy')
  return setup({ ...data, route: 'Route ව', policy: { ...data.policy, qr } }, 'synthetic-device')
}

function desk(state: State): Desk {
  const noop = async () => {}
  return {
    state, demo: true, queue: [], online: false, syncing: false, busy: false,
    cart: { customerId: '', lines: [] }, go: noop, done: vi.fn(), update: noop, back: noop,
    run: (fn) => void fn(), chooseRoute: noop, saveDraft: noop, sync: noop, logout: noop, print: noop,
    dispatch: async (type, payload) => {
      const event = newEvent(state, type, payload)
      Object.assign(state, apply(state, event))
      return event
    },
  }
}
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  vi.setSystemTime(new Date(instant))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('offers only approved scans, keeps live selfie and GPS gates, and queues no raw QR', async () => {
  const state = assigned()
  const value = desk(state)
  render(<Context.Provider value={value}><Attendance /></Context.Provider>)
  expect(screen.getByText('Driver · Training driver')).toBeTruthy()
  expect(screen.getByText('Helper · Training helper')).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox'))
  click(/Scan fixture/)
  await screen.findByText(/Scanned ·/)
  expect(document.body.textContent).not.toContain('test-stop-ව')
  expect(button(/Confirm check-in/).disabled).toBe(true)
  click(/Remove scan/)
  click(/Scan fixture/)
  await screen.findByText(/Scanned ·/)
  expect(button(/Confirm check-in/).disabled).toBe(true)
  click(/Selfie fixture/)
  click(/Confirm check-in/)
  await waitFor(() => expect(value.done).toHaveBeenCalledTimes(1))
  expect(JSON.stringify(state.events)).not.toContain('test-stop-ව')
  expect(state.events[0].payload).toMatchObject({
    qrProof: { scannedAt: instant, digest: '45ae8abf3021700d464e4953f1cd0e461186e12c2c1138978d9658bd527369a6' },
  })
  expect(apply(state, state.events[0])).toBe(state)
})

it('allows only the downloaded route offline and waits for route selection before scanning', async () => {
  const state = assigned()
  state.routes = [state.route, 'Second route']
  const value = desk(state)
  render(<Context.Provider value={value}><Attendance /></Context.Provider>)
  expect(screen.queryByText(/Attendance QR/)).toBeNull()
  expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Second route' }).disabled).toBe(true)
  expect(() => apply(state, newEvent(state, 'checkin', { ...gps, stock }))).toThrow(/assigned route/)
  fireEvent.change(screen.getByLabelText(/Today's route/), { target: { value: state.route } })
  await screen.findByText(/Attendance QR/)
})

it('closes the tour with a separate scan, counted stock, cash, selfie and GPS', async () => {
  const initial = assigned()
  const state = apply(initial, newEvent(initial, 'checkin', { ...gps, stock }))
  const value = desk(state)
  render(<Context.Provider value={value}><Attendance /></Context.Provider>)
  for (const [sku, count] of Object.entries(stock))
    fireEvent.change(screen.getByLabelText(`Count ${sku}`), { target: { value: String(count) } })
  fireEvent.change(screen.getByLabelText(/Cash handed over/), { target: { value: '0' } })
  fireEvent.click(screen.getByRole('checkbox'))
  click(/Scan fixture/)
  await screen.findByText(/Scanned ·/)
  expect(button(/Confirm check-out/).disabled).toBe(true)
  click(/Selfie fixture/)
  expect(screen.getByText(/GPS captured/)).toBeTruthy()
  click(/Confirm check-out/)
  await waitFor(() => expect(value.done).toHaveBeenCalledWith(expect.stringContaining('Tour ended'), 'Home'))
  expect(state.sessionId).toBeNull()
  expect(state.events[1]).toMatchObject({ type: 'checkout', payload: { cash: 0, stock, qrProof: { scannedAt: instant } } })
})

it('drops evidence on reassignment and blocks capture in browse mode', async () => {
  const state = assigned()
  const view = render(<Context.Provider value={desk(state)}><Attendance /></Context.Provider>)
  fireEvent.click(screen.getByRole('checkbox'))
  click(/Selfie fixture/)
  click(/Scan fixture/)
  await screen.findByText(/Scanned ·/)
  view.rerender(<Context.Provider value={desk({ ...state, route: 'New route' })}><Attendance /></Context.Provider>)
  expect(screen.queryByText(/Scanned ·/)).toBeNull()
  expect(screen.getByText(/Still needed/).textContent).toContain('stock confirmation, selfie, GPS location')
  view.rerender(<Context.Provider value={desk({ ...state, readOnly: true })}><Attendance /></Context.Provider>)
  expect(screen.queryByRole('button')).toBeNull()
})

it('supports old check-ins but blocks unapproved QR, route mismatch, duplicate shifts and invalid times', async () => {
  const state = assigned(false)
  render(<Context.Provider value={desk(state)}><Attendance /></Context.Provider>)
  expect(screen.queryByText(/Attendance QR/)).toBeNull()
  await expect(attendanceQR('fixture', state)).rejects.toThrow(/assigned route/)
  const open = newEvent(state, 'checkin', { ...gps, stock })
  const qrProof = await attendanceQR('fixture', assigned())
  expect(() => apply(state, newEvent(state, 'checkin', { ...gps, stock, qrProof }))).toThrow(/not enabled/)
  expect(() => apply(state, newEvent(state, 'checkin', { ...gps, stock, route: 'Elsewhere' }))).toThrow(/assigned route/)
  const active = apply({ ...state, policy: undefined }, open)
  expect(() => apply(active, newEvent(active, 'checkin', open.payload))).toThrow(/active shift/)
  const close = newEvent(active, 'checkout', { ...gps, stock, cash: 0, remark: '' })
  expect(() => apply(active, { ...close, createdAt: '2026-01-07T01:00:00Z' })).toThrow(/tour end/)
  expect(apply(active, close).sessionId).toBeNull()
  const enabled = assigned()
  const onDuty = apply(enabled, newEvent(enabled, 'checkin', { ...gps, stock, qrProof }))
  const endProof = await attendanceQR('fixture', onDuty)
  expect(endProof.digest).not.toBe(qrProof.digest)
  const end = newEvent(onDuty, 'checkout', { ...close.payload, qrProof: endProof })
  expect(apply(onDuty, end).sessionId).toBeNull()
  endProof.scannedAt = '2026-01-05T01:00:00Z'
  expect(() => apply(onDuty, newEvent(onDuty, 'checkout', { ...close.payload, qrProof: endProof }))).toThrow(/QR/)
})

it('keeps planned stop numbers across search and shows actual visit order and times for this tour', () => {
  const initial = assigned()
  let state = apply(initial, newEvent(initial, 'checkin', { ...gps, stock, photo:'data:image/jpeg;base64,YWJj' }))
  const departure = '2026-01-08T06:45:00.000Z'
  vi.setSystemTime(new Date(departure))
  for (const index of [2, 0]) {
    state = apply(state, newEvent(state, 'visit', {
      ...gps, photo: 'data:image/jpeg;base64,YWJj', customerId: state.customers[index].id,
      outcome: 'closed', arrival: instant, remark: 'Shop closed for repairs',
      ...(index === 2 ? { sequenceReason: 'Earlier closing time' } : {}),
    }))
  }
  const value = desk(state)
  const view = render(<Context.Provider value={value}><Home /></Context.Provider>)
  expect(screen.getByText(`Tour started · ${when(instant)}`)).toBeTruthy()
  expect(button(/Lakeview/).textContent).toContain('Stop 2')
  view.rerender(<Context.Provider value={value}><Directory /></Context.Provider>)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Hilltop' } })
  const row = button(/Hilltop/)
  expect(row.textContent).toContain('Stop 1')
  expect(row.textContent).toContain(`Visit 2 · Arrived ${when(instant)} · Left ${when(departure)}`)
  view.rerender(<Context.Provider value={desk({ ...state, readOnly: true })}><Directory /></Context.Provider>)
  expect(screen.queryByText(/Arrived/)).toBeNull()
})
