// UI acceptance tests (BL-30, ADR-14): `npm run test:e2e`. Browser tests drive the UI served by the core; Electron
// tests start the desktop app. Browser tests use Playwright's Chromium (`npx playwright install chromium` once), or
// another Chromium-based browser: MLA_E2E_CHANNEL (e.g. `chrome`) or MLA_E2E_BROWSER (the path of its executable).
import { defineConfig } from '@playwright/test';

const channel = process.env.MLA_E2E_CHANNEL || undefined;
const executablePath = process.env.MLA_E2E_BROWSER || undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    {
      name: 'browser',
      testDir: 'e2e/browser',
      use: { browserName: 'chromium', channel, launchOptions: { executablePath }, viewport: { width: 1360, height: 860 } },
    },
    { name: 'electron', testDir: 'e2e/electron' },
  ],
});
