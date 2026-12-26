import { test, expect } from '@playwright/test'

for (const width of [390, 1280])
  test('manager reviews a blocked request and explicitly switches devices at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    const devices = [
      { deviceId: 'requested', user: 'Seller', status: 'Pending' },
      { deviceId: 'existing', revision: 'r1', user: 'Seller', status: 'Active' },
      { deviceId: 'other', user: 'Someone', status: 'Active' },
    ]
    const changes: string[] = []
    page.on('dialog', (dialog) => {
      expect.soft(false, 'unexpected browser dialog').toBeTruthy()
      void dialog.dismiss()
    })
    page.on('pageerror', (err) => expect.soft(err.message).toBe(''))
    await page.route('**/api/**', async (route) => {
      const method = route.request().url().split('.').pop()
      if (method === 'device_status') {
        const { deviceId, status } = route.request().postDataJSON()
        if (deviceId === 'existing' && status === 'Active')
          expect(route.request().postDataJSON().reapproveRevision).toBe('r1')
        changes.push(deviceId + ':' + status)
        if (changes.length === 2) return route.fulfill({ status: 409, json: {} })
        const device = devices.find((d) => d.deviceId === deviceId)!
        device.status = status
        return route.fulfill({ json: { message: { status } } })
      }
      const message =
        method === 'dashboard'
          ? { asOf: new Date().toISOString(), devices, transactions: [], sessions: [], visits: [] }
          : method === 'session'
            ? { roles: ['Field Sales Manager'], user: 'mock', csrfToken: 'fixture' }
            : {}
      await route.fulfill({ json: { message } })
    })
    await page.goto('/')
    await page.locator('[name=username]').fill('mock')
    await page.locator('[name=password]').fill('fixture')
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await click('Sign in')
    if (width < 961) await click('Open navigation')
    await click('Devices')
    await page.getByLabel('Filter records').fill('requested')
    await click('Review conflict')
    const modal = page.getByRole('dialog')
    await expect(modal).toContainText('existing')
    await expect(modal.getByRole('button', { name: 'Approve device' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()
    await click('Review conflict')
    await click('Show seller devices')
    await click('Revoke')
    await expect(modal.getByRole('button', { name: 'Revoke device' })).toBeDisabled()
    expect(changes).toEqual([])
    await modal.getByRole('checkbox').check()
    await click('Revoke device')
    await click('Approve')
    await click('Cancel')
    expect(changes).toEqual(['existing:Revoked'])
    await click('Approve')
    await click('Approve device')
    await expect(modal.getByRole('alert')).toContainText('Refresh Devices')
    await click('Approve device')
    await expect(page.getByText(/Device approved for Seller/)).toBeVisible()
    expect(changes).toEqual(['existing:Revoked', 'requested:Active', 'requested:Active'])
    await page.getByLabel('Filter records').fill('existing')
    await click('Review conflict')
    await expect(modal).toContainText('requested')
    await click('Cancel')
    await page.getByLabel('Filter records').fill('requested')
    await click('Revoke')
    await modal.getByRole('checkbox').check()
    await click('Revoke device')
    await expect(page.getByText(/Device revoked for Seller/)).toBeVisible()
    await page.getByLabel('Filter records').fill('existing')
    await expect(page.getByRole('cell', { name: 'existing' })).toBeVisible()
    await click('Re-approve')
    await expect(modal.getByRole('button', { name: 'Re-approve device' })).toBeDisabled()
    await modal.getByRole('checkbox').check()
    await click('Re-approve device')
    await expect(page.getByText(/Device approved for Seller/)).toBeVisible()
    expect(changes.slice(-2)).toEqual(['requested:Revoked', 'existing:Active'])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
