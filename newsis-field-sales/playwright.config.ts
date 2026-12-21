import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: {
    channel: process.env.CI ? undefined : 'chrome',
    baseURL: 'http://127.0.0.1:4317',
    trace: 'off',
    screenshot: 'off',
  },
  webServer: {
    command: 'bun run dev',
    url: 'http://127.0.0.1:4317',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
})
