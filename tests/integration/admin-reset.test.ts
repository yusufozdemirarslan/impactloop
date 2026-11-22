// An administrator's reset (POST /api/admin/reset, FR-16) on the deployment: the example leadership summary comes back
// where the seed profile has it (cfg.seedProfile, SEED_PROFILE), whatever APP_ENV says, as the deployed demo runs with
// APP_ENV=production and SEED_PROFILE=development (DEPLOYMENT.md). The data revision moves once more after the last
// reseeded row, so a server instance that read the tables halfway through the reseed rebuilds its engine.
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Db } from '../../server/db'
import type { Config } from '../../server/env'
import { seedExampleSummary } from '../../server/services/seed'
import { BANNED_PHRASES, RULE_VERSION } from '../../shared/domain'
import { EMAIL, startApp } from '../helpers/app'
import { FakeLlm } from '../helpers/fake-llm'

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

/** Every request saves its session and counts its rate limit; neither is the demo's data. */
const isDataWrite = (w: string) => !/^(Session|RateLimit)\./.test(w)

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
      const r = await log.during(() => admin.post('/api/admin/reset', { confirm: 'RESET' }))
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
      const r = await log.during(() => admin.post('/api/admin/reset', { confirm: 'RESET' }))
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

  it('puts back a risk, a library entry, a withdrawal, the modes and conversations, and without the confirm field writes nothing', { timeout: 180_000 }, async () => {
    const log = writeLog()
    const app = await startApp({ wrapDb: log.wrapDb })
    try {
      const reviewer = await app.as(EMAIL.reviewer)
      const admin = await app.as(EMAIL.admin)
      const registers = async () => ({
        risks: await app.db.risk.findMany({ omit: { updatedAt: true }, orderBy: { id: 'asc' } }),
        library: await app.db.libraryEntry.findMany({ omit: { updatedAt: true }, orderBy: { id: 'asc' } }),
        withdrawals: await app.db.playbookWithdrawal.count(),
        modes: await app.db.appState.findUniqueOrThrow({ where: { id: 1 }, select: { limitToDescriptions: true, pauseVerdicts: true, pauseActions: true } }),
      })
      const seeded = await registers()
      expect(seeded.withdrawals).toBe(0)
      expect(seeded.modes).toEqual({ limitToDescriptions: false, pauseVerdicts: false, pauseActions: false })

      expect((await reviewer.patch('/api/risks/R-05', { status: 'Correction active', reviewDate: '2027-02-15' })).status).toBe(200)
      expect((await admin.patch('/api/library/L-01', { title: 'An edited title' })).status).toBe(200)
      expect((await reviewer.post('/api/playbook/withdrawals', { type: 'Coaching', function: 'Customer service', reason: 'Checking an outlier.' })).status).toBe(201)
      expect((await reviewer.patch('/api/reviewer-modes', { limitToDescriptions: true, pauseVerdicts: true, pauseActions: true })).status).toBe(200)
      const { id: userId } = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
      const turn = { userId, conversationId: randomUUID(), question: 'How is Mortgage Servicing?', answerType: 'general', answer: '{}', model: 'fake-model', toolsCalled: '[]', latencyMs: 1, checkStatus: 'passed' }
      const { id: queryId } = await app.db.agentQuery.create({ data: { ...turn, cacheKey: 'reset-open' } })
      // A conversation its asker deleted (D171) is kept for reviewers until now; a reset removes it too.
      await app.db.agentQuery.create({ data: { ...turn, cacheKey: 'reset-deleted', deletedAt: new Date() } })
      await app.db.answerFeedback.create({ data: { queryId, userId, rating: 'down' } })
      await app.db.reviewItem.create({ data: { queryId, reason: 'Flagged', dueBy: '2026-10-29' } })
      for (const kind of ['review', 'flag', 'ai-spend']) await app.db.notification.create({ data: { userId, kind, text: `A ${kind} notice.` } })
      const report = await app.db.testReport.create({ data: { kind: 'Integration suite (FR-25)', passed: true, summary: '{}' } })
      await app.db.aiSpend.create({ data: { month: '2099-01', usd: 1 } })
      await app.db.appState.update({ where: { id: 1 }, data: { ruleVersion: 'Rules v0.9' } })
      const epoch = (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).actionEpoch
      const edited = await registers()
      expect(edited).not.toEqual(seeded)

      // Refused and nothing written, for a missing or a wrong field.
      const revision = await revisionOf(app.db)
      for (const body of [undefined, { confirm: 'reset' }, { confirm: true }]) {
        const refused = await log.during(() => admin.req('POST', '/api/admin/reset', body))
        expect(refused.status, refused.text).toBe(400)
        for (const p of BANNED_PHRASES) expect(refused.json.error).not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
      }
      expect(log.writes.filter(isDataWrite)).toEqual([])
      expect(await registers()).toEqual(edited)
      expect(await revisionOf(app.db)).toBe(revision)
      expect(await app.db.agentQuery.count()).toBe(2)

      const r = await admin.post('/api/admin/reset', { confirm: 'RESET' })
      expect(r.status, r.text).toBe(200)
      for (const p of BANNED_PHRASES) expect(r.json.message).not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
      expect(await registers()).toEqual(seeded)
      expect(await revisionOf(app.db)).toBeGreaterThan(revision)
      expect(await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ ruleVersion: RULE_VERSION, actionEpoch: epoch + 1 })
      expect([await app.db.agentQuery.count(), await app.db.answerFeedback.count(), await app.db.reviewItem.count()]).toEqual([0, 0, 0])
      expect(await app.db.notification.count({ where: { kind: { in: ['review', 'flag'] } } })).toBe(0)

      // Kept: accounts (the admin is still signed in), AI spending, its notice, test reports and the audit log.
      expect(await app.db.notification.count({ where: { kind: 'ai-spend' } })).toBe(1)
      expect(await app.db.testReport.findUnique({ where: { id: report.id } })).not.toBeNull()
      expect(await app.db.aiSpend.findUnique({ where: { month: '2099-01' } })).not.toBeNull()
      expect(await app.db.auditLog.count({ where: { action: { in: ['update risk', 'edit library entry', 'reset data'] } } })).toBeGreaterThanOrEqual(3)

      // A second call without the field, on the restored data, changes nothing either.
      const afterReset = await revisionOf(app.db)
      log.writes.length = 0
      const second = await log.during(() => admin.post('/api/admin/reset'))
      expect(second.status, second.text).toBe(400)
      expect(log.writes.filter(isDataWrite)).toEqual([])
      expect(await registers()).toEqual(seeded)
      expect(await revisionOf(app.db)).toBe(afterReset)
    } finally {
      await app.close()
    }
  })

  describe('a question in flight when a reset lands', () => {
    /** Runs `during` just before a turn is stored, or just after with `when: 'after'`, once. */
    let armed: { when: 'before' | 'after'; during: () => Promise<void> } | null = null
    const onStore = (db: Db) =>
      db.$extends({
        query: {
          agentQuery: {
            async create({ args, query }) {
              const step = armed
              armed = null
              if (step?.when === 'before') await step.during()
              const row = await query(args)
              if (step?.when === 'after') await step.during()
              return row
            },
          },
        },
      }) as unknown as Db
    const QUESTION = { question: 'How are things going overall?' }
    const REFUSED = { status: 502, json: { code: 'NO_ANSWER' } }

    it('leaves no turn behind and no review item, on a fresh answer and on a stored copy', { timeout: 180_000 }, async () => {
      const app = await startApp({ llm: new FakeLlm(), wrapDb: onStore })
      try {
        const asker = await app.as(EMAIL.hrbp)
        const admin = await app.as(EMAIL.admin)
        const reset = async () => expect((await admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
        const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
        try {
          armed = { when: 'before', during: reset }
          expect(await asker.post('/api/ask', QUESTION)).toMatchObject(REFUSED)
          expect([await app.db.agentQuery.count(), await app.db.reviewItem.count()]).toEqual([0, 0])

          // Answered once with nothing in the way, and kept.
          expect((await asker.post('/api/ask', QUESTION)).status).toBe(200)
          expect(await app.db.agentQuery.count()).toBe(1)

          armed = { when: 'before', during: reset }
          expect(await asker.post('/api/ask', QUESTION)).toMatchObject(REFUSED)
          expect(await app.db.agentQuery.count()).toBe(0)
        } finally {
          spy.mockRestore()
        }
      } finally {
        await app.close()
      }
    })

    it('waits for a reset still running, and a turn stored during it goes too', { timeout: 60_000 }, async () => {
      const app = await startApp({ llm: new FakeLlm(), wrapDb: onStore })
      try {
        const asker = await app.as(EMAIL.hrbp)
        let finish!: () => void
        const finished = new Promise<void>((resolve) => (finish = resolve))
        let running: Promise<unknown> = Promise.resolve()
        let lockHeld!: () => void
        const held = new Promise<void>((resolve) => (lockHeld = resolve))
        // As a reset does: the row is locked first, and the epoch moves only when it commits, well after the turn is stored.
        armed = {
          when: 'after',
          during: async () => {
            running = app.db.$transaction(async (tx) => {
              await tx.$queryRaw`SELECT id FROM "AppState" WHERE id = 1 FOR UPDATE`
              lockHeld()
              await finished
              await tx.appState.update({ where: { id: 1 }, data: { actionEpoch: { increment: 1 } } })
            })
            await held
          },
        }
        const answering = asker.post('/api/ask', QUESTION)
        let settled = false
        void answering.then(() => (settled = true))
        await held
        await new Promise((resolve) => setTimeout(resolve, 500))
        expect(settled, 'the answer waits for the reset to commit').toBe(false)
        finish()
        await running
        expect(await answering).toMatchObject(REFUSED)
        expect(await app.db.agentQuery.count()).toBe(0)
      } finally {
        await app.close()
      }
    })

    it('an ordinary revision bump held open neither waits nor drops the turn', { timeout: 60_000 }, async () => {
      const app = await startApp({ llm: new FakeLlm(), wrapDb: onStore })
      try {
        const asker = await app.as(EMAIL.hrbp)
        let finish!: () => void
        const finished = new Promise<void>((resolve) => (finish = resolve))
        let running: Promise<unknown> = Promise.resolve()
        armed = {
          when: 'after',
          during: () =>
            new Promise<void>((bumped) => {
              running = app.db.$transaction(async (tx) => {
                await app.services.data.bump(tx)
                bumped()
                await finished
              })
            }),
        }
        const r = await asker.post('/api/ask', QUESTION)
        finish()
        await running
        expect(r.status, r.text).toBe(200)
        expect(await app.db.agentQuery.count()).toBe(1)
      } finally {
        await app.close()
      }
    })
  })
})
