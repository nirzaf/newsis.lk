import { expect, test } from '@playwright/test'

test('live manager loads permitted choices and confirms exact ERPNext mappings', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Production UI with synthetic requests only')
  const records: Record<string, unknown>[] = []
  const values = {
    cash_account: 'Cash',
    bank_account: '',
    damaged: 'Quarantine',
    territory: 'West',
    customer_group: 'Retail',
  }
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    expect(req.headers()['x-newsis-workspace']).toBe('production')
    const action = req.url().split('.').pop()
    let message: unknown = {}
    if (action === 'session') message = { user: 'manager', roles: ['Field Sales Manager'], csrfToken: 'test' }
    if (action === 'dashboard')
      message = {
        asOf: new Date().toISOString(),
        transactions: [],
        routes: [],
        visits: [],
        sessions: [],
        devices: [],
      }
    if (action === 'setup_options')
      message = {
        values,
        choices: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v ? [v] : []])),
        revision: 'v1',
        company: 'Test company',
        priceList: 'RETAIL',
        posting: false,
        discount: 0,
        free: false,
        vehicles: ['Vehicle'],
        routes: ['South'],
        customers: [],
        sellers: { Rep: { user: 'test', employee: 'E1' } },
      }
    if (action === 'save_setup' || action === 'assign_route') {
      expect(req.headers()['x-frappe-csrf-token']).toBe('test')
      records.push(req.postDataJSON())
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await expect(page.getByText('Try a sample route')).toHaveCount(0)
  await page.locator('[name=username]').fill('manager')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('Sales settings and route assignments').click()
  await page.getByLabel('Maximum discount (%)').fill('1.25')
  await expect(page.getByText(/Setup incomplete/)).toBeVisible()
  await expect(page.locator('select[name=bank_account]')).toHaveValue('')
  page.on('dialog', (d) => d.accept())
  await page.getByText('Save sales settings').click()
  await expect(page.getByText('Sales settings saved.')).toBeVisible()
  expect(records[0]).toEqual({ values, revision: 'v1', discount: 125, free: 0 })
  await page.locator('select[name=seller]').selectOption('Rep')
  await page.getByLabel('Vehicle warehouse').selectOption('Vehicle')
  await page.locator('select[name=route]').selectOption('South')
  await page.getByRole('button', { name: 'Assign route' }).click()
  await expect(page.getByText(/Route assigned/)).toBeVisible()
  expect(records[1]).toEqual({ seller: 'Rep', vehicle: 'Vehicle', route: 'South', create: 0, customers: [] })
})
