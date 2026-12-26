import { expect, test } from '@playwright/test'

test('management workspace shares navigation, retains record details and fits a small phone', async ({
  page,
}) => {
  const now = new Date().toISOString()
  const transactions = Array.from({ length: 16 }, (_, i) => ({
    id: 'technical-id-' + i,
    reference: 'INV-' + i,
    customerId: 'Shop ' + i,
    amount: 10000 + i,
    user: 'Test seller',
    type: 'sale',
    createdAt: now,
    status: 'Synced',
  }))
  await page.route('**/api/**', (route) => {
    const method = route.request().url().split('.').pop()
    const message =
      method === 'session'
        ? { user: 'manager', roles: ['System Manager'], csrfToken: 'fixture' }
        : { asOf: now, transactions, routes: [], sessions: [], visits: [], devices: [], incidents: [] }
    return route.fulfill({ json: { message } })
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.locator('[name=username]').fill('manager')
  await page.locator('[name=password]').fill('fixture')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  await button('Sign in').click()
  await button('Collapse sidebar').click()
  await expect(button('Expand sidebar')).toHaveAttribute('aria-expanded', 'false')
  await button('Devices').click()
  await tab('Devices').press('ArrowRight')
  await expect(tab('Sync issues')).toBeFocused()
  await expect(button('Sync issues')).toHaveAttribute('aria-current', 'page')
  await button('Expand sidebar').click()
  await button('Sales activity').click()
  await button('Next page').click()
  await expect(page.getByText('INV-15', { exact: true })).toBeVisible()
  const search = page.getByLabel('Filter records')
  await search.fill('missing')
  await button('Clear search').click()
  await search.fill('technical-id-15')
  const row = page.locator('tbody tr')
  await expect(row).toHaveCount(1)
  await expect(row.getByText(/technical-id-15/)).toBeHidden()
  await row.getByText('Review').click()
  await expect(row.getByText(/technical-id-15/)).toBeVisible()
  await page.setViewportSize({ width: 320, height: 720 })
  await expect(page.getByLabel('Sort records by')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await button('Open navigation').click()
  await page.keyboard.press('Escape')
  await expect(button('Open navigation')).toBeFocused()
  await button('Open navigation').click()
  await button('Attendance').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(tab('Attendance')).toHaveAttribute('aria-selected', 'true')
  await expect(search).toHaveValue('')
})
