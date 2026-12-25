import { expect, test } from '@playwright/test'

test('manager refresh verifies the session, survives hour 11 and expires at hour 12', async ({ page }) => {
  const start = Date.UTC(2026, 0, 1)
  const hour = 3600000
  await page.clock.setFixedTime(start)
  let logins = 0,
    checks = 0,
    logouts = 0
  let failure = 0
  await page.route('**/api/**', async (route) => {
    const path = route.request().url()
    if (path.endsWith('/login')) logins++
    if (path.endsWith('/logout')) logouts++
    if (path.endsWith('.session')) {
      checks++
      if (failure) return route.fulfill({ status: failure, json: {} })
      return route.fulfill({
        json: { message: { user: 'tester', roles: ['Field Sales Manager'], csrfToken: 'fixture' } },
      })
    }
    await route.fulfill({
      json: {
        message: { asOf: new Date().toISOString(), transactions: [], sessions: [], visits: [], devices: [] },
      },
    })
  })
  await page.goto('/')
  const login = async () => {
    await page.locator('[name=username]').fill('tester')
    await page.locator('[name=password]').fill('fixture')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Field overview')).toBeVisible()
  }
  await login()
  await page.reload()
  await expect(page.getByText('Field overview')).toBeVisible()
  expect([logins, checks]).toEqual([1, 2])
  await page.clock.setFixedTime(start + 11 * hour)
  failure = 503
  await page.reload()
  await expect(page.getByText('Welcome back')).toBeVisible()
  failure = 0
  await page.reload()
  await expect(page.getByText('Field overview')).toBeVisible()
  await page.clock.setFixedTime(start + 12 * hour)
  await page.reload()
  await expect(page.getByText('Welcome back')).toBeVisible()
  expect(checks).toBe(4)
  await login()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect.poll(() => logouts).toBe(1)
  await page.reload()
  await expect(page.getByText('Welcome back')).toBeVisible()
  expect(checks).toBe(5)
  await login()
  failure = 403
  await page.reload()
  await expect(page.getByText('Welcome back')).toBeVisible()
  expect(logins).toBe(3)
})

test('a salesperson whose device was revoked cannot reopen a route', async ({ page }) => {
  let checks = 0
  await page.route('**/api/**', async (route) => {
    const path = route.request().url()
    if (path.endsWith('.register')) checks++
    const message = path.endsWith('.session')
      ? { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'fixture' }
      : path.endsWith('.register')
        ? { status: 'Revoked' }
        : {}
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await expect(page.getByText('Welcome back')).toBeVisible()
  const key = process.env.VITE_FIELD_ENV === 'production' ? 'newsis-live-device' : 'newsis-device'
  await page.evaluate((deviceKey) => localStorage.setItem(deviceKey, 'fixture'), key)
  await page.reload()
  await expect(page.getByText(/Device revoked/)).toBeVisible()
  expect(checks).toBe(1)
  await page.reload()
  await expect(page.getByText('Welcome back')).toBeVisible()
  expect(checks).toBe(1)
})

test('a login response takes precedence over the browser connectivity hint', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }))
  let status = 401
  await page.route('**/api/**', async (route) => {
    const url = route.request().url()
    if (url.endsWith('/login') && !status) return route.abort('internetdisconnected')
    if (url.endsWith('/login') && status !== 200) return route.fulfill({ status, json: {} })
    const message = url.endsWith('.session')
      ? { user: 'mock', roles: ['Field Salesperson'], csrfToken: 'fixture' }
      : url.endsWith('.register')
        ? { status: 'Pending' }
        : {}
    return route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('mock')
  await page.locator('[name=password]').fill('fixture')
  for (const [code, text] of [
    [401, 'Incorrect username or password'],
    [403, 'Sign-in denied'],
    [429, 'Too many attempts'],
    [503, 'Sign-in service unavailable'],
    [0, 'Connect to the internet'],
    [200, 'Device approval requested'],
  ] as const) {
    status = code
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText(text)
  }
})
