import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'
import { PARITY_DATABASE } from '../../scripts/test-databases'
import { PARITY_PORT, PARITY_SERVER_ENV } from './server-env'
import { VIEWPORTS } from './support'

// Functional-parity suite for the Gallup UI redesign (design-review/): looks may change, what each screen contains and
// how it is used may not, unless the owner approved the change, which then re-records its screens (npm run
// parity:rerecord, D63). A production build on a parity database on the local cluster, seeded afresh for the run
// (prepare-db.ts), on port 3300. The AI is configured but never reached (server-env.ts); Ask replays stored answers.
// Run: npm run test:parity
const PORT = PARITY_PORT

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
    command: `npx tsx tests/parity/prepare-db.ts ${PARITY_DATABASE} && npx vite build --logLevel warn && npx tsx server/index.ts --prod`,
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: PARITY_SERVER_ENV,
  },
})
