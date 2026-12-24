export interface Product {
  sku: string
  name: string
  price: number
  stock: number
  unit: string
  group: string
  customerPrices?: Record<string, number>
  caseSize?: number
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
  serverDue?: number
  creditLimit: number
  outstanding: number
}
export interface Line {
  sku: string
  caseSize?: number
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
  projected?: boolean
  dueDate?: string
  serverDue?: number
  outstanding?: number
  returnEligible?: boolean
  lines: Line[]
  returned?: Record<string, number>
}
export interface Bootstrap {
  policy?: import('./policy').Policy
  report?: import('./reporting').Report
  downloadedAt?: number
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
type AttendanceEvidence = Omit<Evidence, 'photo'> & {
  photo?: string
  qrProof?: { scannedAt: string; digest: string }
}
export interface Payloads {
  checkin: AttendanceEvidence & { route?: string; stock: Record<string, number> }
  checkout: AttendanceEvidence & { stock: Record<string, number>; cash: number; remark: string }
  customer: Customer & {
    photo: string
    address2?: string
    town?: string
    category?: string
    channel?: string
  }
  visit: Evidence & {
    customerId: string
    outcome:
      | 'sale'
      | 'no_sale'
      | 'no_stock'
      | 'closed'
      | 'collection'
      | 'return'
      | 'stock_available'
      | 'non_usable'
    arrival: string
    remark: string
    competitor?: { product: string; stock: number; price: number }
    survey?: { question: string; answer: string }[]
    displays?: string[]
  }
  order: {
    customerId: string
    lines: Line[]
    total: number
    special: boolean
    reason: string
    delivery: string
  }
  sale: {
    customerId: string
    reference: string
    lines: Line[]
    cash: number
    total: number
    /** Non-cash evidence only. Cash remains the native ledger's separate field. */
    payments?: import('./payments').PaymentLine[]
  }
  payment: {
    customerId: string
    amount: number
    method: 'Cash' | 'Bank' | 'Cheque' | 'Card' | 'Split'
    payments?: import('./payments').PaymentLine[]
    allocations: { invoiceId: string; amount: number }[]
    bank?: string
    bankId?: string
    referenceNo?: string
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
  status: 'Pending' | 'Syncing' | 'Synced' | 'Failed' | 'Conflict'
  error?: string
  reference?: string
}
export interface State extends Bootstrap {
  recovery?: {
    draft: NonNullable<State['draft']>
    createdAt: number
    sessionId: string
    route: string
    lastEvent: string
  }
  events: FieldEvent[]
  sessionId: string | null
  deviceId: string
  draft?: {
    customerId: string
    lines: Line[]
    order?: Pick<Payloads['order'], 'special' | 'delivery' | 'reason'>
  }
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
  recoverDraft?: (restore: boolean) => Promise<State['draft']>
  saveDraft: (draft?: State['draft']) => Promise<void>
  chooseRoute: (name: string) => Promise<void>
  sync: () => Promise<void>
  logout: () => Promise<void>
  print: (eventId: string, duplicate?: boolean, kind?: 'invoice' | 'receipt') => Promise<void>
}
