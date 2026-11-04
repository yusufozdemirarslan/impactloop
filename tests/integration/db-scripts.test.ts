// The database scripts as developers and the deployment run them (npx tsx ...), as child processes: the idempotent seed
// (npm run db:seed), reset-db's refusal of another server's database, and the SQLite import. Each works on a scratch
// database this file makes on the local cluster and drops afterwards, named as the integration copies are, so a run that
// stops halfway leaves nothing a later run does not drop. DATABASE_URL (and the Prisma CLI's DATABASE_URL_UNPOOLED) is
// always set for the child, so neither .env nor the shell can point a script at the developer's own database.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb, type Db } from '../../server/db'
import { createDatabase, databaseName, dropDatabase, withDatabase } from '../../scripts/db-admin'
import { isLocalCluster } from '../../scripts/local-db'
import { copyTemplate, TEMPLATE_URL, testCopyName } from '../../scripts/test-databases'

const made: string[] = []
afterAll(async () => {
  for (const url of made) await dropDatabase(url).catch(() => undefined)
})

/** Only this file's scratch databases: on the local cluster and named impactloop_test_<ms>_<hex>. */
function scratchOnly(url: string) {
  if (!isLocalCluster(url) || !/^impactloop_test_\d{13}_[0-9a-f]{8}$/.test(databaseName(url))) throw new Error(`${databaseName(url)} is not a scratch database of this test.`)
  return url
}

/** A new, empty scratch database, migrated when asked; dropped after the file. */
async function scratchDatabase(opts: { migrated?: boolean } = {}) {
  const url = scratchOnly(withDatabase(TEMPLATE_URL, testCopyName()))
  await createDatabase(url)
  made.push(url)
  if (opts.migrated) {
    const r = await run('npx prisma migrate deploy', on(url))
    expect(r.code, r.output).toBe(0)
  }
  return url
}

/** A scratch copy of the seeded test template (the demo account, the test accounts and the data); dropped after the file. */
async function scratchCopy() {
  const url = scratchOnly(await copyTemplate(testCopyName()))
  made.push(url)
  return url
}

/** The environment a script runs in on `url`: the database pinned for the script and the Prisma CLI alike. */
const on = (url: string, more: Record<string, string> = {}) => ({ ...process.env, ...more, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url })

function run(command: string, env: NodeJS.ProcessEnv) {
  return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn(command, { shell: true, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

async function withDb<T>(url: string, fn: (db: Db) => Promise<T>) {
  const db = createDb(url)
  try {
    return await fn(db)
  } finally {
    await db.$disconnect()
  }
}

const counts = (db: Db) =>
  Promise.all([db.unit.count(), db.team.count(), db.quarter.count(), db.menuOption.count(), db.appState.count(), db.teamWeek.count(), db.teamQuarter.count(), db.intervention.count(), db.checkIn.count(), db.user.count(), db.leadershipSummary.count()]).then(
    ([units, teams, quarters, menu, appState, weeks, surveys, interventions, checkIns, users, summaries]) => ({ units, teams, quarters, menu, appState, weeks, surveys, interventions, checkIns, users, summaries }),
  )

describe('scripts/seed.ts (npm run db:seed)', () => {
  it('seeds a freshly migrated, empty database, and a second run says nothing changed', { timeout: 240_000 }, async () => {
    const url = await scratchDatabase({ migrated: true })
    const where = `${databaseName(url)} on the local cluster`
    expect(await withDb(url, counts)).toMatchObject({ units: 0, appState: 0, weeks: 0, users: 0 })

    const first = await run('npx tsx scripts/seed.ts', on(url, { SEED_PROFILE: 'development' }))
    expect(first.code, first.output).toBe(0)
    expect(first.output).toMatch(new RegExp(`Seeded ${where} \\(development profile\\): reference content; \\d+ team-weeks, \\d+ surveys, \\d+ interventions, \\d+ check-ins; 1 account; 1 approved leadership summary\\.`))
    const seeded = await withDb(url, counts)
    expect(seeded).toMatchObject({ appState: 1, users: 1, summaries: 1 })
    for (const table of ['units', 'teams', 'quarters', 'menu', 'weeks', 'surveys', 'interventions', 'checkIns'] as const) expect(seeded[table], table).toBeGreaterThan(0)

    const second = await run('npx tsx scripts/seed.ts', on(url, { SEED_PROFILE: 'development' }))
    expect(second.code, second.output).toBe(0)
    expect(second.output).toContain(`${where} is already seeded; nothing changed.`)
    expect(await withDb(url, counts)).toEqual(seeded)

    // A database left half-seeded is reported, not patched.
    await withDb(url, (db) => db.checkIn.deleteMany())
    const partly = await run('npx tsx scripts/seed.ts', on(url, { SEED_PROFILE: 'development' }))
    expect(partly.code).not.toBe(0)
    expect(partly.output).toContain(`${where} is partly seeded (synthetic data:`)
    expect(partly.output).toContain('npm run reset-db')
    expect(await withDb(url, (db) => db.checkIn.count())).toBe(0)
  })

  describe('under the production profile, which seeds no account', () => {
    let url = ''
    let output = ''
    it('changes nothing in a database already seeded', { timeout: 120_000 }, async () => {
      url = await scratchCopy()
      // The template as a production-profile seed leaves it: the data, and no account.
      await withDb(url, (db) => db.user.deleteMany())
      const before = await withDb(url, counts)
      const r = await run('npx tsx scripts/seed.ts', on(url, { SEED_PROFILE: 'production' }))
      expect(r.code, r.output).toBe(0)
      output = r.output
      expect(await withDb(url, counts)).toEqual(before)
    })

    // Under the production profile no account is seeded, so a second run has nothing to report.
    it('says that nothing changed', () => {
      expect(output).toContain(`${databaseName(url)} on the local cluster is already seeded; nothing changed.`)
    })
  })
})

describe('scripts/reset-db.ts (npm run reset-db)', () => {
  const REMOTE = 'postgresql://someone:not-a-real-password@db.example.invalid:5432/x'

  it('refuses a database on another server without --remote, naming it without its password', { timeout: 60_000 }, async () => {
    const r = await run('npx tsx scripts/reset-db.ts', on(REMOTE))
    expect(r.code).toBe(1)
    expect(r.output).toContain('DATABASE_URL names postgresql://someone@db.example.invalid:5432/x, which is not the local cluster.')
    expect(r.output).toContain('--remote')
    expect(r.output).not.toContain('not-a-real-password')
  })

  it('fails on a server it cannot reach, even with --remote, without printing the password', { timeout: 90_000 }, async () => {
    const r = await run('npx tsx scripts/reset-db.ts --remote', on(REMOTE))
    expect(r.code).not.toBe(0)
    expect(r.output).not.toContain('not-a-real-password')
  })
})

describe('scripts/import-sqlite.ts', () => {
  /** The database the import below filled, for the check after it. */
  let imported = ''

  it('copies a SQLite database into a fresh, migrated one, booleans and timestamps included, and ids continue after it', { timeout: 180_000 }, async () => {
    // A small database as the SQLite app stored it: Prisma's DDL, booleans as 0 and 1, timestamps as ISO text (as its
    // adapter wrote them) or epoch milliseconds, and ids with gaps. Row 9's detail holds a NUL, which SQLite kept and
    // PostgreSQL text cannot hold; it is written in SQL, as better-sqlite3 stored such a string whole.
    const dir = mkdtempSync(join(tmpdir(), 'impactloop-import-'))
    const file = join(dir, 'before-postgres.db')
    const lastLogin = Date.parse('2026-11-02T15:45:30.250Z')
    try {
      const lite = new DatabaseSync(file)
      lite.exec(`
        CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "email" TEXT NOT NULL, "name" TEXT NOT NULL, "role" TEXT NOT NULL, "passwordHash" TEXT NOT NULL,
          "active" BOOLEAN NOT NULL DEFAULT true, "allRoles" BOOLEAN NOT NULL DEFAULT false, "noticeAcceptedAt" DATETIME, "lastLoginAt" DATETIME, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE "AuditLog" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "userId" INTEGER, "action" TEXT NOT NULL, "target" TEXT, "detail" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE);`)
      const user = lite.prepare('INSERT INTO "User" VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      user.run(3, 'ana.import@example.com', 'Ana Import', 'hrbp', 'not-a-real-hash', 1, 0, '2026-11-03T07:13:20.011+00:00', null, '2026-10-27T04:07:11.000+00:00')
      user.run(7, 'ben.import@example.com', 'Ben Import', 'manager', 'not-a-real-hash', 0, 1, null, lastLogin, '2026-10-28T09:30:00.500+00:00')
      const audit = lite.prepare('INSERT INTO "AuditLog" VALUES (?, ?, ?, ?, ?, ?)')
      audit.run(5, 3, 'sign-in', null, '{"role":"hrbp"}', '2026-11-03T07:13:21.133+00:00')
      lite.exec(`INSERT INTO "AuditLog" VALUES (9, 7, 'sign-out', NULL, 'a NUL' || char(0) || ' inside', '2026-11-03T08:00:00.000+00:00')`)
      audit.run(12, null, 'ai spending alert', '2026-11', null, '2026-11-03T09:00:00.000+00:00')
      expect((lite.prepare(`SELECT length(CAST("detail" AS BLOB)) AS bytes FROM "AuditLog" WHERE "id" = 9`).get() as { bytes: number }).bytes).toBe(13)
      lite.close()

      const url = await scratchDatabase({ migrated: true })
      imported = url
      const r = await run(`npx tsx scripts/import-sqlite.ts "${file}"`, on(url))
      expect(r.code, r.output).toBe(0)
      expect(r.output).toContain(`into ${databaseName(url)} on this computer:`)
      expect(r.output).toContain('User 2')
      expect(r.output).toContain('AuditLog 3')

      await withDb(url, async (db) => {
        const users = await db.user.findMany({ orderBy: { id: 'asc' } })
        expect(users.map((u) => ({ id: u.id, email: u.email, active: u.active, allRoles: u.allRoles, noticeAcceptedAt: u.noticeAcceptedAt?.toISOString() ?? null, lastLoginAt: u.lastLoginAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString() }))).toEqual([
          { id: 3, email: 'ana.import@example.com', active: true, allRoles: false, noticeAcceptedAt: '2026-11-03T07:13:20.011Z', lastLoginAt: null, createdAt: '2026-10-27T04:07:11.000Z' },
          { id: 7, email: 'ben.import@example.com', active: false, allRoles: true, noticeAcceptedAt: null, lastLoginAt: '2026-11-02T15:45:30.250Z', createdAt: '2026-10-28T09:30:00.500Z' },
        ])
        const audits = await db.auditLog.findMany({ orderBy: { id: 'asc' } })
        expect(audits.map((a) => ({ id: a.id, userId: a.userId, action: a.action, target: a.target, createdAt: a.createdAt.toISOString() }))).toEqual([
          { id: 5, userId: 3, action: 'sign-in', target: null, createdAt: '2026-11-03T07:13:21.133Z' },
          { id: 9, userId: 7, action: 'sign-out', target: null, createdAt: '2026-11-03T08:00:00.000Z' },
          { id: 12, userId: null, action: 'ai spending alert', target: '2026-11', createdAt: '2026-11-03T09:00:00.000Z' },
        ])
        expect(audits[0].detail).toBe('{"role":"hrbp"}')
        expect(audits[1].detail).toMatch(/^a NUL/)
        expect(audits[1].detail).not.toContain('\u0000')
        expect(audits[2].detail).toBeNull()
        // Nothing else was written.
        expect(await counts(db)).toMatchObject({ units: 0, teams: 0, appState: 0, weeks: 0, summaries: 0, users: 2 })

        // Each id sequence continues after the largest id copied, and a table the file did not have starts at 1.
        expect((await db.user.create({ data: { email: 'cara.import@example.com', name: 'Cara Import', role: 'leader', passwordHash: 'not-a-real-hash' } })).id).toBe(8)
        expect((await db.auditLog.create({ data: { action: 'after the import' } })).id).toBe(13)
        expect((await db.notification.create({ data: { userId: 3, kind: 'reset', text: 'After the import.' } })).id).toBe(1)
      })

      // The target must be empty: a second import is refused and changes nothing.
      const again = await run(`npx tsx scripts/import-sqlite.ts "${file}"`, on(url))
      expect(again.code).toBe(1)
      expect(again.output).toContain('is not empty')
      expect(await withDb(url, (db) => db.user.count())).toBe(3)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // Node's SQLite reader cuts text at a NUL, so the import reads text columns as bytes (scripts/import-sqlite.ts).
  it('keeps the text after a NUL character, taking out only the NUL', async () => {
    expect(imported).not.toBe('')
    const row = await withDb(imported, (db) => db.auditLog.findUniqueOrThrow({ where: { id: 9 } }))
    expect(row.detail).toBe('a NUL inside')
  })
})
