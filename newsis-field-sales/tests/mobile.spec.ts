import { pairPrinter, checkReceipt } from './thermal'
import { test, expect, type Page } from '@playwright/test'

// Sample route activity must never reach the live ERPNext integration.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    await route.abort()
    expect.soft(false, 'Unexpected API request in the sample route').toBe(true)
  })
  page.on('pageerror', () => expect.soft(false, 'Uncaught browser exception').toBe(true))
  page.on('response', (response) =>
    expect.soft(response.status(), 'Sample route HTTP status').toBeLessThan(400),
  )
})

const button = (page: Page, name: RegExp) => page.getByRole('button', { name })
const demo = async (page: Page) => {
  await page.goto('/')
  await button(page, /Try a sample route/).click()
  await expect(page.getByText(/Demo · Field sales/)).toBeVisible()
}
const attendance = async (page: Page, closing = false) => {
  await page.getByRole('checkbox').check()
  const confirm = button(page, closing ? /Confirm check-out/ : /Confirm check-in/)
  await expect(confirm).toBeDisabled()
  await button(page, /Demo · Take a selfie/).click()
  await expect(page.getByText(/GPS captured/)).toBeVisible()
  await confirm.click()
  await expect(page.getByText(closing ? 'Off duty' : 'On duty')).toBeVisible()
}
const responsive = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

test('phone rep checks in, bills offline, collects and reconciles the vehicle', async ({ page, context }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  const click = async (name: RegExp) => button(page, name).click()
  await demo(page)
  await responsive(page)
  await click(/^Sell$/)
  await expect(page.getByText('Check in first')).toBeVisible()
  await click(/Start check-in/)
  await attendance(page)
  await click(/^Sell$/)
  await click(/Hilltop Salon/)
  await page.getByLabel(/Search products/).fill('100045')
  await expect(page.getByText(/Styling Powder/)).toHaveCount(0)
  await click(/Add Safe Hair Oil/)
  await click(/Save draft/)
  await expect(page.getByText(/Draft saved/)).toBeVisible()
  await demo(page)
  await click(/Sell/)
  await expect(page.getByLabel('Quantity N045')).toHaveValue('1')
  await responsive(page)
  await context.setOffline(true)
  try {
    await click(/Review ·/)
    await click(/^Mixed$/)
    await page.getByLabel(/Cash received/).fill('451')
    await expect(button(page, /Confirm sale/)).toBeDisabled()
    await page.getByLabel(/Cash received/).fill('175')
    await click(/Confirm sale/)
    await expect(button(page, /Offline · 2 pending/)).toBeVisible()
    await expect(button(page, /Print receipt/)).toBeVisible()
    await page.evaluate(() => {
      const hook = new MutationObserver(() => {
        for (const frame of document.querySelectorAll('iframe')) {
          if (frame.contentWindow) frame.contentWindow.print = () => {}
        }
      })
      hook.observe(document.body, { childList: true })
    })
    await click(/^Print invoice$/)
    const invoice = page.frameLocator('iframe[title="NEWSIS print preview"]').first()
    await expect(invoice.locator('h1')).toHaveText('Invoice')
    await expect(invoice.locator('footer')).toContainText('275.00')
    await expect(invoice.locator('footer')).toContainText('Customer Signature & Date')
    await pairPrinter(page)
    await click(/^Print receipt$/)
    await checkReceipt(page, 0, 80)
    await expect(page.locator('iframe')).toHaveCount(1)
    await click(/Collect payment/)
    await click(/275.00 due/)
    page.once('dialog', (dialog) => dialog.accept())
    await click(/Record payment/)
    await expect(page.getByRole('heading', { name: 'Payment receipt' })).toBeVisible()
    await expect(button(page, /Offline · 3 pending/)).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
  await click(/^Home$/)
  await click(/Reconcile/)
  await page.getByLabel(/Cash handed over/).fill('450')
  for (const [sku, n] of Object.entries({ N045: 17, N066: 12, N061: 24 })) {
    await page.getByLabel(`Count ${sku}`).fill(String(n))
  }
  await attendance(page, true)
  await click(/^Sell$/)
  await expect(page.getByText('Check in first')).toBeVisible()
})

test('tablet records a visit and handles a damaged return without restocking it', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  const click = async (name: RegExp) => button(page, name).click()
  await demo(page)
  await responsive(page)
  await click(/^Check in$/)
  await attendance(page)
  await click(/Hilltop Salon/)
  await click(/^New transaction$/)
  await click(/Add Safe Hair Oil/)
  await click(/Review ·/)
  await click(/Confirm sale/)
  await click(/Return products/)
  await page.getByRole('combobox', { name: 'Product' }).selectOption('N045')
  await page.getByLabel('Quantity').fill('2')
  await page.getByLabel('Return reason').selectOption('Damage')
  await page.getByLabel('Notes (optional)').fill('Damaged on delivery')
  await expect(button(page, /Confirm return/)).toBeDisabled()
  await page.getByLabel('Quantity').fill('1')
  await expect(button(page, /Confirm return/)).toBeEnabled()
  await click(/Demo · Photograph return/)
  await expect(button(page, /Remove photo/)).toBeVisible()
  await click(/Confirm return/)
  await expect(page.getByText(/Pending inspection · N045/)).toBeVisible()
  await click(/^Home$/)
  await click(/Vehicle stock/)
  await expect(page.getByText(/N045 · 17 Pcs/)).toBeVisible()
  await click(/^Customers$/)
  await click(/Hilltop Salon/)
  await click(/Record visit/)
  await page.getByRole('radio', { name: 'Return only' }).check()
  await click(/Demo · Take visit photo/)
  await click(/Demo · Capture GPS/)
  await click(/Complete visit/)
  await expect(page.getByText('Visit saved.')).toBeVisible()
  await click(/^Home$/)
  await expect(page.getByText('1 of 4 stops visited')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 640 })
  await responsive(page)
})

test('a rep can request a replacement for an expired item without an invoice offline', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 780 })
  const click = async (name: RegExp) => button(page, name).click()
  await demo(page)
  await click(/^Check in$/)
  await attendance(page)
  await context.setOffline(true)
  await click(/^More$/)
  await click(/Invoices & returns/)
  await click(/Return without invoice/)
  await expect(page.getByText('Management approval required')).toBeVisible()
  await click(/Hilltop Salon/)
  await page.getByRole('combobox', { name: 'Product' }).selectOption('N045')
  await page.getByRole('combobox', { name: 'Return reason' }).selectOption('Expiry')
  await page.getByRole('combobox', { name: /Settlement/ }).selectOption('replacement')
  await expect(page.getByText(/Keep these items separate/)).toBeVisible()
  await responsive(page)
  await click(/Confirm return/)
  await expect(page.getByText(/Return saved for inspection/)).toBeVisible()
  await click(/Return without invoice/)
  await click(/Hilltop Salon/)
  await expect(page.locator("option[value='N045']")).toBeDisabled()
  await expect(page.locator("option[value='N045']")).toContainText('Pending inspection')
})

test('new customers need unique details, photo and GPS before billing', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const click = async (name: RegExp) => button(page, name).click()
  await demo(page)
  await click(/^Check in$/)
  await attendance(page)
  await page.context().setOffline(true)
  await click(/Add customer/)
  await page.getByLabel('Business name').fill('Hilltop Salon')
  await page.getByLabel('Contact phone').fill('0810000101')
  await page.getByLabel('Street address').fill('Training route')
  await page.getByLabel('Address line 2').fill('Unit 2')
  const district = page.getByRole('combobox', { name: 'District' })
  const city = page.getByRole('combobox', { name: 'City' })
  await expect(city).toBeDisabled()
  await district.selectOption('Kandy')
  await page.getByLabel('Search city or postcode').fill('20000')
  await city.selectOption('Kandy')
  await district.selectOption('Colombo')
  await expect(city).toHaveValue('')
  await expect(city.locator('option')).toHaveCount(1)
  await district.selectOption('Kandy')
  await page.getByLabel('Search city or postcode').fill('kan')
  await city.selectOption('Kandy')
  await page.getByLabel('Category').selectOption('Retailer')
  await page.getByLabel('Channel').selectOption('Retail')
  await page.getByLabel('Mobile number').fill('0770012121')
  await page.getByLabel('Email (optional)').fill('sample-store@example.com')
  await page.getByLabel('Contact name').fill('Sample contact')
  await expect(button(page, /Save customer/)).toBeDisabled()
  await click(/Demo · Take shop photo/)
  await expect(button(page, /Save customer/)).toBeDisabled()
  await click(/Demo · Capture GPS/)
  await expect(page.getByRole('link', { name: /View shop pin/ })).toHaveAttribute(
    'href',
    /google.com\/maps.*7.2906,80.6337/,
  )
  await click(/Save customer/)
  await expect(page.getByRole('alert')).toContainText('already exists')
  await page.getByLabel('Business name').fill('Sample store')
  await click(/Save customer/)
  await expect(page.getByRole('heading', { name: 'Sample store' })).toBeVisible()
  await expect(page.getByText('Sample contact')).toBeVisible()
  await expect(page.getByRole('link', { name: /0770012121/ })).toHaveAttribute('href', 'tel:0770012121')
  await expect(page.getByRole('link', { name: /Training route, Unit 2, Kandy/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /sample-store@example.com/ })).toHaveAttribute(
    'href',
    'mailto:sample-store@example.com',
  )
  await responsive(page)
  await page.getByText('Request a customer change').click()
  await page.getByLabel('Detail to change').selectOption('address')
  await page.getByLabel('New street address').fill('Second street')
  await district.selectOption('Kandy')
  await page.getByLabel('Search city or postcode').fill('aku')
  await city.selectOption('Akurana')
  await expect(city).toHaveValue('Akurana')
  await responsive(page)
  await page.getByText('Request a customer change').click()
  await click(/^New transaction$/)
  await click(/Add Safe Hair Oil/)
  await click(/Review ·/)
  await click(/^Credit$/)
  await expect(button(page, /Confirm sale/)).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('offline allowance')
})

test('a paid line and a free line share stock and have separate return eligibility', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const click = async (name: RegExp) => button(page, name).click()
  await demo(page)
  await click(/^Check in$/)
  await attendance(page)
  await page.context().setOffline(true)
  await click(/^Sell$/)
  await click(/Hilltop Salon/)
  await expect(page.getByText(/N080 · 0 Pcs/)).toBeVisible()
  await click(/Add Herbal Shampoo/)
  await expect(page.getByText(/Projected balance -1 Pcs/)).toBeVisible()
  await click(/Decrease Herbal Shampoo/)
  await click(/Add Safe Hair/)
  await expect(button(page, /Review ·/)).toContainText('450.00')
  await click(/Increase Safe Hair/)
  await page.getByLabel('Free issue N045').check()
  await page.getByLabel('Free quantity N045').fill('16')
  await page.getByLabel('Free quantity N045').press('Enter')
  await click(/Increase Safe Hair/)
  await expect(page.getByText(/Projected balance -1 Pcs/)).toBeVisible()
  await click(/Decrease Safe Hair/)
  await click(/Increase free Safe Hair/)
  await expect(page.getByText(/Projected balance -1 Pcs/)).toBeVisible()
  await page.getByLabel('Free quantity N045').fill('1')
  await page.getByLabel('Free quantity N045').press('Enter')
  await click(/Edit discount N045/)
  await page.getByLabel('Discount (%)').fill('100')
  await expect(button(page, /Apply discount/)).toBeDisabled()
  await page.getByLabel('Discount (%)').fill('10')
  await click(/Apply discount/)
  await expect(button(page, /Review ·/)).toContainText('810.00')
  await click(/Edit discount N045/)
  await click(/^LKR per piece$/)
  await page.getByLabel('Discount per piece (LKR)').fill('450')
  await expect(button(page, /Apply discount/)).toBeDisabled()
  await page.getByLabel('Discount per piece (LKR)').fill('12.50')
  await click(/Apply discount/)
  await expect(button(page, /Review ·/)).toContainText('875.00')
  await click(/Save draft/)
  await expect(page.getByText(/Draft saved/)).toBeVisible()
  await page.context().setOffline(false)
  await demo(page)
  await page.context().setOffline(true)
  await click(/Sell/)
  await expect(page.getByLabel('Quantity N045', { exact: true })).toHaveValue('2')
  await expect(page.getByLabel('Free quantity N045')).toHaveValue('1')
  await expect(button(page, /Review ·/)).toContainText('875.00')
  await click(/Review ·/)
  await expect(page.getByText(/LKR 12.50 off per piece/)).toBeVisible()
  await expect(page.getByText(/Discount exception|Send for approval/)).toHaveCount(0)
  await expect(page.getByText(/Free issue · 1 Pcs/)).toBeVisible()
  await responsive(page)
  await click(/Confirm sale/)
  await click(/Return products/)
  await page.getByRole('combobox', { name: 'Product' }).selectOption('free:N045')
  await page.getByLabel('Reason', { exact: true }).fill('Free sample returned')
  await click(/Confirm return/)
  await expect(page.getByText(/Pending inspection · N045 \(Free issue\)/)).toBeVisible()
  await click(/Return products/)
  await expect(page.locator("option[value='free:N045']")).toBeDisabled()
  await expect(page.locator("option[value='N045']")).toContainText('2 eligible')
})

test('a rep can find the contact and view assigned past invoices offline', async ({ page }) => {
  const click = async (name: RegExp) => button(page, name).click()
  await demo(page)
  await page.context().setOffline(true)
  await click(/^Customers$/)
  await page.getByRole('searchbox').fill('shop4@example.com')
  await click(/Rose Studio/)
  await expect(page.getByText('Robin')).toBeVisible()
  await expect(page.getByRole('link', { name: /shop4@example.com/ })).toHaveAttribute(
    'href',
    'mailto:shop4@example.com',
  )
  await expect(button(page, /TRAINING-INV-001/)).toContainText('Paid in full')
  await click(/TRAINING-INV-001/)
  await expect(page.getByText(/Free issue · 1 Pcs/)).toBeVisible()
  await expect(page.getByText('10% off')).toBeVisible()
  await expect(page.getByText('LKR 810.00').first()).toBeVisible()
})

test('offline customer area works in the directory, new sale and collections', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await demo(page)
  await button(page, /^Check in$/).click()
  await attendance(page)
  await context.setOffline(true)
  try {
    for (const tab of [/^Customers$/, /^Sell$/, /^Collections$/]) {
      await button(page, tab).click()
      const area = page.getByRole('combobox', { name: 'Area' })
      await area.selectOption({ label: 'Kandy' })
      await expect(button(page, /Lakeview Stores/)).toBeVisible()
      await expect(button(page, /Hilltop Salon/)).toHaveCount(0)
      await responsive(page)
      await page.getByRole('searchbox').fill('Hilltop')
      await expect(page.getByText(/No customers match|No matching customers/)).toBeVisible()
      await area.selectOption({ label: 'All areas' })
      await button(page, /Hilltop Salon/).click()
      await expect(area).toHaveCount(0)
      await expect(page.getByText('Hilltop Salon').first()).toBeVisible()
    }
  } finally {
    await context.setOffline(false)
  }
})

test('retains case conversion and Pre Order draft and queues it without selling stock', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await demo(page)
  await button(page, /^Check in$/).click()
  await attendance(page)
  await button(page, /^Sell$/).click()
  await button(page, /Hilltop Salon/).click()
  await button(page, /Add Safe Hair Oil/).click()
  await page.getByText(/Cases & pieces/).click()
  await page.getByLabel('Cases N045').fill('4')
  await button(page, /Apply quantity/).click()
  await expect(page.getByText(/Projected balance -7 Pcs/)).toBeVisible()
  await page.getByText(/Cases & pieces/).click()
  await page.getByLabel('Pieces N045').fill('6')
  await expect(button(page, /Apply quantity/)).toBeDisabled()
  await page.getByLabel('Cases N045').fill('1')
  await page.getByLabel('Pieces N045').fill('2')
  await button(page, /Apply quantity/).click()
  await expect(page.getByLabel('Quantity N045')).toHaveValue('8')
  await button(page, /Review ·/).click()
  const invoice = button(page, /^Sales Invoice$/)
  const preOrder = button(page, /^Pre Order$/)
  await expect(invoice).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, /Special order/i)).toHaveCount(0)
  await button(page, /^Credit$/).click()
  await preOrder.click()
  await expect(button(page, /Confirm sale/)).toHaveCount(0)
  await expect(button(page, /Queue Pre Order/)).toContainText('3,600.00')
  await invoice.click()
  await expect(button(page, /^Cash$/)).toHaveAttribute('aria-pressed', 'true')
  await preOrder.click()
  await page.getByLabel(/Notes/).fill('Display pack')
  await responsive(page)
  await button(page, /^Back$/).click()
  await button(page, /Save draft/).click()
  await expect(page.getByText(/Draft saved/)).toBeVisible()
  await demo(page)
  await button(page, /Continue open/).click()
  await button(page, /Review ·/).click()
  await expect(page.getByLabel(/Notes/)).toHaveValue('Display pack')
  await context.setOffline(true)
  try {
    await button(page, /Queue Pre Order/).click()
    await expect(page.locator('summary').filter({ hasText: 'Pending Sync' })).toBeVisible()
    await responsive(page)
    await button(page, /^More$/).click()
    await button(page, /Vehicle stock/).click()
    await expect(page.getByText(/N045 · 18 Pcs/)).toBeVisible()
    await button(page, /^Home$/).click()
    await button(page, /^Reports$/).click()
    await page
      .getByRole('combobox', { name: 'Report', exact: true })
      .selectOption({ label: 'Attendance history' })
    await expect(page.getByText(/Duty ON|Check-in/i).first()).toBeVisible()
    await responsive(page)
  } finally {
    await context.setOffline(false)
  }
})

test('Q39 Q52 Q122 · signed stock and online credit warnings never override the offline cap', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 810 })
  await demo(page)
  await button(page, /^Check in$/).click()
  await attendance(page)
  await button(page, /^Sell$/).click()
  await button(page, /Hilltop Salon/).click()
  await button(page, /Add Safe Hair Oil/).click()
  await page.getByLabel('Quantity N045').fill('50')
  await page.getByLabel('Quantity N045').blur()
  await expect(page.getByText(/Insufficient stock · Projected balance -32 Pcs/)).toBeVisible()
  await responsive(page)
  await button(page, /Review ·/).click()
  await button(page, /^Credit$/).click()
  await expect(page.getByText(/excess will be recorded/)).toBeVisible()
  const confirm = button(page, /Confirm sale/)
  await expect(confirm).toBeEnabled()
  await context.setOffline(true)
  try {
    await expect(confirm).toBeDisabled()
    await responsive(page)
  } finally {
    await context.setOffline(false)
  }
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect(button(page, /Print receipt/)).toBeVisible()
  await responsive(page)
})

test('rep can test every printer layout before check-in without a transaction', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await demo(page)
  await button(page, /^More$/).click()
  await button(page, /^Printer/).click()
  await page.getByLabel('Paper width').selectOption('58')
  await pairPrinter(page)
  await button(page, /^Print demo receipt$/).click()
  await checkReceipt(page, 0, 58)
  await button(page, /^Print sample collection receipt$/).click()
  await checkReceipt(page, 1, 58)
  await expect(page.locator('iframe')).toHaveCount(0)
  const choices = [
    ['Print sample invoice', 'Sample Salon', '5.5in 11in'],
    ['Print sample collection on sheet', 'COLLECTION RECEIPT', '5.5in 11in'],
  ]
  for (const [name, label, width] of choices) {
    const print = page.getByRole('button', { name, exact: true })
    await print.click()
    const frame = page.locator('iframe[title="NEWSIS print preview"]').last()
    const doc = await frame.getAttribute('srcdoc')
    expect(doc).toContain('SAMPLE - NO COMMERCIAL VALUE')
    expect(doc).toContain(label)
    expect(doc).toContain(width)
    expect(doc).toContain('Document QR')
    // Removing the iframe before its load handler calls print() leaves every button busy.
    await expect(print).toBeEnabled()
    await expect(page.getByText(/Check the printed sample for clear text/)).toBeVisible()
    await frame.evaluateAll(nodes => nodes.forEach(node => node.remove()))
  }
  await responsive(page)
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('printed-')))).toEqual([])
})
test('unsupported Bluetooth never opens the system print service', async ({ page }) => {
  await demo(page)
  await button(page, /^More$/).click()
  await button(page, /^Printer/).click()
  await page.evaluate(() => Object.defineProperty(navigator, 'serial', { value: undefined }))
  await button(page, /^Print demo receipt$/).click()
  await expect(page.getByRole('alert')).toContainText('Bluetooth serial printing is unavailable')
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('BLE sends a complete sample and can switch back to Classic', async ({ page }) => {
  await demo(page)
  await button(page, /^More$/).click()
  await button(page, /^Printer/).click()
  await pairPrinter(page)
  await page.evaluate(() => {
    const jobs = (window as unknown as { thermalJobs: number[][] }).thermalJobs
    const server = {
      connected: false,
      async connect() { this.connected = true; return this },
      disconnect() { this.connected = false },
      async getPrimaryService(id: number) {
        if (id !== 0xff00) throw new DOMException('Missing', 'NotFoundError')
        return {
          async getCharacteristic(rx: number) {
            if (rx !== 0xff02) throw Error('Incorrect BLE characteristic')
            return {
              properties: { write: true },
              async writeValueWithResponse(packet: Uint8Array) {
                if (!server.connected || packet.length > 20) throw Error('Invalid BLE packet')
                if (packet[0] === 27 && packet.length === 2) jobs.push([])
                jobs[jobs.length - 1].push(...packet)
              },
            }
          },
        }
      },
    }
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: {
      requestDevice: async () => ({ name: 'Test roll', gatt: server }),
    } })
  })
  await button(page, /^Find BLE printer$/).click()
  await expect(page.getByText('Selected · BLE · Test roll')).toBeVisible()
  await button(page, /^Print demo receipt$/).click()
  await checkReceipt(page, 0, 80)
  await page.getByLabel('Paper width').selectOption('58')
  await button(page, /^Print sample collection receipt$/).click()
  await checkReceipt(page, 1, 58)
  await button(page, /^Choose Bluetooth Classic printer$/).click()
  await expect(page.getByText('Selected · Bluetooth Classic')).toBeVisible()
  await button(page, /^Print demo receipt$/).click()
  await checkReceipt(page, 2, 58)
  await responsive(page)
})

test('thermal output isolates control bytes and multilingual lines from printer commands', async ({ page }) => {
  await demo(page)
  const bands = await page.evaluate(async () => {
    const source = '/packages/cx80b.ts'
    const { thermalData } = await import(source)
    return [...thermalData('SAFE\n\u001b@UNTRUSTED\nසිංහල தமிழ்\nEND', 80)]
      .map((part: Uint8Array) => [...part.slice(0, 8)])
  })
  expect(bands[1]).toEqual([32,32,32,83,65,70,69,10])
  expect(bands[2]).toEqual([29,118,48,0,72,0,40,0])
  expect(bands[3]).toEqual([29,118,48,0,72,0,40,0])
  expect(bands[4]).toEqual([32,32,32,69,78,68,10])
})
