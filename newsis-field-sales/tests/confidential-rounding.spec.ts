import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

// Exercise the real Frappe-rendered page template without connecting to any
// actual ERP site. The synthetic ERP integration test independently verifies
// the same native amounts, posting, receipt allocation and replay semantics.
const html = readFileSync(
  new URL('../newsis_field_sales/newsis_field_sales/www/confidential-sales.html', import.meta.url),
  'utf8',
).replace('{{ csrf | tojson }}', '"synthetic-csrf"')

const scenarios = [
  { width: 390, qty: 1, payable: 48400, before: 48375, adjustment: 25 },
  { width: 1440, qty: 3, payable: 145100, before: 145125, adjustment: -25 },
]

for (const { width, qty, payable, before, adjustment } of scenarios) {
  test(`confidential invoice rounding reconciles preview and print at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 950 })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('dialog', (dialog) => dialog.accept())
    const fixture = {
      id: 'synthetic-qa', revision: 1, kind: 'Invoice', company: 'Synthetic QA',
      view: {
        customer: 'Training Shop 1', customer_name: 'Training Shop 1', date: '2027-01-01',
        amount: payable, before_rounding: before, rounding_adjustment: adjustment,
        net: 45000 * qty, taxes: 3375 * qty,
        lines: [{ sku: 'N045', name: 'Training item', qty, uom: 'Pcs', rate: 45000, amount: 45000 * qty }],
      },
    }
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === '/confidential-sales') return route.fulfill({ contentType: 'text/html', body: html })
      if (!url.pathname.startsWith('/api/method/newsis_field_sales.confidential.')) return route.abort()
      switch (url.pathname.split('.').pop()) {
        case 'workspace':
          return route.fulfill({ json: { message: { customers: [{ id: 'Training Shop 1', name: 'Training Shop 1' }], modes: ['Cash'] } } })
        case 'history': return route.fulfill({ json: { message: [] } })
        case 'save_draft': return route.fulfill({ json: { message: { ...fixture, submitted: false } } })
        case 'submit_draft': return route.fulfill({ json: { message: { ...fixture, submitted: true, voucher: 'QA-INVOICE' } } })
        default: return route.abort()
      }
    })
    await page.goto('http://localhost/confidential-sales')
    await expect(page.locator('#message')).toHaveText('Ready')
    await page.locator('#lines input[type=text]').fill('N045')
    await page.locator('#lines input[type=number]').fill(String(qty))
    await page.getByRole('button', { name: 'Save draft & preview' }).click()
    const expected = await page.evaluate(({ payable, before, adjustment }) => {
      const money = (cents: number) => new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' }).format(cents / 100)
      return {
        total: 'Total ' + money(payable),
        adjustment: 'Before rounding ' + money(before) + ' · Rounding adjustment ' + (adjustment > 0 ? '+' : '') + money(adjustment),
      }
    }, { payable, before, adjustment })
    const result = page.locator('#result')
    await expect(result.getByText(expected.total, { exact: true })).toBeVisible()
    await expect(result.getByText(expected.adjustment, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Submit reviewed draft' }).click()
    await expect(page.locator('#result-title')).toHaveText('Invoice · QA-INVOICE')
    await page.emulateMedia({ media: 'print' })
    await expect(result.getByText(expected.total, { exact: true })).toBeVisible()
    await expect(result.getByText(expected.adjustment, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(errors).toEqual([])
  })
}
