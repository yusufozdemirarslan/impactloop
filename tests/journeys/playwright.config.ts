import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'

// F21's measured journeys (npm run journeys), kept out of npm test: they measure, and pass whenever each journey ends
// saved. One production server on the end-to-end database, which scripts/e2e-prep.ts resets first, on a port of its own
// (3150) and with an invalid AI key, so no request can reach a working model: Loopy reads the requests here by fixed
// rules, and a model's reply is served in the browser. The report goes to test-results/journeys.json.
const PORT = 3150

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/journeys',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: 'npx tsx server/index.ts --prod',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { APP_ENV: 'test', SEED_PROFILE: 'test', DATABASE_URL: E2E_DATABASE_URL, SESSION_SECRET: 'e2e-session-secret-0123456789abcdef', PORT: String(PORT), GW_AZURE_OPENAI_KEY: 'invalid-key-for-journeys' },
  },
})
