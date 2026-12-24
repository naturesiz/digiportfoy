import { defineConfig } from '@playwright/test'

// E2E_URL verilirse yayındaki uygulama ve gerçek eşitleme sunucusu denenir.
const live = process.env.E2E_URL
const baseURL = live ?? 'http://127.0.0.1:4174/'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  use: { baseURL, actionTimeout: 8000, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', trace: 'retain-on-failure', hasTouch: true, launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} },
  projects: [
    { name: 'ipad', use: { viewport: { width: 1180, height: 820 } } },
    { name: 'ipad-dikey', use: { viewport: { width: 820, height: 1180 } } },
    { name: 'iphone', use: { viewport: { width: 390, height: 844 }, isMobile: true } },
    { name: 'bilgisayar', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: live ? [] : [
    { command: 'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort', url: baseURL },
    { command: 'npm run dev', cwd: './sunucu', port: 8788, env: { WRANGLER_SEND_METRICS: 'false' } },
  ],
})
