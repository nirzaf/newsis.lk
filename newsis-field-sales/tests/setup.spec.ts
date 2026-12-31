import { pairPrinter, checkReceipt } from './thermal'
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
        await page.getByText('Printer · Test demo receipts').click()
        await expect(page.getByRole('button', { name: 'Print demo receipt' })).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await page.getByLabel('Assigned route').selectOption(routes[1])
        await page.getByRole('combobox', { name: 'Area' }).selectOption({ label: 'Digana' })
        await page.getByText('DAG - DIGANA Salon').click()
        await expect(page.getByText('Outstanding')).toHaveCount(0)
        await expect(
          page.getByRole('button', { name: /New transaction|Check in|Collections|Record visit/ }),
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
      await page.getByRole('button', { name: 'More', exact: true }).click()
      await page.getByRole('button', { name: /^Printer/ }).click()
      await pairPrinter(page)
      await page.getByRole('button', { name: 'Print demo receipt' }).click()
      await checkReceipt(page, 0, 80)
      await expect(page.locator('iframe')).toHaveCount(0)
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
        bankMaster: version ? ['Bank of Ceylon', 'Sampath Bank PLC'] : ['Bank of Ceylon'],
        suggestedBanks: version ? [] : ['Sampath Bank PLC'],
        canCreateBank: true,
        history: version
          ? [
              {
                version,
                by: 'Manager',
                at: '10:00',
                reason: 'Pilot terms',
                changes: { creditDays: [30, 32] },
              },
            ]
          : [],
        roles: {},
        values: {
          categories: ['Retailer', 'Other'],
          channels: [],
          towns: [],
          creditDays: version ? 32 : 30,
          chequeBanks: version ? ['Bank of Ceylon', 'Sampath Bank PLC'] : ['Bank of Ceylon'],
          approvalRoles: {},
          checkoutMethods: ['Bank', 'Cheque'],
        },
      }
    if (method === 'save_business_settings') {
      expect(route.request().postDataJSON()).toEqual({
        createBanks: ['Sampath Bank PLC'],
        changes: { creditDays: 32, chequeBanks: ['Bank of Ceylon', 'Sampath Bank PLC'] },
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
  const sections = page.getByRole('tablist', { name: 'Business settings sections' })
  const first = sections.getByRole('tab', { name: 'Customers & routes' })
  const orders = sections.getByRole('tab', { name: 'Orders & credit' })
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await expect(sections.getByRole('tab')).toHaveCount(12)
  await sections.getByRole('tab', { name: 'Printing & sharing' }).click()
  await page.getByRole('button', { name: 'Print sample invoice' }).click()
  const sample = page.locator('iframe[title="NEWSIS print preview"]')
  await expect(sample).toHaveAttribute('srcdoc', /SAMPLE - NO COMMERCIAL VALUE/)
  await first.click()
  await first.press('ArrowLeft')
  await expect(sections.getByRole('tab', { name: 'Revision history' })).toBeFocused()
  await expect(page.getByText('No revisions yet.')).toBeVisible()
  await expect(page.getByLabel('Reason for changing policy')).toBeHidden()
  await orders.click()
  await page.getByLabel('Credit period (days)').fill('32')
  await page.getByLabel('Reason for changing policy').fill('Pilot terms')
  await orders.press('ArrowRight')
  await expect(page.getByLabel('Credit period (days)')).toBeHidden()
  await expect(page.getByRole('checkbox', { name: 'Cheque', exact: true })).toBeChecked()
  await expect(page.getByLabel('Bank of Ceylon')).toBeChecked()
  await expect(page.getByLabel('Sampath Bank PLC')).not.toBeChecked()
  await page.getByLabel('Sampath Bank PLC').check()
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375)
  await page.setViewportSize({ width: 1440, height: 900 })
  await orders.click()
  await expect(page.getByLabel('Credit period (days)')).toHaveValue('32')
  await expect(page.getByLabel('Reason for changing policy')).toHaveValue('Pilot terms')
  await page.setViewportSize({ width: 375, height: 798 })
  await page.getByRole('button', { name: 'Review 2 changes' }).click()
  const review = page.getByRole('dialog', { name: 'Review changes' })
  await expect(review.getByText('30')).toBeVisible()
  await expect(review.getByText('32')).toBeVisible()
  await expect(review.getByRole('alert')).toContainText('create ERPNext Bank records for Sampath Bank PLC')
  await review.getByRole('button', { name: 'Back to editing' }).click()
  expect(version).toBe(0)
  await page.getByRole('button', { name: 'Review 2 changes' }).click()
  await review.getByRole('button', { name: /Publish 2/ }).click()
  await expect(page.getByText('Version 1', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Credit period (days)')).toHaveValue('32')
  await expect(page.getByLabel('Reason for changing policy')).toHaveValue('')
  await sections.getByRole('tab', { name: 'Revision history' }).click()
  await expect(page.getByText('Pilot terms')).toBeVisible()
  expect(version).toBe(1)
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('button', { name: 'Approval centre' }).click()
  await expect(page.getByRole('button', { name: 'Reject', exact: true })).toBeDisabled()
  await page.getByLabel('Decision notes').fill('Use approved rate')
  await page.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(page.getByText('No requests in this view.')).toBeVisible()
  expect(decision).toBe('Rejected')
})

test('business settings prevent incomplete and stale publications across tabs', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Synthetic management requests only')
  await page.setViewportSize({ width: 1366, height: 850 })
  let version = 3
  const submitted: unknown[] = []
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
        roles: { overdue: ['Manager', 'Accounts'] },
        values: {
          categories: ['Retailer', 'Local category'],
          channels: ['Export'],
          towns: [],
          orders: true,
          specialOrders: false,
          submitOrders: false,
          creditSales: true,
          defaultTransaction: 'invoice',
          splitPayments: true,
          advances: true,
          checkoutMethods: ['Bank','Cheque'],
          chequeReminderDays: 2,
          creditDays: version === 3 ? 30 : 45,
          approvalRoles: {},
          discountLimits: {},
          freeLimits: {},
          chequeDays: 120,
        },
      }
    if (method === 'save_business_settings') {
      submitted.push(route.request().postDataJSON())
      version = 4
      await route.fulfill({ status: 409, json: {} })
      return
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('fixture')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Business settings' }).click()
  const tabs = page.getByRole('tablist', { name: 'Business settings sections' })
  const tab = (name: string) => tabs.getByRole('tab', { name })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const reason = field('Reason for changing policy')
  await expect(tabs).toHaveAttribute('aria-orientation', 'vertical')
  await tab('Orders & credit').click()
  await expect(field('Default transaction type')).toHaveValue('invoice')
  await tab('Payments & cheques').click()
  await expect(field('Allow Credit Sales')).toBeChecked()
  await field('Allow Credit Sales').uncheck()
  await expect(field('Allow Credit Sales')).not.toBeChecked()
  await field('Allow Credit Sales').check()
  await tab('Customers & routes').click()
  await tab('Customers & routes').press('ArrowDown')
  await expect(tab('Duty & evidence')).toBeFocused()
  await tab('Duty & evidence').press('Home')
  await field('Customer categories').click()
  await field('Local category').uncheck()
  await expect(field('Retailer')).toBeDisabled()
  await field('Local category').check()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Review changes' })).toBeDisabled()
  await field('Sales channels').click()
  await expect(field('Export')).toBeChecked()
  await field('Wholesale').check()
  await page.getByRole('button', { name: 'Done' }).click()
  await field('Towns').click()
  await field('Search towns').fill('Kandy')
  await page.getByRole('checkbox', { name: 'Kandy Kandy', exact: true }).check()
  await field('Search towns').press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Use all towns' }).click()
  await expect(field('Towns')).toHaveText('All towns')
  await field('Towns').click()
  await field('Search towns').fill('Kandy')
  await page.getByRole('checkbox', { name: 'Kandy Kandy', exact: true }).check()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Review 2 changes' })).toBeDisabled()
  await reason.fill('Update registration rules')
  const search = field('Search settings')
  await search.fill('unknown field')
  await expect(page.getByText(/No settings found/)).toBeVisible()
  await search.fill('credit period')
  await expect(tabs.getByRole('tab')).toHaveCount(1)
  await field('Credit period (days)').fill('500')
  await expect(page.getByText(/whole number from 1 to 365/)).toBeVisible()
  await search.fill('cheques')
  await page.getByRole('button', { name: 'Review 3 changes' }).click()
  await expect(field('Credit period (days)')).toBeFocused()
  await expect(tab('Orders & credit')).toHaveAttribute('aria-selected', 'true')
  await field('Credit period (days)').fill('30')
  await tab('Approval authorities').click()
  await field('Manager').uncheck()
  await expect(field('Accounts')).toBeDisabled()
  await field('Manager').check()
  await tab('Stock & pricing').click()
  await page.getByRole('button', { name: 'Add product' }).first().click()
  await field('Product code').fill('N001')
  await field('Basis points').fill('250')
  await page.setViewportSize({ width: 320, height: 700 })
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 320)
  await page.getByRole('button', { name: 'Review 3 changes' }).click()
  await expect(page.getByRole('dialog')).toContainText('Kandy')
  await page.getByRole('button', { name: 'Publish 3 changes' }).click()
  await expect(page.getByText(/published version 4/)).toBeVisible()
  await expect(field('Product code')).toHaveValue('N001')
  await expect(reason).toHaveValue('Update registration rules')
  await expect(page.getByRole('button', { name: 'Review 3 changes' })).toBeDisabled()
  expect(submitted).toEqual([
    {
      version: 3,
      changes: { channels: ['Export', 'Wholesale'], towns: ['Kandy'], discountLimits: { N001: 250 } },
      reason: 'Update registration rules',
    },
  ])
  page.once('dialog', (d) => d.dismiss())
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(field('Product code')).toHaveValue('N001')
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByText('Version 4', { exact: true })).toBeVisible()
  await tab('Orders & credit').click()
  await expect(field('Credit period (days)')).toHaveValue('45')
  await expect(reason).toHaveValue('')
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

test('login resolves the signed Live download on every click', async ({ page }) => {
  let code = 1
  const hashes = ['invalid', '6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b', 'd4735e3a265e16eee03f59718b9b5d03019c07d8b6c51f90da3a666eec13ab35']
  await page.setViewportSize({ width: 360, height: 780 })
  await page.route('**/assets/android/latest.json', route => route.fulfill({ json: {
    package: 'lk.newsis.sales.live', versionCode: code, versionName: '2.' + code,
    sha256: hashes[code], size: 1, publishedAt: "2026-12-28T20:00:00Z",
  }}))
  await page.route('**/assets/android/*.apk', route => route.fulfill({
    contentType: 'application/vnd.android.package-archive', body: route.request().url().endsWith(hashes[code] + '.apk') ? String(code) : 'x',
  }))
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Download Android app' })
  if (process.env.VITE_FIELD_ENV !== 'production') {
    await expect(page.getByText('Training workspace')).toBeVisible()
    await expect(button).toHaveCount(0)
    return
  }
  await expect(page.getByText('Version 2.1 · Released 29 Dec 2026')).toBeVisible()
  code = 0
  await button.click()
  await expect(page.getByRole('alert')).toContainText('Could not verify')
  for (code of [1, 2]) {
    const download = page.waitForEvent('download')
    await button.click()
    const file = await download
    expect(file.suggestedFilename()).toBe('NEWSIS-Sales-Live-2.' + code + '.apk')
    expect(await file.failure()).toBeNull()
    await expect(page.getByText('Version 2.' + code + ' · Released 29 Dec 2026')).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
})

test('an open cheque picker receives approved banks without replacing the route', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Production UI with simulated ERPNext')
  await page.setViewportSize({ width: 375, height: 760 })
  let changed = false
  let downloads = 0
  const old = { banks: ['Bank A'], chequeBanks: ['Bank A'], checkoutMethods: ['Cheque'] }
  const banks = ['Bank A', 'Hatton National Bank PLC (HNB)', ...Array.from({ length: 28 }, (_, i) => 'Bank ' + i)]
  await page.route('**/api/**', async (req) => {
    const action = new URL(req.request().url()).pathname.split('.').pop()
    let message: unknown = {}
    if (action === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'test' }
    if (action === 'register') message = {
      status: 'Active', openSession: 'shift',
      bankDirectory: changed ? { bankRevision: 2, banks, chequeBanks: banks, checkoutMethods: ['Cheque'] } : undefined,
    }
    if (action === 'bootstrap') {
      downloads++
      message = {
        user: 'seller', salesperson: 'Seller', route: 'Kandy', warehouse: 'Van', invoices: [],
        products: [{ sku: '1', name: 'Shampoo', unit: 'pack', group: 'Hair', price: 100, stock: 1 }],
        customers: [{ id: '1', name: 'Sample Salon', phone: '', address: '', area: 'Kandy', creditLimit: 0, outstanding: 0 }],
        policy: {
          ...old, version: 1, orders: true, towns: [], categories: [], channels: [], outcomes: [],
          surveys: [], displays: [], competitor: false, driver: '', helper: '', qr: false,
          target: 0, share: false, recovery: false, advances: true,
        },
      }
    }
    expect.soft(action).not.toBe('push')
    await req.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('test')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Collections', exact: true }).click()
  await page.getByText('Sample Salon', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Cheque', exact: true }).click()
  const picker = page.getByRole('combobox', { name: 'Bank', exact: true })
  await expect(picker.locator('option')).toHaveCount(2)
  changed = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(picker.locator('option')).toHaveCount(31)
  await page.getByLabel('Search banks').fill('hnb')
  await picker.selectOption({ label: banks[1] })
  await expect(page.getByText(banks[1], { exact: true })).toBeVisible()
  expect(downloads).toBe(1)
})

test('mobile sync passes a blocked invoice and retries its original event on approval without a tap', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Live UI with synthetic ERP responses')
  await page.setViewportSize({ width: 360, height: 760 })
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  const pending = new Set<string>(ids)
  const attempts: { id: string }[] = []
  let approved = false
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const action = new URL(req.url()).pathname.split('.').pop()
    const body = req.postData() ? req.postDataJSON() : {}
    let message: unknown = {}
    if (action === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'test' }
    if (action === 'register') message = {
      status: 'Active', openSession: 'shift', recovery: true, pendingIds: [...pending],
      approvedIds: approved && pending.has(ids[0]) ? [ids[0]] : [],
    }
    if (action === 'bootstrap') message = {
      user: 'seller', salesperson: 'Seller', route: 'Kandy', warehouse: 'Van', invoices: [],
      products: [{ sku: '1', name: 'Shampoo', unit: 'pack', group: 'Hair', price: 100, stock: 10 }],
      customers: ids.map((id, i) => ({
        id, name: 'Outlet ' + i, phone: '', address: '', area: 'Kandy', creditLimit: 0, outstanding: 0,
      })),
    }
    if (action === 'restore_pending') message = {
      state: 'Saved',
      event: {
        id: body.eventId, deviceId: body.deviceId, sessionId: 'shift', stopId: body.eventId,
        type: 'sale', createdAt: new Date().toISOString(),
        payload: { customerId: body.eventId, cash: 100, total: 100, reference: '',
          lines: [{ sku: '1', qty: 1, price: 100, discountBps: 0, taxBps: 0 }] },
      },
    }
    if (action === 'backup_pending') message = { state: 'Saved' }
    if (action === 'push') {
      const { event } = body
      attempts.push(event)
      if (event.id === ids[0] && !approved) message = { conflict: 'review', state: 'Pending', reason: 'Stock changed.' }
      else {
        pending.delete(event.id)
        message = { reference: 'INV-' + ids.indexOf(event.id) }
      }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('test')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Online · 1 failed/ }).click()
  await expect(page.getByText('Sales Invoice · Conflict')).toBeVisible()
  await expect(page.getByText('Sales Invoice · Synced')).toBeVisible()
  await expect(page.getByText(/Stock changed.*automatically/)).toBeVisible()
  expect(attempts.map((e) => e.id)).toEqual(ids)
  approved = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('button', { name: /Online · 0 pending/ })).toBeVisible()
  await expect(page.getByText('Sales Invoice · Synced')).toHaveCount(2)
  await expect(page.getByText('Sync review needed')).toHaveCount(0)
  expect(attempts).toHaveLength(3)
  expect(attempts[2]).toEqual(attempts[0])
})

test('auto-refresh removes cancelled balances with no movement and when vehicle stock cannot refresh', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Live UI with synthetic ERP responses')
  await page.setViewportSize({ width: 360, height: 760 })
  const scope = { user: 'seller', route: 'North', warehouse: 'Van' }
  const names = ['FIRST', 'SECOND', 'KEEP']
  const invoices = [20000, 10000, 5000].map((total, i) => ({
    id: names[i], reference: names[i],
    customerId: 'shop', createdAt: new Date().toISOString(),
    total, outstanding: total, paid: 0,
    lines: [{ sku: 'X', qty: 1, price: total, discountBps: 0, taxBps: 0 }],
  }))
  let removed = 0
  let downloads = 0
  let pushes = 0
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const method = url.pathname.split('.').pop()
    let message: unknown = {}
    if (method === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'test' }
    if (method === 'register') message = {
      status: 'Active', openSession: 'shift', invoiceChanges: true, transferRevision: removed === 2 ? 'changed' : '',
    }
    if (method === 'push') pushes++
    if (method === 'bootstrap') {
      if (url.searchParams.get('invoiceChanges') === '1') {
        expect.soft(url.searchParams.get('route')).toBe(scope.route)
        message = { ...scope, cancelled: invoices.slice(0, removed).map(({ reference, customerId }) => ({ reference, customerId })) }
      } else {
        downloads++
        message = {
          ...scope, salesperson: 'Rep', invoices: invoices.slice(removed),
          customers: [{ id: 'shop', name: 'Test Outlet', phone: '', address: '', creditLimit: 0,
            outstanding: invoices.slice(removed).reduce((sum, i) => sum + i.outstanding, 0) }],
          products: [{ sku: 'X', name: 'Sample', unit: 'pc', group: 'Goods', price: 5000, stock: removed === 2 ? 11 : 10 }],
        }
      }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('test')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Collections', exact: true }).click()
  await page.getByText('Test Outlet', { exact: true }).first().click()
  const due = page.locator('.nf-row').filter({ hasText: 'ERP outstanding' })
  const resume = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(due).toContainText('350.00')
  await page.getByLabel('Allocate to FIRST').fill('100')
  await expect(page.locator('button.nf-status')).toContainText('Online')
  removed = 1
  await resume()
  await expect(page.getByLabel('Allocate to FIRST')).toHaveCount(0)
  await expect(due).toContainText('150.00')
  await page.getByRole('button', { name: 'Clear allocation' }).click()
  expect(downloads).toBe(1)
  await expect(page.locator('button.nf-status')).toContainText('Online')
  removed = 2
  await resume()
  await expect(page.getByText(/Vehicle stock changed for X/)).toBeVisible()
  await expect(due).toContainText('50.00')
  await expect(page.getByLabel('Allocate to SECOND')).toHaveCount(0)
  await expect(page.getByLabel('Allocate to KEEP')).toBeVisible()
  expect(pushes).toBe(0)
})

test('a second collection committed during a busy upload is posted automatically without waiting for the timer', async ({ page, context }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Live UI against synthetic ERP responses only')
  await page.setViewportSize({ width: 360, height: 760 })
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 7.29, longitude: 80.63, accuracy: 5 })
  const now = new Date()
  const customers = ['a', 'b'].map(id => ({ id, name: 'Outlet ' + id, phone: '', address: '',
    creditLimit: 0, outstanding: 10000 }))
  const invoices = customers.map(c => ({
    id: 'INV-' + c.id, reference: 'INV-' + c.id, customerId: c.id, createdAt: now.toISOString(),
    total: 10000, outstanding: 10000, paid: 0, lines: [{ sku: 'X', qty: 1, price: 10000, taxBps: 0, discountBps: 0 }],
  }))
  type Upload = { id: string; payload: { customerId: string } }
  const uploads: Upload[] = []
  let releaseFirst!: () => void
  const first = new Promise<void>(resolve => { releaseFirst = resolve })
  await page.route('**/api/**', async route => {
    const method = new URL(route.request().url()).pathname.split('.').pop()
    let message: unknown = {}
    if (method === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'fixture' }
    if (method === 'register') message = { status: 'Active', openSession: 'shift' }
    if (method === 'bootstrap') message = {
      user: 'seller', salesperson: 'Seller', route: 'North', warehouse: 'Van',
      products: [{ sku: 'X', name: 'Sample', unit: 'pc', group: 'Goods', price: 10000, stock: 10 }],
      customers, invoices,
    }
    if (method === 'push') {
      const { event } = route.request().postDataJSON()
      uploads.push(event)
      if (uploads.length === 1) await first
      message = { eventId: event.id, reference: 'PAY-' + event.payload.customerId }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('button.nf-status')).toContainText('0 pending')
  page.on('dialog', dialog => dialog.accept())
  const collect = async (name: string) => {
    await page.getByRole('button', { name: 'Collections', exact: true }).click()
    await page.getByText(name, { exact: true }).first().click()
    await page.getByLabel('Amount received').fill('25')
    await page.getByRole('button', { name: 'Record payment' }).click()
    await expect(page.getByRole('heading', { name: 'Payment receipt' })).toBeVisible()
  }
  try {
    await collect('Outlet a')
    await expect.poll(() => uploads.length).toBe(1)
    await collect('Outlet b')
    expect(uploads).toHaveLength(1)
    expect(uploads[0].payload.customerId).toBe('a')
  } finally {
    releaseFirst()
  }
  await expect.poll(() => uploads.length, { timeout: 5000 }).toBe(2)
  expect(uploads[1].payload.customerId).toBe('b')
  expect(new Set(uploads.map(event => event.id)).size).toBe(2)
  await expect(page.locator('button.nf-status')).toContainText('0 pending')
})

test('a malformed incremental route response retains the old balance and automatically retries a full download', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Live UI against synthetic ERP responses only')
  await page.setViewportSize({ width: 360, height: 760 })
  const now = new Date()
  await page.clock.install({ time: now })
  const product = { sku: 'X', name: 'Sample', unit: 'pc', group: 'Goods', price: 10000, stock: 10 }
  const scope = { user: 'seller', salesperson: 'Seller', route: 'North', warehouse: 'Van' }
  const customer = { id: 'shop', name: 'Test Outlet', phone: '', address: '', creditLimit: 0, outstanding: 10000 }
  const invoice = { id: 'INV-1', reference: 'INV-1', customerId: 'shop', createdAt: now.toISOString(),
    total: 10000, outstanding: 10000, paid: 0, lines: [{ sku: 'X', qty: 1, price: 10000, discountBps: 0, taxBps: 0 }] }
  const requests: string[] = []
  let pushes = 0
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    const method = url.pathname.split('.').pop()
    let message: unknown = {}
    if (method === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'fixture' }
    if (method === 'register') message = { status: 'Active', openSession: 'shift' }
    if (method === 'push') pushes++
    if (method === 'bootstrap') {
      requests.push(url.searchParams.get('revisions') ?? '')
      if (requests.length === 1) message = { ...scope, products: [product], customers: [customer],
        invoices: [invoice], revisions: 'a.b.c' }
      else if (requests.length === 2) message = { ...scope, products: [product, product], revisions: 'd.b.c' }
      else message = { ...scope, products: [product], customers: [{ ...customer, outstanding: 5000 }],
        invoices: [{ ...invoice, outstanding: 5000 }], revisions: 'a.e.f' }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Collections', exact: true }).click()
  await page.getByText('Test Outlet', { exact: true }).first().click()
  const due = page.locator('.nf-row').filter({ hasText: 'ERP outstanding' })
  await expect(due).toContainText('100.00')
  await page.clock.fastForward(65_000)
  await expect(page.getByText('Duplicate SKU in allocation')).toBeVisible()
  await expect(due).toContainText('100.00')
  expect(requests).toEqual(['full', 'a.b.c'])
  // The automatic route retry's existing failure backoff applies. No manual click.
  await page.clock.fastForward(125_000)
  await expect(due).toContainText('50.00')
  await expect(page.getByText('Duplicate SKU in allocation')).toHaveCount(0)
  expect(requests).toEqual(['full', 'a.b.c', 'full'])
  expect(pushes).toBe(0)
})

test('a settled online shift automatically displays approved market returns and outstanding balances', async ({ page }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Live UI with synthetic ERP responses')
  await page.setViewportSize({ width: 360, height: 760 })
  const now = new Date()
  await page.clock.install({ time: now })
  const storedInvoice = {
    id: 'INV-1', reference: 'INV-1', customerId: 'shop', createdAt: now.toISOString(),
    total: 35000, paid: 0, lines: [{ sku: 'X', qty: 1, price: 35000, discountBps: 0, taxBps: 0 }],
  }
  let approved = false
  let downloads = 0
  let pushes = 0
  await page.route('**/api/**', async route => {
    const method = new URL(route.request().url()).pathname.split('.').pop()
    let message: unknown = {}
    if (method === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'fixture' }
    if (method === 'register') message = { status: 'Active', openSession: 'shift', transferRevision: '' }
    if (method === 'push') pushes++
    if (method === 'bootstrap') {
      downloads++
      const outstanding = approved ? 15000 : 35000
      message = {
        user: 'seller', salesperson: 'Seller', route: 'North', warehouse: 'Van',
        products: [{ sku: 'X', name: 'Sample', unit: 'pc', group: 'Goods', price: 35000, stock: 10 }],
        customers: [{ id: 'shop', name: 'Test Outlet', phone: '', address: '', creditLimit: 0, outstanding }],
        invoices: [{ ...storedInvoice, outstanding }],
        policy: {
          orders: false, towns: [], categories: [], channels: [], banks: [], outcomes: [], surveys: [], displays: [],
          competitor: false, driver: '', helper: '', qr: false, target: 0, share: false,
          returnHistory: [{
            id: 'RETURN-1', at: now.toISOString(), status: approved ? 'Approved' : 'Pending',
            customerId: 'shop', invoiceId: 'INV-1', note: approved ? 'CN-1' : '', category: 'Damage',
            warehouse: 'Quarantine', items: [{ sku: 'X', qty: 1, freeIssue: false }],
          }],
          pendingReturns: approved ? [] : [{ id: 'RETURN-1', customerId: 'shop', invoiceId: 'INV-1', sku: 'X', qty: 1, freeIssue: false }],
        },
      }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('button.nf-status')).toContainText('0 pending')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: /Invoices & returns/ }).click()
  await page.getByRole('button', { name: /Test Outlet.*INV-1/ }).click()
  const outstanding = page.locator('.nf-row').filter({ hasText: 'Outstanding' })
  await expect(outstanding).toContainText('350.00')
  await expect(page.getByText('Pending approval · RETURN-1')).toBeVisible()
  await expect(page.getByText(/Pending inspection · X/)).toBeVisible()
  const originalDownloads = downloads
  approved = true
  // No manual sync or page navigation. A normal foreground poll observes
  // the aged snapshot and downloads the authorised ERP decision.
  await page.clock.fastForward(65_000)
  await expect(page.getByText('Submitted · CN-1')).toBeVisible()
  await expect(outstanding).toContainText('150.00')
  await expect(page.getByText(/Pending inspection · X/)).toHaveCount(0)
  expect(downloads).toBe(originalDownloads + 1)
  await page.getByRole('button', { name: 'Collect payment' }).click()
  await expect(page.locator('.nf-row').filter({ hasText: 'ERP outstanding' })).toContainText('150.00')
  await page.locator('button.nf-status').click()
  await expect(page.getByRole('button', { name: 'Sync & retry' })).toBeEnabled()
  expect(pushes).toBe(0)
})

test('encrypted browser outbox survives a reload, Retry-After and two tabs without an early or duplicate receipt', async ({ page, context }) => {
  test.skip(process.env.VITE_FIELD_ENV !== 'production', 'Live UI with local synthetic responses')
  const id = crypto.randomUUID()
  const bodies: unknown[] = []
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.name))
  await page.setViewportSize({ width: 360, height: 760 })
  const now = new Date()
  await page.clock.install({ time: now })
  await context.route('**/api/**', async route => {
    const request = route.request()
    const method = new URL(request.url()).pathname.split('.').pop()
    const body = request.postData() ? request.postDataJSON() : {}
    let message: unknown = {}
    if (method === 'session') message = { user: 'seller', roles: ['Field Salesperson'], csrfToken: 'fixture' }
    if (method === 'register') message = { status: 'Active', recovery: true,
      pendingIds: bodies.length < 2 ? [id] : [], openSession: 'shift' }
    if (method === 'bootstrap') message = {
      user: 'seller', salesperson: 'Seller', route: 'North', warehouse: 'Van', invoices: [],
      products: [{ sku: '1', name: 'Sample', unit: 'pack', group: 'Hair', price: 100, stock: 10 }],
      customers: [{ id: 'shop', name: 'Outlet', phone: '', address: '', creditLimit: 0, outstanding: 0 }],
    }
    if (method === 'restore_pending') message = {
      state: 'Saved',
      event: { id, deviceId: body.deviceId, sessionId: 'shift', stopId: id, type: 'sale',
        createdAt: now.toISOString(), payload: { customerId: 'shop', cash: 100, total: 100, reference: '',
          lines: [{ sku: '1', qty: 1, price: 100, discountBps: 0, taxBps: 0 }] } },
    }
    if (method === 'backup_pending') message = { state: 'Saved' }
    if (method === 'push') {
      bodies.push(body.event)
      if (bodies.length === 1)
        return route.fulfill({ status: 429, headers: { 'Retry-After': '120' }, body: '<html>private proxy error</html>' })
      message = { eventId: id, reference: 'INV-RECOVERED' }
    }
    await route.fulfill({ json: { message } })
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('test')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Online · 1 pending/ }).click()
  await expect(page.getByText(/Next retry when online/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sync & retry' })).toBeDisabled()
  await expect(page.getByText(/private proxy/)).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: /Online · 1 pending/ }).click()
  await expect(page.getByText(/Next retry when online/)).toBeVisible()
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('button', { name: /Online · 1 pending/ })).toBeVisible()
  expect(bodies).toHaveLength(1)
  await page.clock.fastForward(125000)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Sales Invoice · Synced')).toBeVisible()
  await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(other.getByRole('button', { name: /Online · 0 pending/ })).toBeVisible({ timeout: 20000 })
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toEqual(bodies[0])
  await expect(page.getByText(/Next retry when online/)).toHaveCount(0)
  await expect(page.getByText(/Last attempt/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
