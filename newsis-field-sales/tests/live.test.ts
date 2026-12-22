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
