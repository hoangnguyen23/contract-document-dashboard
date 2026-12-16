import { defineConfig } from '@playwright/test';

// Runs against an app that is already up (scripts/start-demo.ps1 locally, the CI workflow on GitHub).
// It drives the browser that is already installed: Edge on Windows, Chrome elsewhere, so nothing is downloaded.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  // On a developer machine the same computer also virus-scans, OCRs and runs the local AI for every upload of every
  // test, and each change makes the other open pages reload (live updates): one browser at a time keeps timings honest.
  workers: process.env.CI ? undefined : 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173',
    channel: process.env.E2E_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'),
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
  },
});
