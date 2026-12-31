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
  freeLimit?: number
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
  bouncedCheque?: boolean
  pendingCheque?: number
  pendingBank?: number
  pendingAdvance?: number
  advanceBalance?: number
  serverDue?: number
  creditLimit: number
  creditApproved?: boolean
  overdue?: boolean
  saleReviews?: import('./sale-rules').SaleReview[]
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
  pendingCheque?: number
  pendingBank?: number
  serverDue?: number
  outstanding?: number
  returnEligible?: boolean
  lines: Line[]
  returned?: Record<string, number>
  /** Empty bottle credit applied at billing, in cents. Included in paid. */
  bottleCredit?: number
}
/** One empty bottle size collected during billing. Value is editable for this sale only. */
export interface BottleReturn {
  sku: string
  qty: number
  /** Base value the device displayed from the master, in cents. */
  baseValue: number
  /** Value applied to this transaction, in cents. Never written back to the master. */
  value: number
  reason?: string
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
  load: { source: string; destination: string; lines: { sku: string; qty: number }[] }
  transfer: { sku: string; qty: number; destination: string; reason: string }
  checkin: AttendanceEvidence & { route?: string; stock: Record<string, number> }
  checkout: AttendanceEvidence & { stock: Record<string, number>; cash: number; remark: string }
  customer:
    | (Customer & {
        contactName: string
        nic?: string
        brNumber?: string
        duplicateReason?: string
        accuracy?: number
        photo: string
        address2?: string
        district?: string
        town?: string
        category?: string
        channel?: string
      })
    | {
        id: string
        request: 'shared_customer' | 'customer_change' | 'route_change' | 'out_of_route'
        target: string
        reason: string
        changes?: Partial<Record<'name' | 'contactName' | 'phone' | 'address' | 'district' | 'town' | 'email' | 'mobile', string>>
      }
  visit: Partial<Evidence> & {
    followUp?: string
    photo?: string
    sequenceReason?: string
    reasonCode?: 'competitor_stock' | 'owner_away' | 'no_demand' | 'debt' | 'other'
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
    competitor?: { brand: string; product: string; stock: number; price: number; promotion: string }
    survey?: { question: string; answer: string }[]
    displays?: string[]
  }
  order: {
    review?: 'discount' | 'overdue' | 'cancel_invoice' | 'cancel_order'
    targetId?: string
    replaces?: string
    discountApproval?: string
    creditApproval?: string
    offline?: boolean
    customerId: string
    lines: Line[]
    total: number
    special: boolean
    reason: string
    delivery: string
  }
  sale: {
    discountApproval?: string
    creditApproval?: string
    offline?: boolean
    returnCredit?: { note: string; amount: number }
    bottleReturns?: BottleReturn[]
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
    /** Card is read-only for historical records. */
    method: 'Cash' | 'Bank' | 'Cheque' | 'Card' | 'Split'
    advance?: number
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
  bottle_transfer: { lines: { sku: string; qty: number }[]; remark?: string }
  return: {
    freeIssue?: boolean
    /** Empty only for a separately approved, unlinked return with a customerId. */
    invoiceId: string
    customerId?: string
    category?: 'Damage' | 'Expiry' | 'Incorrect item' | 'Excess supply' | 'Manufacturing defect' | 'Other'
      | 'Leaking / packaging defect' | 'Near expiry' | 'Customer complaint / quality issue' | 'Unsold stock'
    warehouse?: string
    additionalItems?: { sku: string; qty: number; freeIssue?: boolean }[]
    condition?: 'Good' | 'Damaged' | 'Expired'
    resolution?: 'credit' | 'refund' | 'replacement'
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
    /** Absent on immutable, pre-upgrade outbox records. */
    route?: string
    sessionId: string
    createdAt: string
    stopId?: string
    previousBalance?: number
    location?: Omit<Evidence, 'photo'>
    type: K
    payload: Payloads[K]
  }
}[Kind]
export type QueueRow = {
  id: string
  status: 'Pending' | 'Syncing' | 'Synced' | 'Failed' | 'Conflict'
  error?: string
  reference?: string
  backedUp?: boolean
  attempts?: number
  lastAttempt?: number
  retryAt?: number
  issue?: 'review' | 'rejected' | 'validation' | 'backup' | 'damaged' | 'temporary' | 'auth' | 'dependency'
}
export interface State extends Bootstrap {
  online?: boolean
  recovery?: {
    draft: NonNullable<State['draft']>
    createdAt: number
    sessionId: string
    route: string
    lastEvent: string
  }
  events: FieldEvent[]
  cancelledSales?: string[]
  sessionId: string | null
  deviceId: string
  draft?: {
    customerId: string
    lines: Line[]
    order?: Pick<Payloads['order'], 'special' | 'delivery' | 'reason' | 'replaces'>
  }
}
export type SyncHealth = {
  lastAttempt: number
  retryAt: number
  attempts: number
  serverLimit: boolean
}
export interface MobileProps {
  expenses?: import("./expenses").ExpenseModule
  printerSettings?: import('react').ReactNode
  state: State
  queue: QueueRow[]
  online: boolean
  lastSync?: number
  syncHealth?: SyncHealth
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
