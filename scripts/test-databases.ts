// The databases the tests and the test tools use, every one on the local cluster (scripts/local-db.ts) and never the one
// DATABASE_URL names, which holds the developer's own data. The integration tests' global setup seeds a template, and
// each test file, the evaluation and the model choice work on their own copy of it, as they copied db/test-template.db
// before PostgreSQL. A copy's name says when it was made, so a later run drops one that a stopped run left behind.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { LOCAL_DATABASE_URL } from '../server/env'
import { createDatabase, databaseName, withDatabase } from './db-admin'

/** The seeded template (APP_ENV=test, SEED_PROFILE=test: the demo account, the seven one-role test accounts, no summary). */
export const TEMPLATE_DATABASE = 'impactloop_test_template'
export const TEMPLATE_URL = withDatabase(LOCAL_DATABASE_URL, TEMPLATE_DATABASE)

/** The database both end-to-end servers use (playwright.config.ts), reset by scripts/e2e-prep.ts (APP_ENV=test, SEED_PROFILE=test). */
export const E2E_DATABASE_URL = withDatabase(LOCAL_DATABASE_URL, 'impactloop_e2e')

/** The parity suite's and the design-review screenshots' databases, built afresh for each run by tests/parity/prepare-db.ts. */
export const PARITY_DATABASE = 'impactloop_parity'
export const DESIGN_REVIEW_DATABASE = 'impactloop_design_review'

/** The scratch database npm test resets (scripts/verify.ts) unless VERIFY_DATABASE_URL names another on the local cluster. */
export const VERIFY_DATABASE_DEFAULT = withDatabase(LOCAL_DATABASE_URL, 'impactloop_verify')

/** How old a copy of the template must be before a later run counts it as left behind and drops it. */
export const LEFTOVER_AGE_MS = 6 * 3_600_000

/** A new name for an integration test's copy: when it was made (milliseconds since 1970) and a random part. */
export const testCopyName = (now = Date.now()) => `impactloop_test_${now}_${randomBytes(4).toString('hex')}`

/**
 * When a copy of the template was made, read from its name: an integration test's (impactloop_test_<ms>_<hex>), an
 * evaluation's (impactloop_eval_<ms>, impactloop_eval_loopy_<ms>, impactloop_eval_log_fill_<ms>) or a benchmark's (impactloop_benchmark_<ms>). Null for
 * every other database, the template itself included.
 */
export function copyMadeAt(name: string) {
  const m = /^impactloop_(?:test_(\d{13})_[0-9a-f]{8}|(?:eval|eval_loopy|eval_log_fill|benchmark)_(\d{13}))$/.exec(name)
  return m ? Number(m[1] ?? m[2]) : null
}

/**
 * Copies the seeded template into a new database `name` on the local cluster and returns its URL. PostgreSQL copies only
 * a template no session is on: one that has just closed can take a moment to go, so that refusal is tried again.
 */
export async function copyTemplate(name: string) {
  const url = withDatabase(TEMPLATE_URL, name)
  for (let attempt = 1; ; attempt++) {
    try {
      await createDatabase(url, TEMPLATE_DATABASE)
      return url
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code === '3D000') throw new Error(`The local cluster has no ${TEMPLATE_DATABASE} database yet: the integration tests' global setup builds it (npm run test:integration).`)
      // 55006: the template is still in use.
      if (code !== '55006' || attempt >= 40) throw e
      await new Promise((r) => setTimeout(r, 250))
    }
  }
}

/** The settings the .env file holds (none without one), read without changing this process's environment. */
export function envFile(file = '.env'): Record<string, string | undefined> {
  try {
    return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  } catch {
    return {}
  }
}

/**
 * The databases that hold the developer's own data, which no tool here may wipe: impactloop, the local default, and
 * the database each of `urls` names (DATABASE_URL in the environment or in .env; a blank one means the default).
 */
export function ownDatabases(urls: (string | undefined)[]) {
  const names = new Set([databaseName(LOCAL_DATABASE_URL)])
  for (const url of urls) {
    if (!url?.trim()) continue
    try {
      names.add(databaseName(url.trim()))
    } catch {
      // Not a URL the parser reads (a SQLite file's path, say): it names no database on the cluster.
    }
  }
  return names
}
