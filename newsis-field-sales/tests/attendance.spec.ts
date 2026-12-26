import { test, expect } from '@playwright/test'
test('manager opens attendance on demand and closes private evidence', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 })
  let requests = 0
  await page.route('**/api/**', async (route) => {
    const method = route.request().url().split('.').pop()
    const data = {
      asOf: new Date().toISOString(),
      transactions: [],
      visits: [],
      sessions: [
        {
          id: 'fixture',
          user: 'Seller',
          route: 'Route',
          warehouse: 'Van',
          startedAt: '2026-11-01T03:00:00Z',
          endedAt: '2026-11-01T11:03:00Z',
          status: 'Closed',
        },
      ],
    }
    let message: unknown = {}
    if (method === 'session')
      message = { user: 'tester', roles: ['Field Sales Manager'], csrfToken: 'fixture' }
    if (method === 'dashboard') message = data
    if (method === 'attendance') {
      requests++
      expect(route.request().postDataJSON()).toEqual({ sessionId: 'fixture' })
      message = {
        checkin: {
          photo: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
          location: [7, 80],
        },
        checkout: { photo: null, location: [8, 81] },
      }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('tester')
  await page.locator('[name=password]').fill('fixture')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Sign in')
  await page.getByRole('tab', { name: 'Attendance' }).click()
  await expect(page.getByRole('cell', { name: '8h 3m' })).toBeVisible()
  expect(requests).toBe(0)
  await click('View attendance')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('No selfie attached')).toBeVisible()
  await expect(dialog.getByRole('link')).toHaveCount(2)
  await click('Enlarge Check-in')
  await expect(dialog.getByRole('img')).toBeVisible()
  await click('Close attendance')
  await expect(page.locator('.shift-view img')).toHaveCount(0)
  expect(requests).toBe(1)
})
test('shift requires a selfie and captures GPS at the same time', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Try a sample route').click()
  await page.getByRole('button', { name: 'Check in', exact: true }).click()
  await page.getByRole('checkbox').check()
  const submit = page.getByText('Confirm check-in')
  await expect(submit).toBeDisabled()
  await expect(page.getByText(/Still needed/)).toContainText('selfie')
  await page.getByRole('button',{name:/Demo · Take a selfie/}).click()
  await expect(page.getByText(/GPS captured/)).toBeVisible()
  await submit.click()
  await expect(page.getByText('On duty')).toBeVisible()
})
