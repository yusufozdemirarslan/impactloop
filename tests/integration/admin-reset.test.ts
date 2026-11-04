// An administrator's reset (POST /api/admin/reset, FR-16) on the deployment: the example leadership summary comes back
// where the seed profile has it (cfg.seedProfile, SEED_PROFILE), whatever APP_ENV says, as the deployed demo runs with
// APP_ENV=production and SEED_PROFILE=development (DEPLOYMENT.md). The data revision moves once more after the last
// reseeded row, so a server instance that read the tables halfway through the reseed rebuilds its engine.
import { describe, expect, it } from 'vitest'
import type { Db } from '../../server/db'
import type { Config } from '../../server/env'
import { seedExampleSummary } from '../../server/services/seed'
import { EMAIL, startApp } from '../helpers/app'

const WRITES = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany'])
/** The tables a reset reseeds: the engine's data, the menu and the example summary. */
const RESEEDED = /^(TeamWeek|TeamQuarter|Intervention|CheckIn|InterventionChange|MenuOption|LeadershipSummary)\./

/** Records every write the app makes, in order, while recording is on. */
function writeLog() {
  const writes: string[] = []
  let on = false
  const wrapDb = (db: Db) =>
    db.$extends({
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            if (on && WRITES.has(operation)) writes.push(`${model}.${operation}`)
            return query(args)
          },
        },
      },
    }) as unknown as Db
  return {
    wrapDb,
    writes,
    async during<T>(fn: () => Promise<T>) {
      on = true
      try {
        return await fn()
      } finally {
        on = false
      }
    },
  }
}

/** Starts an app with COOKIE_SECURE=false while createApp reads it, so a production app keeps its cookie over plain HTTP. */
async function startPlainHttp(cfg: Partial<Config>, wrapDb: (db: Db) => Db) {
  const saved = process.env.COOKIE_SECURE
  process.env.COOKIE_SECURE = 'false'
  try {
    return await startApp({ cfg, wrapDb })
  } finally {
    if (saved === undefined) delete process.env.COOKIE_SECURE
    else process.env.COOKIE_SECURE = saved
  }
}

const revisionOf = async (db: Db) => (await db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision

describe('POST /api/admin/reset', () => {
  it('recreates the example summary under the development seed profile, even with APP_ENV production, and moves the revision after the reseed', { timeout: 180_000 }, async () => {
    const log = writeLog()
    const app = await startPlainHttp({ appEnv: 'production', seedProfile: 'development', sessionSecret: 'a-production-session-secret-of-at-least-32-characters' }, log.wrapDb)
    try {
      expect(app.services.cfg).toMatchObject({ appEnv: 'production', seedProfile: 'development' })
      expect(await seedExampleSummary(app.db, 'development')).toBe(1)
      const example = await app.db.leadershipSummary.findFirstOrThrow()
      const admin = await app.as(EMAIL.admin)
      const before = await revisionOf(app.db)
      const r = await log.during(() => admin.post('/api/admin/reset'))
      expect(r.status, r.text).toBe(200)
      expect(r.json.ok).toBe(true)
      // Deleted with the rest of the data, then made afresh: one approved example, under a new id.
      const after = await app.db.leadershipSummary.findMany({ select: { id: true, status: true, quarterId: true } })
      expect(after.map(({ status, quarterId }) => ({ status, quarterId }))).toEqual([{ status: 'Approved', quarterId: '2026Q3' }])
      expect(after[0].id).not.toBe(example.id)
      expect(log.writes).toContain('LeadershipSummary.create')
      expect(await revisionOf(app.db)).toBeGreaterThan(before)
      // The revision moves after the last reseeded row, not only before the reseed starts.
      const lastReseeded = log.writes.findLastIndex((w) => RESEEDED.test(w))
      expect(lastReseeded).toBeGreaterThan(0)
      expect(log.writes.slice(lastReseeded + 1)).toContain('AppState.update')
    } finally {
      await app.close()
    }
  })

  it('does not recreate it under the test seed profile, even with APP_ENV development', { timeout: 180_000 }, async () => {
    const log = writeLog()
    const app = await startApp({ cfg: { appEnv: 'development', seedProfile: 'test' }, wrapDb: log.wrapDb })
    try {
      expect(await seedExampleSummary(app.db, 'development')).toBe(1)
      const admin = await app.as(EMAIL.admin)
      const before = await revisionOf(app.db)
      const r = await log.during(() => admin.post('/api/admin/reset'))
      expect(r.status, r.text).toBe(200)
      expect(await app.db.leadershipSummary.count()).toBe(0)
      expect(log.writes).not.toContain('LeadershipSummary.create')
      expect(await revisionOf(app.db)).toBeGreaterThan(before)
      // The original data is back.
      expect(await app.db.intervention.count()).toBeGreaterThan(0)
      expect(await app.db.teamWeek.count()).toBeGreaterThan(0)
    } finally {
      await app.close()
    }
  })
})
