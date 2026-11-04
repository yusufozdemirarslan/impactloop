// The parity suite's server (playwright.config.ts) and the AI service it and the design-review screenshots' server see
// (design-review/shoot.ts): configured, so Ask and the Log form open as they do with a key and report no pause (B17,
// D140), and never reached. Both values are set here, so neither comes from .env, which the server reads only for what
// its environment leaves unset: the key is a dummy, and the endpoint a host under the reserved .invalid domain, which
// resolves nowhere. No recorded screen or flow calls the model; Ask replays stored answers.
export const unreachedModel = (server: string) => ({ GW_AZURE_OPENAI_KEY: `dummy-key-${server}-never-calls-the-model`, AZURE_OPENAI_ENDPOINT: `https://${server}-never-calls-the-model.invalid` })

export const PARITY_PORT = 3300

/** The parity server's environment: its own database, seeded afresh for the run (prepare-db.ts), port and secret. */
export const PARITY_SERVER_ENV = { APP_ENV: 'development', DATABASE_URL: 'file:./db/parity.db', PORT: String(PARITY_PORT), SESSION_SECRET: 'parity-session-secret-0123456789abcdef', ...unreachedModel('parity') }
