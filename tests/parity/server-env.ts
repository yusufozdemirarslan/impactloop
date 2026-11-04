// The parity suite's server (playwright.config.ts) and the AI service it and the design-review screenshots' server see
// (design-review/shoot.ts): configured, so Ask and the Log form open as they do with a key and report no pause (B17,
// D140), and never reached. Both values are set here, so neither comes from .env, which the server reads only for what
// its environment leaves unset: the key is a dummy, and the endpoint a host under the reserved .invalid domain, which
// resolves nowhere. No recorded screen or flow calls the model; Ask replays stored answers.
import { withDatabase } from '../../scripts/db-admin'
import { PARITY_DATABASE } from '../../scripts/test-databases'
import { LOCAL_DATABASE_URL } from '../../server/env'

export const unreachedModel = (server: string) => ({ GW_AZURE_OPENAI_KEY: `dummy-key-${server}-never-calls-the-model`, AZURE_OPENAI_ENDPOINT: `https://${server}-never-calls-the-model.invalid` })

export const PARITY_PORT = 3300

/**
 * The parity server's environment: its own database on the local cluster, seeded afresh for the run as a local install's
 * is (prepare-db.ts; APP_ENV and SEED_PROFILE development), port and secret.
 */
export const PARITY_SERVER_ENV = {
  APP_ENV: 'development',
  SEED_PROFILE: 'development',
  DATABASE_URL: withDatabase(LOCAL_DATABASE_URL, PARITY_DATABASE),
  PORT: String(PARITY_PORT),
  SESSION_SECRET: 'parity-session-secret-0123456789abcdef',
  ...unreachedModel('parity'),
}
