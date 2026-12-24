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
  await page.evaluate(() => localStorage.setItem('newsis-device', 'fixture'))
  await page.reload()
  await expect(page.getByText(/Device revoked/)).toBeVisible()
  expect(checks).toBe(1)
  await page.reload()
  await expect(page.getByText('Welcome back')).toBeVisible()
  expect(checks).toBe(1)
})
