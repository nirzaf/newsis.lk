import { visits } from './visits'
import type { Customer, Payloads, State } from './contracts'

export type Registration = Extract<Payloads['customer'], { photo: string }>
export const unsuccessful = {
  competitor_stock: 'No purchase – competitor product available',
  closed: 'Shop closed',
  owner_away: 'Owner unavailable',
  no_demand: 'No demand',
  debt: 'Outstanding debt',
  stock_available: 'Product available / no order',
  non_usable: 'Outlet unsuitable for sales',
  other: 'Other / follow-up required',
}
export const visitOptions = {
  sale: 'Sale completed',
  collection: 'Payment collected – no sale',
  return: 'Return only',
  ...unsuccessful,
}
export type VisitOption = keyof typeof visitOptions
export function visitCode(key: VisitOption): Pick<Payloads['visit'], 'outcome' | 'reasonCode'> {
  if (key === 'competitor_stock' || key === 'owner_away' || key === 'no_demand' || key === 'debt' || key === 'other')
    return { outcome: 'no_sale', reasonCode: key }
  return { outcome: key }
}

export function validNic(value: string) {
  if (!/^(?:\d{9}[VX]|\d{12})$/i.test(value)) return false
  const offset = value.length === 12 ? 4 : 2
  const day = Number(value.slice(offset, offset + 3))
  return (day >= 1 && day <= 366) || (day >= 501 && day <= 866)
}
export const validBr = (value: string) => /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9 /-]{2,38}[A-Za-z0-9]$/.test(value)
export const outletPhone = /^(?:0|(?:\+|00)?94)[1-9]\d{8}$/
export function duplicateOutlet(
  state: State,
  entry: Pick<Customer, 'name' | 'phone' | 'email' | 'mobile'> & {
    nic?: string
    brNumber?: string
  },
) {
  const norm = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase()
  const digits = (value: string) => value.replace(/\D/g, '').slice(-9)
  const numbers = [entry.phone, entry.mobile].map((n) => n && digits(n))
  const normalizeBr = (v: string) => v.toUpperCase().replace(/[- /]/g, '')
  const match = (c: Customer) =>
    norm(c.name) === norm(entry.name) ||
    Boolean(entry.email && c.email && norm(c.email) === norm(entry.email)) ||
    [c.phone, c.mobile].some((n) => n && numbers.includes(digits(n)))
  return (
    state.customers.some(match) ||
    state.events.some(
      (e) =>
        e.type === 'customer' &&
        'photo' in e.payload &&
        (match(e.payload) ||
          (!!entry.nic && entry.nic.toUpperCase() === e.payload.nic?.toUpperCase()) ||
          (!!entry.brNumber &&
            !!e.payload.brNumber &&
            normalizeBr(entry.brNumber) === normalizeBr(e.payload.brNumber))),
    )
  )
}

export function nextStop(state: State) {
  const visited = new Set(
    visits(state.events).flatMap((e) =>
      e.type === 'visit' && e.sessionId === state.sessionId ? [e.payload.customerId] : [],
    ),
  )
  return state.customers.find((shop) => !visited.has(shop.id))
}
