import { defineConfig, devices } from '@playwright/test';
import { currentEnv } from './tests/config/environments';

declare const process: {
  env: Record<string, string | undefined>;
};

export default defineConfig({
  testDir: './tests',
  use: {
    // TEST_ENV=dev npx playwright test switches this (and every role's
    // login in each auth.setup.ts) together — see tests/config/environments.ts.
    // BASE_URL still wins if set, as an escape hatch for a one-off custom URL.
    baseURL: process.env.BASE_URL ?? currentEnv.baseURL,
    actionTimeout: 15000,
    navigationTimeout: 30000,
    trace: 'on-first-retry',
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // A whole-test retry as the last-resort safety net behind the
  // granular retries inside the page objects (retryStep/actionUntilVisible
  // in tests/pages/retry.ts): if a step-level retry still isn't enough —
  // a slow API response, a one-off network blip — Playwright reruns the
  // whole test once before it's reported as failed. This does mean a test
  // that creates data (most of them, via a unique per-run id) can leave
  // one extra retried-away attempt's worth of side effects if the retry
  // itself also fails; that's an accepted tradeoff for fewer false
  // failures, not a substitute for fixing a genuine bug a retry can't
  // paper over.
  retries: process.env.CI ? 2 : 1,
  workers: 1, /* Runs projects sequentially in one stream */
  
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['./reporters/summaryReporter.ts'],
  ],
  timeout: 60000,
  expect: {
    timeout: 10000,
  },
  projects: [
    // ==========================================
    // 1. AUTHENTICATION SETUP CHAIN (Forces Login Order)
    // ==========================================
    {
      name: 'engineer-setup',
      testMatch: /01-Engineer\/01-auth\.setup\.ts/,
    },
    {
      name: 'distributor-setup',
      testMatch: /02-Distributor\/02-auth\.setup\.ts/,
      dependencies: ['engineer-setup'], // Forces Distributor login to happen AFTER Engineer login
    },
    {
      name: 'contractor-setup',
      testMatch: /03-Contractor\/01-auth\.setup\.ts/,
      dependencies: ['distributor-setup'], // Forces Contractor login to happen AFTER Distributor login
    },
    {
      name: 'operator-setup',
      testMatch: /04-Operator\/01-auth\.setup\.ts/,
      dependencies: ['contractor-setup'], // Forces Operator login to happen AFTER Contractor login
    },
    {
      name: 'supporter-setup',
      testMatch: /05-Supporter\/01-auth\.setup\.ts/,
      dependencies: ['operator-setup'], // Forces Supporter login to happen AFTER Operator login
    },
    {
      name: 'salesperson-setup',
      testMatch: /06-Salesperson\/01-auth\.setup\.ts/,
      dependencies: ['supporter-setup'], // Forces Salesperson login to happen AFTER Supporter login
    },

    // ==========================================
    // 2. INDEPENDENT TEST EXECUTION
    // ==========================================
    {
      name: 'engineer-chromium',
      testMatch: /01-Engineer\/.*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['engineer-setup'], // Blocks engineer tests if engineer login fails
    },
    {
      name: 'distributor-chromium',
      testMatch: /02-Distributor\/.*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/distributor.json',
      },
      dependencies: ['distributor-setup'], // Blocks distributor tests if distributor login fails
    },
    {
      name: 'contractor-chromium',
      testMatch: /03-Contractor\/.*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/contractor.json',
      },
      dependencies: ['contractor-setup'], // Blocks contractor tests if contractor login fails
    },
    {
      name: 'operator-chromium',
      testMatch: /04-Operator\/.*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/operator.json',
      },
      dependencies: ['operator-setup'], // Blocks Operator tests if Operator login fails
    },
    {
      name: 'supporter-chromium',
      testMatch: /05-Supporter\/.*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/supporter.json',
      },
      dependencies: ['supporter-setup'], // Blocks Supporter tests if Supporter login fails
    },
    {
      name: 'salesperson-chromium',
      testMatch: /06-Salesperson\/.*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/salesperson.json',
      },
      dependencies: ['salesperson-setup'], // Blocks Salesperson tests if Salesperson login fails
    },
  ],
});
