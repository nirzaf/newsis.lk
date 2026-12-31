import { expect, it, vi, afterEach } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { spreadsheet } from '../apps/management/report'
vi.mock('../packages/environment', () => ({ production: true }))
import { login, resumeBrowser } from '../packages/client'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})
it('opens only an approved live device with workspace header and CSRF', async () => {
  const respond = (message: unknown) => new Response(JSON.stringify({ message }))
  const api = vi
    .fn()
    .mockResolvedValueOnce(respond('Logged In'))
    .mockResolvedValueOnce(respond({ user: 'rep', roles: ['Field Salesperson'], csrfToken: 'test-token' }))
    .mockResolvedValueOnce(respond({ status: 'Active' }))
  vi.stubGlobal('fetch', api)
  expect((await login('rep', 'synthetic')).user).toBe('rep')
  expect(api.mock.calls[2][0]).toMatch(/\.register$/)
  expect(api.mock.calls[2][1].headers).toMatchObject({
    'X-Newsis-Workspace': 'production',
    'X-Frappe-CSRF-Token': 'test-token',
  })
  expect(localStorage.getItem('newsis-device')).toBeNull()
})
it('locks the browser after a denied field session', async () => {
  const api = vi
    .fn()
    .mockResolvedValueOnce(new Response('{"message":"ok"}'))
    .mockResolvedValueOnce(new Response('', { status: 403 }))
    .mockResolvedValue(new Response('{"message":"ok"}'))
  vi.stubGlobal('fetch', api)
  await expect(login('other', 'synthetic')).rejects.toThrow(/Access denied/)
  expect(await resumeBrowser()).toBeUndefined()
})
it('exports numeric money and inert user text', async () => {
  const blob = spreadsheet([
    ['=1+1', 'A&B<'],
    [12.5, 0],
  ])
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as ArrayBuffer)
    r.onerror = reject
    r.readAsArrayBuffer(blob)
  })
  const xml = strFromU8(unzipSync(new Uint8Array(bytes))['content.xml'])
  expect(xml).toContain('A&amp;B&lt;')
  expect(xml).toContain('office:value="12.5"')
  expect(xml).not.toContain('table:formula')
})

it('reuses unchanged server collections and never reuses edited local stock', async () => {
  const { download } = await import('../packages/client')
  const session = {
    user: 'rep',
    roles: ['Field Salesperson'],
    deviceId: 'browser',
    csrfToken: 'x',
    expiresAt: Date.now() + 60000,
  }
  const head = { user: 'rep', salesperson: 'Rep', route: 'North', warehouse: 'Van' }
  const message = (value: object) => new Response(JSON.stringify({ message: value }))
  const api = vi
    .fn()
    .mockResolvedValueOnce(
      message({
        ...head,
        products: [{ sku: 'one', stock: 3, name: 'One', unit: 'pc', group: 'Goods', price: 100 }],
        customers: [],
        invoices: [],
        revisions: 'a.b.c',
      }),
    )
    .mockResolvedValueOnce(message({ ...head, customers: [{ id: 'customer', name: 'Customer', address: '', phone: '', creditLimit: 0, outstanding: 0 }], revisions: 'a.d.c' }))
    .mockResolvedValueOnce(message({ ...head, route: 'South', revisions: 'a.d.c' }))
  vi.stubGlobal('fetch', api)
  const original = await download(session)
  original.products[0].stock = 0
  const refreshed = await download(session)
  expect(api.mock.calls[1][0]).toContain('revisions=a.b.c')
  expect(refreshed.products[0].stock).toBe(3)
  expect(refreshed.customers[0].id).toBe('customer')
  await expect(download(session)).rejects.toThrow(/Incomplete route/)
})

it.each([
  { products: [{ sku: 'one', stock: 3 }] },
  { products: [{ sku: 'one', stock: 3, name: 'One', unit: 'pc', group: 'Goods', price: 100 },
    { sku: 'one', stock: 4, name: 'Duplicate', unit: 'pc', group: 'Goods', price: 100 }] },
  { revisions: 'a.b' },
  { revisions: 123 },
  { revisions: 'a.b.c', products: null },
])('clears a malformed incremental route cache and requests the complete data on recovery %j', async malformed => {
  const { download } = await import('../packages/client')
  const session = { user: 'rep', roles: [], deviceId: 'test', csrfToken: 'test', expiresAt: Date.now() + 60_000 }
  const head = { user: 'rep', salesperson: 'Rep', route: 'North', warehouse: 'Van' }
  const full = { ...head, products: [{ sku: 'one', name: 'One', stock: 3, unit: 'pc', group: 'Goods', price: 100 }],
    customers: [], invoices: [], revisions: 'a.b.c' }
  const api = vi.fn()
    .mockResolvedValueOnce(Response.json({ message: full }))
    .mockResolvedValueOnce(Response.json({ message: { ...head, revisions: 'd.b.c', ...malformed } }))
    .mockResolvedValueOnce(Response.json({ message: full }))
  vi.stubGlobal('fetch', api)
  expect((await download(session)).products[0].stock).toBe(3)
  await expect(download(session)).rejects.toThrow()
  expect((await download(session)).products[0].stock).toBe(3)
  expect(api.mock.calls[2][0]).toContain('revisions=full')
})

it('does not reuse a previous revision after a standalone compatibility response or salesperson change', async () => {
  const { download } = await import('../packages/client')
  const session = { user: 'rep', roles: [], deviceId: 'test', csrfToken: 'test', expiresAt: Date.now() + 60_000 }
  const head = { user: 'rep', salesperson: 'Rep', route: 'North', warehouse: 'Van' }
  const products = [{ sku: 'one', name: 'One', stock: 3, unit: 'pc', group: 'Goods', price: 100 }]
  const full = { ...head, products, customers: [], invoices: [], revisions: 'a.b.c' }
  const api = vi.fn()
    .mockResolvedValueOnce(Response.json({ message: full }))
    .mockResolvedValueOnce(Response.json({ message: { ...head, products, customers: [], invoices: [] } }))
    .mockResolvedValueOnce(Response.json({ message: full }))
    .mockResolvedValueOnce(Response.json({ message: { ...head, salesperson: 'Another', revisions: 'a.b.c' } }))
    .mockResolvedValueOnce(Response.json({ message: full }))
  vi.stubGlobal('fetch', api)
  await download(session)
  await download(session)
  await download(session)
  expect(api.mock.calls[2][0]).toContain('revisions=full')
  await expect(download(session)).rejects.toThrow(/Incomplete route/)
  await download(session)
  expect(api.mock.calls[4][0]).toContain('revisions=full')
})

const account = { user: 'seller', roles: [], deviceId: 'web', csrfToken: 'test', expiresAt: Date.now() + 600000 }
const original = { id: 'saved' } as import('../packages/contracts').FieldEvent

it.each([
  { reference: '  ' }, { reference: 123 }, { reference: 'INV', eventId: 'another' },
  { reference: 'INV', state: 'Pending' }, { reference: 'INV', conflict: '' },
])('never accepts an ambiguous or misdirected receipt %j', async (message) => {
  const { push } = await import('../packages/client')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message })))
  await expect(push(account, original)).rejects.toThrow(/confirm/)
})

it.each([{ exc: '' }, { error: null }, { exception: false }, { exc_type: '' }])(
  'rejects conflicting error fields in receipt and backup envelopes even when falsey %j',
  async field => {
    const { push, rpc } = await import('../packages/client')
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ ...field, message: { reference: 'INV' } }))
      .mockResolvedValueOnce(Response.json({ ...field, message: { state: 'Saved' } })))
    await expect(push(account, original)).rejects.toThrow(/confirm/)
    await expect(rpc('backup_pending', account, { event: original })).rejects.toThrow(/confirm/)
  },
)

it('handles captive portals and exposes only recognised business reasons', async () => {
  const { push } = await import('../packages/client')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html>proxy</html>'))
    .mockResolvedValueOnce(Response.json({ message: { conflict: 'approval', state: 'Pending',
      reason: 'Traceback SQLite: synthetic failure' } })))
  await expect(push(account, original)).rejects.toThrow(/confirm/)
  await expect(push(account, original)).rejects.toMatchObject({ code: 409, message: expect.not.stringContaining('SQLite') })
})

it.each([['90', 90000], ['Thu, 01 Jan 1970 00:02:00 GMT', 120000]])('reads Retry-After %s', async (header, deadline) => {
  const { push } = await import('../packages/client')
  const now = vi.spyOn(Date, 'now').mockReturnValue(0)
  try {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429, headers: { 'Retry-After': header } })))
    await expect(push(account, original)).rejects.toMatchObject({ code: 429, retryAt: deadline })
  } finally { now.mockRestore() }
})

it.each([400, 417])('does not poison a pending sale on HTTP %i CSRF expiry', async status => {
  const { push } = await import('../packages/client')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ exc_type: 'CSRFTokenError', message: 'internal' }, { status })))
  await expect(push(account, original)).rejects.toMatchObject({ code: 401, message: 'Sign in again to resume sync.' })
})

it('uses server time for a dated retry deadline on a skewed device', async () => {
  const { push } = await import('../packages/client')
  const clock = vi.spyOn(Date,'now').mockReturnValue(60000)
  try {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503, headers: {
      Date: 'Fri, 02 Jan 1970 00:00:00 GMT', 'Retry-After': 'Fri, 02 Jan 1970 00:02:00 GMT',
    } })))
    await expect(push(account, original)).rejects.toMatchObject({ code: 503, retryAt: 180000 })
  } finally { clock.mockRestore() }
})
