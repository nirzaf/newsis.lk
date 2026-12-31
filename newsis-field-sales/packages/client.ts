import { validReference } from './confirmation'
import { setup } from './engine'
import { production } from './environment'
const deviceKey = production ? 'newsis-live-device' : 'newsis-device'
import type { Bootstrap, FieldEvent } from './contracts'
import type { Registration } from './recovery'
import { Native, isAndroid, type NativeSession } from '../plugins/native'
export class ApiError extends Error {
  constructor(
    public code: number,
    message: string,
    public retryAt?: number,
    public needsReview = false,
  ) {
    super(message)
  }
}
export const device = () => localStorage.getItem(deviceKey) || issueDevice()
function issueDevice() {
  const id = crypto.randomUUID()
  localStorage.setItem(deviceKey, id)
  return id
}
export type Session = NativeSession & {
  registration?: Registration
  csrfToken?: string
  readOnly?: boolean
  demo?: boolean
}
const base = '/api/method/'

function retryAfter(res: Response) {
  const value = res.headers.get('Retry-After')?.trim()
  if (!value) return
  const now = Date.now()
  if (/^\d+$/.test(value)) {
    const deadline = now + Number(value) * 1000
    if (Number.isSafeInteger(deadline) && deadline <= 8640000000000000) return deadline
    return
  }
  const sourceTime = Date.parse(res.headers.get('Date') ?? '')
  const delay = Date.parse(value) - (Number.isFinite(sourceTime) ? sourceTime : now)
  if (delay > 0 && now + delay <= 8640000000000000) return now + delay
}

function incomplete() {
  return new ApiError(502, 'The server did not confirm the request. Please try again later.')
}

function conflictReason(raw: unknown) {
  const reason = typeof raw === 'string' ? raw.split(' Review the ')[0].trim() : ''
  if (reason.startsWith('Missing vehicle valuation for ')) return 'Ask Accounts to check the vehicle item cost.'
  switch (reason) {
    case 'Stock changed.':
    case 'Replenish vehicle stock before retrying.':
    case 'Return exceeds remaining quantity':
    case 'Pricing changed or requires review':
    case 'Invoice balance changed or a payment is pending finance review':
    case 'Invoice balance changed or pending finance review':
    case 'ERP invoice differs from submitted pricing':
    case 'Credit sales are disabled. Cover the full invoice amount.':
      return reason.endsWith('.') ? reason : reason + '.'
    default:
      return 'ERPNext flagged this record for supervisor review.'
  }
}
async function request<T>(path: string, post?: object, csrf?: string): Promise<T> {
  const res = await fetch(base + path, {
    method: post ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      Accept: 'application/json',
      ...(production ? { 'X-Newsis-Workspace': 'production' } : {}),
      ...(post ? { 'Content-Type': 'application/json' } : {}),
      ...(csrf ? { 'X-Frappe-CSRF-Token': csrf } : {}),
    },
    body: post ? JSON.stringify(post) : undefined,
    signal: AbortSignal.timeout(30000),
  })
  if (path === 'login' && !res.ok) {
    if (res.status === 401) throw new ApiError(401, 'Incorrect username or password. Please try again.')
    if (res.status === 403) throw new ApiError(403, 'Sign-in denied. Check your account with your manager.')
    if (res.status >= 500) throw new ApiError(res.status, 'Sign-in service unavailable. Try again later.')
  }
  if (!res.ok) {
    // Frappe may report a stale CSRF token as a validation error.
    if (csrf && [400, 417].includes(res.status)) {
      const body = await res.json().catch(() => null)
      if (body?.exc_type === 'CSRFTokenError') throw new ApiError(401, 'Sign in again to resume sync.')
    }
    throw new ApiError(
      res.status,
      res.status === 401
        ? 'Sign in again to continue.'
        : res.status === 403
          ? 'Access denied. Check device approval and assignment.'
          : res.status === 409
            ? 'ERPNext reports a conflict. Check the original record with your manager before retrying.'
            : res.status === 429
              ? 'Too many attempts. Try again later.'
              : res.status >= 500
                ? 'Service unavailable. Changes are queued.'
                : 'Request rejected. Review the record before retrying.',
      retryAfter(res),
      res.status === 409,
    )
  }
  const response = await res.json().catch(() => null)
  const acknowledgement = path.endsWith('.push') || path.endsWith('.backup_pending') || path.endsWith('.expense_submit') || path.endsWith('.expense_decide')
  if (!response || typeof response !== 'object' || !('message' in response) || response.exc || response.exc_type || response.error || response.exception ||
      (acknowledgement && ['exc', 'exc_type', 'error', 'exception'].some(key => key in response)))
    throw incomplete()
  return response.message as T
}
export function rpc<T>(name: string, s: Session, body?: object) {
  if (s.demo || !s.csrfToken || Date.now() >= s.expiresAt) throw new ApiError(401, 'Please sign in again.')
  return request<T>('newsis_field_sales.api.v1.' + name, body, s.csrfToken)
}
const browserExpiry = production ? 'newsis-live-until' : 'newsis-login-until'
const lifetime = 12 * 3600000

export function logout(s: Session) {
  masters.delete(s)
  if (s.demo) return Promise.resolve()
  if (isAndroid) return Native.logout()
  // Lock locally even if the server is unreachable during sign-out.
  localStorage.setItem(browserExpiry, '0')
  return request('logout', {}, s.csrfToken)
}
export const management = (s: Session) =>
  s.roles.some((r) =>
    ['Field Sales Manager', 'Field Accounts Officer', 'Field Warehouse Officer', 'System Manager'].includes(
      r,
    ),
  )
export async function login(username: string, password: string): Promise<Session> {
  const deviceId = device()
  if (isAndroid) return Native.login({ username, password, deviceId })
  await request('login', { usr: username, pwd: password })
  localStorage.setItem(browserExpiry, '0')
  try {
    return await openBrowserSession(deviceId, Date.now() + lifetime)
  } catch (error) {
    if (error instanceof ApiError) await request('logout', {}).catch(() => undefined)
    throw error
  }
}

export async function resumeBrowser(): Promise<Session | undefined> {
  const deviceId = localStorage.getItem(deviceKey)
  const saved = localStorage.getItem(browserExpiry)
  // Existing installations have a device ID but no deadline until the first upgrade.
  const expiresAt = Math.min(Number(saved ?? Infinity), Date.now() + lifetime)
  if (!deviceId || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return
  try {
    return await openBrowserSession(deviceId, expiresAt)
  } catch (error) {
    if (error instanceof ApiError && [401, 403].includes(error.code)) {
      localStorage.setItem(browserExpiry, '0')
      return
    }
    throw error
  }
}

async function openBrowserSession(deviceId: string, expiresAt: number): Promise<Session> {
  const session: Session = {
    ...(await request<Pick<Session, 'user' | 'roles' | 'csrfToken'>>('newsis_field_sales.api.v1.session')),
    deviceId,
    expiresAt,
  }
  if (!session.user || !session.csrfToken || !Array.isArray(session.roles))
    throw new ApiError(401, 'Sign in again to continue.')
  if (!management(session)) {
    const result = await rpc<Registration>('register', session, { deviceId })
    session.registration = result
    session.readOnly = result.readOnly
    if (result.status !== 'Active') {
      await logout(session).catch(() => undefined)
      throw Error(
        result.status === 'Pending'
          ? 'Device approval requested. Ask your manager to approve this device and sign in again.'
          : 'Device revoked. Ask your manager to verify this device and re-approve it in Devices.',
      )
    }
  }
  localStorage.setItem(browserExpiry, String(expiresAt))
  return session
}
// Keep the server snapshot separate from local sales, drafts and aliases.
const masters = new WeakMap<Session, Bootstrap & { revisions: string }>()
export async function download(s: Session, route?: string): Promise<Bootstrap> {
  if (s.demo) return sample(true)
  const prior = route ? undefined : masters.get(s)
  const path =
    'bootstrap?deviceId=' +
    encodeURIComponent(s.deviceId) +
    (route ? '&route=' + encodeURIComponent(route) : '') +
    '&pricingVersion=2&browse=1&revisions=' +
    encodeURIComponent(prior?.revisions ?? 'full')
  const data: Bootstrap & { revisions?: string } = isAndroid
    ? JSON.parse(
        (await Native.bootstrap({ deviceId: s.deviceId, route, revisions: prior?.revisions ?? 'full' })).data,
      )
    : await rpc<Bootstrap & { revisions?: string }>(path, s)
  try {
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new Error('Incomplete route download. Retry to refresh all records.')
    if (data.user !== s.user) throw new Error('Download belongs to another salesperson.')
    if (data.revisions === undefined || data.revisions === '') {
      // A server that does not send revisions has supplied a standalone snapshot.
      // Never retain an older incremental cache across that compatibility boundary.
      masters.delete(s)
      return data
    }
    if (typeof data.revisions !== 'string' || data.revisions.length > 194)
      throw new Error('Incomplete route download. Retry to refresh all records.')
    const merged = { ...data, revisions: data.revisions }
    const next = data.revisions.split('.')
    const previous = prior?.revisions.split('.')
    if (next.length !== 3 || next.some(part => !part.trim() || part.trim() !== part))
      throw new Error('Incomplete route download. Retry to refresh all records.')
    for (const [i, key] of (['products', 'customers', 'invoices'] as const).entries()) {
      if (Array.isArray(data[key])) continue
      // An unchanged collection is absent, not explicitly null or malformed.
      // Do not hide a broken server response behind a cached array.
      if (
        key in data ||
        !prior ||
        prior.route !== data.route ||
        prior.warehouse !== data.warehouse ||
        prior.salesperson !== data.salesperson ||
        !next[i] ||
        next[i] !== previous?.[i]
      ) throw new Error('Incomplete route download. Retry to refresh all records.')
      Object.assign(merged, { [key]: prior[key] })
    }
    // A revision token is not proof that its payload is usable. Validate the
    // complete hydrated master before accepting it for any later incremental
    // request. In particular, duplicate or foreign records must not become
    // a permanently reused invalid cache even when their revision is unchanged.
    setup(merged, s.deviceId)
    masters.set(s, structuredClone(merged))
    return merged
  } catch (error) {
    masters.delete(s)
    throw error
  }
}
export async function push(s: Session, event: FieldEvent) {
  const result = await rpc<{ eventId?: string; reference: string; conflict?: string; state?: string; reason?: string }>(
    'push',
    s,
    { event },
  )
  if (!result || typeof result !== 'object' || (result.eventId !== undefined && result.eventId !== event.id))
    throw incomplete()
  if (typeof result.conflict === 'string' && result.conflict.trim() &&
      (result.state === 'Pending' || result.state === 'Rejected') && !result.reference)
    throw new ApiError(
      409,
      result.state === 'Rejected'
        ? 'Supervisor rejected this record. Contact support with the original transaction.'
        : conflictReason(result.reason) + ' Sync retries automatically when online after supervisor approval. Do not re-enter the record.',
    )
  if (['conflict','error','exception','exc','exc_type'].some(key => key in result) || (result.state !== undefined && result.state !== 'Synced') ||
      !validReference(result.reference)) throw incomplete()
  return result
}
export function sample(withHistory = false): Bootstrap {
  const areas = ['Katugastota', 'Kandy', 'Batugoda', 'Akurana']
  return {
    policy: {
      orders: true,
      specialOrders: false,
      defaultTransaction: 'invoice',
      creditSales: true,
      returnWarehouses: {
        Good: 'LORRY 1 DAG - NCH',
        Damaged: 'Training inspection · non-sellable',
        Expired: 'Training expired · non-sellable',
      },
      depot: { source: 'Training depot', immediate: false, available: { N045: 30, N066: 20, N061: 12 } },
      towns: areas,
      categories: ['Retailer', 'Wholesaler', 'Pharmacy', 'Supermarket', 'Distributor', 'Other'],
      channels: ['Retail', 'Wholesale'],
      banks: ['Training Bank'],
      chequeBanks: ['Training Bank'],
      checkoutMethods: ['Bank', 'Cheque'],
      cardEnabled: false,
      negativeStock: false,
      creditDays: 30,
      advances: true,
      chequeDays: 120,
      retentionDays: 90,
      copies: 1,
      printer: 'CX80B',
      paperWidth: 80,
      offlineHours: 12,
      offlineCreditLimit: 2000000,
      offlineTransactionLimit: 0,
      splitPayments: true,
      outcomes: ['stock_available', 'non_usable'],
      surveys: ['Product availability', 'Customer satisfaction', 'Feedback'],
      displays: ['Availability', 'Shelf positioning', 'Display condition', 'Promotions', 'Expiry dates'],
      competitor: true,
      driver: 'Training driver',
      helper: 'Training helper',
      qr: false,
      target: 10000000,
      share: false,
      // Synthetic training bottle types and values. Live values come from ERPNext.
      bottleTypes: [
        { sku: 'PKG-BTL-005', name: 'Empty Bottle 5 ml', sizeMl: 5, baseValue: 200 },
        { sku: 'PKG-BTL-010', name: 'Empty Bottle 10 ml', sizeMl: 10, baseValue: 300 },
        { sku: 'PKG-BTL-060', name: 'Empty Bottle 60 ml', sizeMl: 60, baseValue: 800 },
        { sku: 'PKG-BTL-100', name: 'Empty Bottle 100 ml', sizeMl: 100, baseValue: 1200 },
        { sku: 'PKG-BTL-200', name: 'Empty Bottle 200 ml', sizeMl: 200, baseValue: 1800 },
      ],
      bottleStock: {},
      bottleTransfers: [],
    },
    user: 'training',
    salesperson: 'Training rep',
    warehouse: 'LORRY 1 DAG - NCH',
    route: 'Kandy North',
    products: [
      {
        sku: 'N045',
        caseSize: 6,
        name: 'Safe Hair Oil · 100 ml',
        price: 45000,
        unit: 'Pcs',
        maxDiscountBps: 10000,
        freeIssueAllowed: true,
        stock: 18,
        group: 'Hair care',
        image: '/oil.jpg',
        barcode: '100045',
      },
      {
        sku: 'N066',
        name: 'Styling Powder · 5 g',
        price: 35000,
        unit: 'Pcs',
        maxDiscountBps: 10000,
        freeIssueAllowed: true,
        stock: 12,
        group: 'Hair care',
        image: '/powder.jpg',
        barcode: '100066',
      },
      {
        sku: 'N061',
        name: 'After Shave · 350 ml',
        price: 68000,
        unit: 'Pcs',
        maxDiscountBps: 10000,
        freeIssueAllowed: true,
        stock: 24,
        group: 'Shaving',
        image: '/shave.jpg',
        barcode: '100061',
      },
      ...(withHistory
        ? [
            {
              sku: 'N080',
              name: 'Herbal Shampoo · 200 ml',
              price: 57500,
              unit: 'Pcs',
              stock: 0,
              group: 'Hair care',
              maxDiscountBps: 10000,
              freeIssueAllowed: true,
            },
          ]
        : []),
    ],
    customers: ['Hilltop Salon', 'Lakeview Stores', 'Greenleaf Pharmacy', 'Rose Studio'].map(
      (name, index) => ({
        id: 'training-' + index,
        name,
        phone: '000000000' + index,
        email: 'shop' + (index + 1) + '@example.com',
        mobile: '000001000' + index,
        contactName: ['Alex', 'Taylor', 'Jamie', 'Robin'][index],
        address: areas[index],
        area: areas[index],
        creditLimit: 2000000,
        outstanding: 0,
        latitude: 7.3 + index / 50,
        longitude: 80.632,
      }),
    ),
    invoices: withHistory
      ? [
          {
            id: 'TRAINING-INV-001',
            reference: 'TRAINING-INV-001',
            customerId: 'training-3',
            createdAt: '2026-04-08T05:30:00Z',
            total: 81000,
            paid: 81000,
            outstanding: 0,
            lines: [
              { sku: 'N045', price: 45000, qty: 2, discountBps: 1000, taxBps: 0 },
              { sku: 'N045', price: 45000, qty: 1, discountBps: 0, taxBps: 0, freeIssue: true },
            ],
          },
        ]
      : [],
  }
}
