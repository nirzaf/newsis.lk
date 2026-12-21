export interface Product {
  sku: string
  name: string
  price: number
  stock: number
  unit: string
  group: string
  barcode?: string
  image?: string
  taxBps?: number
  discountBps?: number
  batch?: string
  expiry?: string
}
export interface Customer {
  id: string
  name: string
  phone: string
  address: string
  latitude?: number
  longitude?: number
  creditLimit: number
  outstanding: number
}
export interface Line {
  sku: string
  qty: number
  price: number
  discountBps: number
  taxBps: number
  batch?: string
}
export interface Invoice {
  id: string
  reference: string
  customerId: string
  createdAt: string
  total: number
  paid: number
  lines: Line[]
  returned?: Record<string, number>
}
export interface Bootstrap {
  user: string
  salesperson: string
  route: string
  warehouse: string
  customers: Customer[]
  products: Product[]
  invoices: Invoice[]
}
export interface Evidence {
  photo: string
  latitude: number
  longitude: number
  accuracy: number
}
export interface Payloads {
  checkin: Evidence & { stock: Record<string, number> }
  checkout: Evidence & { stock: Record<string, number>; cash: number; remark: string }
  customer: Customer & { photo: string }
  visit: Evidence & {
    customerId: string
    outcome: 'sale' | 'no_sale' | 'no_stock' | 'closed' | 'collection' | 'return'
    arrival: string
    remark: string
  }
  sale: { customerId: string; reference: string; lines: Line[]; cash: number; total: number }
  payment: {
    customerId: string
    amount: number
    method: 'Cash' | 'Bank' | 'Cheque'
    allocations: { invoiceId: string; amount: number }[]
    bank?: string
    branch?: string
    chequeNo?: string
    chequeDate?: string
    photo?: string
    backPhoto?: string
  }
  return: { invoiceId: string; sku: string; qty: number; damaged: boolean; reason: string; photo?: string }
}
export type Kind = keyof Payloads
export type FieldEvent = {
  [K in Kind]: {
    id: string
    deviceId: string
    sessionId: string
    createdAt: string
    type: K
    payload: Payloads[K]
  }
}[Kind]
export type QueueRow = {
  id: string
  status: 'Pending' | 'Syncing' | 'Synced' | 'Failed'
  error?: string
  reference?: string
}
export interface State extends Bootstrap {
  events: FieldEvent[]
  sessionId: string | null
  deviceId: string
  draft?: { customerId: string; lines: Line[] }
}
export interface MobileProps {
  printerSettings?: import('react').ReactNode
  state: State
  queue: QueueRow[]
  online: boolean
  lastSync?: number
  syncing: boolean
  demo: boolean
  dispatch: <K extends Kind>(type: K, payload: Payloads[K]) => Promise<Extract<FieldEvent, { type: K }>>
  saveDraft: (draft?: State['draft']) => Promise<void>
  sync: () => Promise<void>
  logout: () => Promise<void>
  print: (eventId: string, duplicate?: boolean) => Promise<void>
}
