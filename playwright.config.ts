import { defineConfig, devices } from '@playwright/test'
import { E2E_DATABASE_URL } from './scripts/test-databases'

// Two servers on a dedicated end-to-end database on the local cluster (reset by scripts/e2e-prep.ts): the app with the
// real model (3100) and the same app with an invalid AI key (3101) to prove Ask fails gracefully while everything else
// works. SEED_PROFILE is set too, so an administrator's reset reseeds the test accounts whatever the shell or .env says.
const env = { APP_ENV: 'test', SEED_PROFILE: 'test', DATABASE_URL: E2E_DATABASE_URL, SESSION_SECRET: 'e2e-session-secret-0123456789abcdef' }

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  fullyParallel: false,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: { baseURL: 'http://localhost:3100', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
  webServer: [
    { command: 'npx tsx server/index.ts --prod', url: 'http://localhost:3100/api/health', reuseExistingServer: false, timeout: 180_000, env: { ...env, PORT: '3100' } },
    { command: 'npx tsx server/index.ts --prod', url: 'http://localhost:3101/api/health', reuseExistingServer: false, timeout: 180_000, env: { ...env, PORT: '3101', GW_AZURE_OPENAI_KEY: 'invalid-key-for-e2e' } },
  ],
})
