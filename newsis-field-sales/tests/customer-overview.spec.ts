import { test, expect } from '@playwright/test'

// Exercise the deployed Desk hook with a synthetic form and delayed responses.
// The Frappe integration suite covers permissions and real private attachments.
test('Customer Overview keeps registration evidence on the correct customer and tab', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.setContent('<main><div id="overview">Sales summary</div></main>')
  await page.evaluate(() => {
    const wrapper = document.getElementById('overview')
    const calls: unknown[] = []
    const frm = {
      doc: { name: 'A' },
      tab: 'details_tab',
      readable: true,
      is_new: () => false,
      get_field: (field: string) => field === 'overview_html' && { wrapper },
      get_active_tab: () => ({ df: { fieldname: frm.tab } }),
    }
    Object.assign(window, {
      frm, calls, __: (value: string) => value,
      frappe: {
        model: { can_read: () => frm.readable },
        ui: { form: { on: (dt: string, hooks: unknown) => { if (dt === 'Customer') Object.assign(frm, hooks) } } },
        call: (request: unknown) => calls.push(request),
      },
    })
  })
  await page.addScriptTag({ path: 'newsis_field_sales/newsis_field_sales/public/js/customer_overview.js' })
  await page.evaluate('frm.refresh(frm)')
  expect(await page.evaluate('calls.length')).toBe(0)
  await page.evaluate("frm.tab = 'overview_tab'; frm.on_tab_change(frm); frm.on_tab_change(frm)")
  expect(await page.evaluate('calls.length')).toBe(1)
  expect(await page.evaluate('calls[0].args.customer')).toBe('A')
  await page.evaluate("frm.doc.name = 'B'; frm.refresh(frm); calls[0].callback({message:{location:[1,2]}})")
  await expect(page.locator('body')).not.toContainText('1, 2')
  await page.evaluate(`calls[1].callback({ message: {
    photo: document.createElement('canvas').toDataURL('image/jpeg'), location: [7.29, 80.63],
  } })`)
  await expect(page.getByText('Sales summary')).toBeVisible()
  await expect(page.getByText('GPS · 7.29, 80.63')).toBeVisible()
  await expect(page.getByRole('link')).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=7.29%2C80.63')
  await page.getByRole('button', { name: 'Outlet photograph' }).click()
  await expect(page.getByRole('button')).toHaveAttribute('aria-expanded', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.evaluate("frm.doc.name = 'C'; frm.refresh(frm)")
  await expect(page.locator('img, a')).toHaveCount(0)
  await page.evaluate('calls[2].callback({message:{}})')
  await expect(page.locator('section')).toHaveCount(0)
  await page.evaluate('frm.readable = false; frm.refresh(frm)')
  expect(await page.evaluate('calls.length')).toBe(3)
})
