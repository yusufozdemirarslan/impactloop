import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'
import { VIEWPORTS } from './support'

// Functional-parity suite for the Gallup UI redesign (design-review/): looks may change, what each screen contains and
// how it is used may not, unless the owner approved the change, which then re-records its screens (npm run
// parity:rerecord, D63). A production build on a parity database seeded afresh for the run (prepare-db.ts), on port
// 3300. The AI key is a dummy, so nothing reaches the model; Ask replays stored answers. Run: npm run test:parity
const PORT = 3300

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/parity',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, bypassCSP: true, reducedMotion: 'reduce', trace: 'retain-on-failure' },
  // The notice is recorded before anything accepts it; the flows change data, so they run after every screen.
  projects: [
    { name: 'notice', testMatch: 'notice.spec.ts' },
    { name: 'desktop', testMatch: 'screens.spec.ts', use: VIEWPORTS.desktop, dependencies: ['notice'] },
    { name: 'phone', testMatch: 'screens.spec.ts', use: VIEWPORTS.phone, dependencies: ['notice'] },
    { name: 'flows', testMatch: 'flows.spec.ts', use: VIEWPORTS.desktop, dependencies: ['desktop', 'phone'] },
  ],
  webServer: {
    command: 'npx tsx tests/parity/prepare-db.ts db/parity.db && npx vite build --logLevel warn && npx tsx server/index.ts --prod',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: { APP_ENV: 'development', DATABASE_URL: 'file:./db/parity.db', PORT: String(PORT), SESSION_SECRET: 'parity-session-secret-0123456789abcdef', GW_AZURE_OPENAI_KEY: 'dummy-key-parity-never-calls-the-model' },
  },
})
