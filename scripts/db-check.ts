// Prints the foreign-key constraints, row counts and a content hash of the database DATABASE_URL names:
// npx tsx scripts/db-check.ts
import { createHash } from 'node:crypto'
import { createDb } from '../server/db'
import { loadEnv } from '../server/env'

loadEnv()
const db = createDb()
// PostgreSQL always enforces foreign keys (SQLite needed PRAGMA foreign_keys); what can differ is how many the schema has.
const fk = (await db.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM information_schema.table_constraints WHERE constraint_type = 'FOREIGN KEY' AND table_schema = current_schema()"))[0]
console.log(`foreign key constraints=${Number(fk.n)}`)
const counts = {
  units: await db.unit.count(),
  departments: await db.department.count(),
  teams: await db.team.count(),
  quarters: await db.quarter.count(),
  teamWeeks: await db.teamWeek.count(),
  teamQuarters: await db.teamQuarter.count(),
  interventions: await db.intervention.count(),
  checkIns: await db.checkIn.count(),
  users: await db.user.count(),
  menuOptions: await db.menuOption.count(),
  risks: await db.risk.count(),
  gallupItems: await db.gallupItem.count(),
  libraryEntries: await db.libraryEntry.count(),
}
console.log(JSON.stringify(counts))
const h = createHash('sha256')
for (const w of await db.teamWeek.findMany({ orderBy: [{ teamId: 'asc' }, { weekStart: 'asc' }] })) h.update(`${w.teamId}${w.weekStart}${w.headcount}${w.absenceHours}${w.contactsHandled}${w.csatScore}`)
for (const s of await db.teamQuarter.findMany({ orderBy: [{ teamId: 'asc' }, { quarterId: 'asc' }] })) h.update(`${s.teamId}${s.quarterId}${s.responses}${s.q05}${s.q12}`)
for (const i of await db.intervention.findMany({ orderBy: { id: 'asc' } })) h.update(`${i.id}${i.teamId}${i.startDate}${i.focusItem}${i.outcome}`)
for (const c of await db.checkIn.findMany({ orderBy: [{ interventionId: 'asc' }, { number: 'asc' }] })) h.update(`${c.interventionId}${c.number}${c.recordedDate}${c.response}`)
console.log(`data hash=${h.digest('hex').slice(0, 16)}`)
await db.$disconnect()
