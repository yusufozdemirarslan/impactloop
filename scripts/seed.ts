// Seeds a migrated database with the committed synthetic data, the reference content, the demo account and the example
// leadership summary, and changes nothing in a database already seeded, so it is safe to run again: npm run db:seed
// (after npm run db:migrate). It writes only to empty tables, so it never touches what people did in the app. A database
// left half-seeded by an interrupted run is reported, not patched: npm run reset-db rebuilds it.
// DATABASE_URL picks the database; SEED_PROFILE (or APP_ENV) picks the accounts and example content (server/env.ts). The
// deployed demo is seeded with SEED_PROFILE=development, so it has the demo account a local install has (DEPLOYMENT.md).
import { createDb } from '../server/db'
import { LOCAL_DATABASE_URL, loadEnv, seedProfileOf } from '../server/env'
import { DEMO_ACCOUNTS, seedAccounts } from '../server/services/accounts'
import { seedExampleSummary, seedOriginalData, seedReference } from '../server/services/seed'
import { databaseName, maskUrl } from './db-admin'
import { isLocalCluster } from './local-db'

loadEnv()
const url = process.env.DATABASE_URL || LOCAL_DATABASE_URL
const where = isLocalCluster(url) ? `${databaseName(url)} on the local cluster` : maskUrl(url)
const profile = seedProfileOf()
// seedAccounts reads APP_ENV when it runs; the profile decides it, here only, for this seeding process.
process.env.APP_ENV = profile
const db = createDb(url)

function partly(group: string, counts: Record<string, number>) {
  const list = Object.entries(counts)
    .map(([t, n]) => `${t} ${n}`)
    .join(', ')
  throw new Error(`${where} is partly seeded (${group}: ${list}). Run "npm run reset-db" to rebuild it${isLocalCluster(url) ? '' : ' (with --remote for a database on another server)'}.`)
}

const done: string[] = []
try {
  // Reference content and the app's state: seedReference writes AppState last, so AppState marks it complete.
  const reference = { units: await db.unit.count(), teams: await db.team.count(), quarters: await db.quarter.count(), appState: await db.appState.count() }
  if (reference.appState === 0) {
    if (reference.units + reference.teams + reference.quarters > 0) partly('reference content', reference)
    await seedReference(db)
    done.push('reference content')
  }

  // The original synthetic data, all four tables or none.
  const data = { teamWeeks: await db.teamWeek.count(), surveys: await db.teamQuarter.count(), interventions: await db.intervention.count(), checkIns: await db.checkIn.count() }
  const filled = Object.values(data).filter((n) => n > 0).length
  if (filled === 0) {
    const c = await seedOriginalData(db)
    done.push(`${c.weeks} team-weeks, ${c.surveys} surveys, ${c.interventions} interventions, ${c.checkIns} check-ins`)
  } else if (filled < 4) partly('synthetic data', data)

  // Accounts: the demo account, plus the one-role test accounts under the test profile (none under production).
  if (!(await db.user.findUnique({ where: { email: DEMO_ACCOUNTS[0].email } }))) {
    // The production profile seeds no account, so it adds nothing to report.
    const n = await seedAccounts(db)
    if (n > 0) done.push(`${n} ${n === 1 ? 'account' : 'accounts'}`)
  }

  // The approved example leadership summary (it adds none to a database that already has a summary).
  if (await seedExampleSummary(db, profile)) done.push('1 approved leadership summary')
} finally {
  await db.$disconnect()
}
console.log(done.length ? `Seeded ${where} (${profile} profile): ${done.join('; ')}.` : `${where} is already seeded; nothing changed.`)
