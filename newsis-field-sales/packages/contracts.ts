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
  maxDiscountBps?: number
  freeIssueAllowed?: boolean
  catalogOnly?: boolean
  batch?: string
  expiry?: string
}
export interface Customer {
  id: string
  name: string
  phone: string
  email?: string
  mobile?: string
  contactName?: string
  address: string
  area?: string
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
  /** Fixed LKR cents per piece, mutually exclusive with percentage and free issue. */
  discountAmount?: number
  freeIssue?: boolean
  /** Historical ERP line amount in cents. Never supplied as the authority for a new sale. */
  amount?: number
  itemName?: string
  unit?: string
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
  outstanding?: number
  returnEligible?: boolean
  lines: Line[]
  returned?: Record<string, number>
}
export interface Bootstrap {
  readOnly?: boolean
  user: string
  salesperson: string
  route: string
  routes?: string[]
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
type AttendanceEvidence = Omit<Evidence, 'photo'> & { photo?: string }
export interface Payloads {
  checkin: AttendanceEvidence & { route?: string; stock: Record<string, number> }
  checkout: AttendanceEvidence & { stock: Record<string, number>; cash: number; remark: string }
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
  return: {
    freeIssue?: boolean
    invoiceId: string
    sku: string
    qty: number
    damaged: boolean
    reason: string
    photo?: string
  }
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
  chooseRoute: (name: string) => Promise<void>
  sync: () => Promise<void>
  logout: () => Promise<void>
  print: (eventId: string, duplicate?: boolean, kind?: 'invoice' | 'receipt') => Promise<void>
}
