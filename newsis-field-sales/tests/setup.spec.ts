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
        routes: ['South', 'North'],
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
  await page.getByRole('button', { name: 'Sales settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sales settings and route assignments' })).toBeVisible()
  await page.getByLabel('Maximum discount (%)').fill('1.25')
  await page.getByRole('button', { name: 'Sales activity', exact: true }).click()
  await expect(page.getByLabel('Maximum discount (%)')).toBeHidden()
  await page.getByRole('button', { name: 'Sales settings', exact: true }).click()
  await expect(page.getByLabel('Maximum discount (%)')).toHaveValue('1.25')
  await expect(page.getByText(/Setup incomplete/)).toBeVisible()
  await expect(page.locator('select[name=bank_account]')).toHaveValue('')
  page.on('dialog', (d) => d.accept())
  await page.getByText('Save sales settings').click()
  await expect(page.getByText('Sales settings saved.')).toBeVisible()
  expect(records[0]).toEqual({ values, revision: 'v1', discount: 125, free: 0 })
  await page.locator('select[name=seller]').selectOption('Rep')
  await page.getByLabel('Vehicle warehouse').selectOption('Vehicle')
  await page.locator('select[name=route]').selectOption('South')
  await page.getByRole('checkbox', { name: 'North' }).check()
  await page.getByRole('button', { name: 'Assign route' }).click()
  await expect(page.getByText(/Route assigned/)).toBeVisible()
  expect(records[1]).toEqual({
    seller: 'Rep',
    vehicle: 'Vehicle',
    route: 'South',
    additional: ['North'],
    create: 0,
    customers: [],
  })
})

for (const state of ['locked', 'enabled', 'manager']) {
  test('production management actions · ' + state, async ({ page }) => {
    test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Mocked live role controls')
    const admin = state !== 'manager'
    const roles = ['Field Sales Manager']
    if (admin) roles.push('Field Accounts Officer', 'Field Warehouse Officer')
    await page.route('**/api/**', async (route) => {
      const action = route.request().url().split('.').pop()
      if (action?.startsWith('collection_desk')) {
        await route.fulfill({
          json: {
            message: action.includes('holds=1')
              ? { holds: [], more: false }
              : { advances: [], rows: [], reminders: [], more: false },
          },
        })
        return
      }
      const message =
        action === 'session'
          ? { user: admin ? 'Administrator' : 'manager', roles, csrfToken: 'fixture' }
          : {
              asOf: new Date().toISOString(),
              postingEnabled: state !== 'locked',
              routes: [],
              transactions: [],
              visits: [],
              sessions: [],
              devices: [],
              stock: [{ warehouse: 'Van', sku: 'N001', stock: 4 }],
              collections: [{ id: 'C1', method: 'Bank', status: 'Received' }],
              settlements: [{ sessionId: 'S1', status: 'Review', variance: { N001: 1 } }],
            }
      await route.fulfill({ json: { message } })
    })
    await page.goto('/')
    await page.locator('[name=username]').fill('fixture')
    await page.locator('[name=password]').fill('fixture')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('button', { name: 'Sales settings', exact: true })).toBeVisible()
    for (const [tab, button] of [
      ['Van stock', 'Transfer stock'],
      ['Collections', 'Cleared'],
      ['Settlements', 'Approve correction'],
    ]) {
      await page.getByRole('button', { name: tab, exact: true }).click()
      await page.locator('summary').filter({ hasText: 'Review' }).first().click()
      const control = page.getByRole('button', { name: button, exact: true })
      if (!admin) await expect(control).toHaveCount(0)
      else if (state === 'locked') await expect(control).toBeDisabled()
      else await expect(control).toBeEnabled()
    }
  })
}

for (const readOnly of [true, false])
  test(
    readOnly
      ? 'approved seller browses routes and products during a posting freeze'
      : 'salesperson downloads a second assigned route before check-in',
    async ({ page }) => {
      test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Production UI with simulated ERPNext')
      const routes = ['DAG - KANDY', 'DAG - DIGANA']
      await page.route('**/api/**', async (request) => {
        const url = new URL(request.request().url())
        const action = url.pathname.split('.').pop()
        expect.soft(action).not.toBe('push')
        if (action === 'bootstrap') expect.soft(url.searchParams.get('browse')).toBe('1')
        const route = url.searchParams.get('route') || routes[0]
        const message =
          action === 'session'
            ? { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'test' }
            : action === 'register'
              ? { status: 'Active', readOnly }
              : action === 'bootstrap'
                ? {
                    readOnly,
                    user: 'seller',
                    salesperson: 'Seller',
                    routes,
                    route,
                    warehouse: 'Van',
                    invoices: [],
                    products: [
                      { sku: '1', name: 'Shampoo', unit: 'pack', group: 'Hair', price: 100, stock: 1 },
                    ],
                    customers: [
                      {
                        id: route,
                        name: route + ' Salon',
                        phone: '',
                        address: '',
                        area: route === routes[0] ? 'Kandy' : 'Digana',
                        creditLimit: 0,
                        outstanding: 0,
                      },
                    ],
                  }
                : {}
        await request.fulfill({ json: { message } })
      })
      await page.goto('/')
      await page.locator('[name=username]').fill('seller')
      await page.locator('[name=password]').fill('test')
      await page.getByRole('button', { name: 'Sign in' }).click()
      if (readOnly) {
        await page.setViewportSize({ width: 360, height: 760 })
        await expect(page.getByText(/Browse only/)).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await page.getByLabel('Assigned route').selectOption(routes[1])
        await page.getByRole('combobox', { name: 'Area' }).selectOption({ label: 'Digana' })
        await page.getByText('DAG - DIGANA Salon').click()
        await expect(page.getByText('Outstanding')).toHaveCount(0)
        await expect(
          page.getByRole('button', { name: /New sale|Check in|Collections|Record visit/ }),
        ).toHaveCount(0)
        await page.context().setOffline(true)
        await page.getByRole('button', { name: 'Products', exact: true }).click()
        await expect(page.getByText('Shampoo')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0)
        return
      }
      await page.getByRole('button', { name: 'Check in', exact: true }).click()
      const picker = page.getByRole('combobox', { name: /Today's route/ })
      await expect(picker).toHaveValue('')
      await picker.selectOption(routes[1])
      await expect(picker).toHaveValue(routes[1])
      await expect(page.getByText(/DAG - DIGANA · 1 customer loaded/)).toBeVisible()
      await page.getByRole('button', { name: 'Customers', exact: true }).click()
      const area = page.getByRole('combobox', { name: 'Area' })
      await expect(area.locator('option')).toHaveText(['All areas', 'Digana'])
    },
  )

test('live portal has a standalone Android install manifest and decodable app icons', async ({ page }) => {
  await page.goto('/')
  const link = page.locator('head link[rel="manifest"]')
  if (process.env.VITE_FIELD_ENV !== 'production') {
    await expect(link).toHaveCount(0)
    return
  }
  await expect(link).toHaveCount(1)
  const response = await page.request.get(await link.evaluate((el: HTMLLinkElement) => el.href))
  expect(response.ok()).toBe(true)
  expect(response.headers()['content-type']).toContain('application/json')
  const manifest = await response.json()
  expect(manifest).toMatchObject({
    name: 'NEWSIS Field Sales',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
  })
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((i: { sizes: string }) => i.sizes === size + 'x' + size)
    expect(icon.type).toBe('image/png')
    expect(
      await page.evaluate(async (src) => {
        const image = new Image()
        image.src = src
        await image.decode()
        return [image.naturalWidth, image.naturalHeight]
      }, icon.src),
    ).toEqual([size, size])
  }
})

test('manager publishes a version and independently reviews a request', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Mocked manager session')
  await page.setViewportSize({ width: 375, height: 798 })
  let version = 0,
    decision = ''
  page.on('dialog', (d) => d.accept())
  page.on('pageerror', (e) => expect.soft(e.message).toBe(''))
  await page.route('**/api/**', async (route) => {
    const method = route.request().url().split('.').pop()
    let message: unknown = {}
    if (method === 'session')
      message = { user: 'manager', roles: ['Field Sales Manager'], csrfToken: 'fixture' }
    if (method === 'dashboard')
      message = {
        asOf: new Date().toISOString(),
        postingEnabled: true,
        routes: [],
        transactions: [],
        sessions: [],
        visits: [],
        devices: [],
      }
    if (method === 'business_settings')
      message = {
        version,
        history: [],
        roles: {},
        values: { creditDays: version ? 32 : 30, approvalRoles: {}, checkoutMethods: ['Bank', 'Cheque'] },
      }
    if (method === 'save_business_settings') {
      expect(route.request().postDataJSON()).toEqual({
        changes: { creditDays: 32 },
        version: 0,
        reason: 'Pilot terms',
      })
      message = { version: ++version }
    }
    if (method === 'approval_inbox')
      message = {
        more: false,
        rows: decision
          ? []
          : [
              {
                id: 'R1',
                kind: 'discount',
                requester: 'rep',
                reason: 'Introductory price',
                roles: ['Field Sales Manager'],
                history: [],
                state: 'Pending',
                subject: 'Outlet',
                canDecide: true,
              },
            ],
      }
    if (method === 'decide_request') {
      expect(route.request().postDataJSON()).toEqual({
        decision: 'Rejected',
        reason: 'Use approved rate',
        id: 'R1',
      })
      decision = 'Rejected'
      message = { state: decision }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('fixture')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('button', { name: 'Business settings' }).click()
  await page.getByText('Orders & credit', { exact: true }).click()
  await page.getByLabel('Credit period (days)').fill('32')
  await page.getByLabel('Reason for changing policy').fill('Pilot terms')
  await page.getByRole('button', { name: /Publish 1/ }).click()
  await expect(page.getByText(/Version 1 ·/)).toBeVisible()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('button', { name: 'Approval centre' }).click()
  await expect(page.getByRole('button', { name: 'Reject', exact: true })).toBeDisabled()
  await page.getByLabel('Decision notes').fill('Use approved rate')
  await page.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(page.getByText('No requests in this view.')).toBeVisible()
  expect(decision).toBe('Rejected')
})

test('device approval explains missing assignments and links to sales setup', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Production UI with synthetic requests only')
  page.on('pageerror', (error) => expect.soft(error.message).toBe(''))
  const choices = { cash_account: [], bank_account: [], damaged: [], territory: [], customer_group: [] }
  let assignments: { user: string; route: string; warehouse: string | null }[] = []
  let changes = 0
  await page.route('**/api/**', async (route) => {
    const method = route.request().url().split('.').pop()
    if (method === 'device_status') {
      changes++
      return route.fulfill({ status: 404, json: {} })
    }
    const message = method === 'session'
      ? { roles: ['Field Sales Manager'], user: 'manager', csrfToken: 'fixture' }
      : method === 'dashboard'
        ? { asOf: new Date().toISOString(), routes: assignments, transactions: [], visits: [], sessions: [],
            devices: [{ user: 'rep', deviceId: 'sample', status: 'Pending' }] }
        : method === 'setup_options'
          ? { sellers: {}, company: 'Training', discount: 0, free: false, choices, values: {}, routes: [], vehicles: [], customers: [] }
          : {}
    return route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('mock')
  await page.locator('[name=password]').fill('fixture')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Sign in')
  await click('Devices')
  const dialog = page.getByRole('dialog')
  await click('Setup required')
  await expect(dialog).toContainText('No active route is assigned')
  await expect(dialog.getByRole('button', { name: 'Approve device' })).toHaveCount(0)
  await click('Open sales settings')
  await expect(page.getByRole('tab', { name: 'Sales settings', selected: true })).toBeVisible()
  await expect(page.locator('section.sales-setup')).toBeVisible()
  await expect(page.getByLabel('Cash account')).toBeVisible()
  assignments = [{ user: 'rep', route: 'North', warehouse: null }]
  await page.reload()
  await click('Devices')
  await click('Setup required')
  await expect(dialog).toContainText('No vehicle is assigned')
  expect(changes).toBe(0)
  assignments[0].warehouse = 'Van'
  await page.reload()
  await click('Devices')
  await click('Approve')
  await click('Approve device')
  await expect(dialog.getByRole('alert')).toContainText('Device or assignment not found')
  expect(changes).toBe(1)
})
