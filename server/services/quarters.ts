// Quarterly data updates (FR-16): "Add next quarter" validates and loads a prepared bundle,
// moves the current date, reassesses everything and notifies users. "Reset demo data" restores the original
// data, the registers and the reviewer modes, removes conversations, and keeps accounts, test reports and audit logs.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { briefingNotice } from '../../shared/briefing'
import { quarterById } from '../../shared/calendar'
import { RULE_VERSION } from '../../shared/domain'
import type { Assessment } from '../../shared/types'
import { parseCsv } from '../data/csv'
import { LOAD_CHECKS, checkTable, type BundleManifest, type CheckResult } from '../data/contract'
import { CURRENT_DATE } from '../data/generator'
import type { NoticeKind, Services } from '.'
import { appNow, onAppDate } from './clock'
import { seedExampleSummary, seedLibraryAndRisks, seedMenu, seedOriginalData, surveyRecord, weekRecord } from './seed'

export const BUNDLE_DIR = join('data', 'quarters')

export async function nextPreparedQuarter(s: Services) {
  const st = await s.data.state()
  const next = await s.db.quarter.findFirst({ where: { loaded: false, id: { gt: st.loadedThrough } }, orderBy: { id: 'asc' } })
  if (!next) return null
  return { id: next.id, label: next.label, arrives: next.arrives, prepared: existsSync(join(BUNDLE_DIR, next.id, 'manifest.json')) }
}

/** Runs the seven checks on a bundle directory without loading it. */
export async function checkBundle(s: Services, dir: string, quarterId: string) {
  const teams = new Set((await s.db.team.findMany({ select: { id: true } })).map((t) => t.id))
  const ivs = new Set((await s.db.intervention.findMany({ select: { id: true } })).map((t) => t.id))
  const results = new Map<string, CheckResult>(LOAD_CHECKS.map((c) => [c, { check: c, passed: true, errors: [] }]))
  const fail = (check: (typeof LOAD_CHECKS)[number], msg: string) => {
    const r = results.get(check)!
    r.passed = false
    r.errors.push(msg)
  }
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(manifestPath)) {
    fail('Required fields present', 'The quarter bundle has no manifest.json.')
    return { results: [...results.values()], tables: null }
  }
  let manifest: BundleManifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    fail('Valid values', 'manifest.json is not valid JSON.')
    return { results: [...results.values()], tables: null }
  }
  if (manifest.synthetic !== true) fail('Synthetic marker', 'The manifest does not mark this data as synthetic, so it cannot be loaded.')
  if (manifest.quarter !== quarterId) fail('Quarter order', `This bundle is for ${manifest.quarter}, but the next quarter to add is ${quarterId}.`)
  const tables: Record<string, ReturnType<typeof parseCsv>> = {}
  for (const [file, table] of [['team_weeks.csv', 'team_weeks'], ['team_quarter_surveys.csv', 'team_quarter_surveys'], ['check_ins.csv', 'check_ins']] as const) {
    const path = join(dir, file)
    if (!existsSync(path)) {
      fail('Required fields present', `${file} is missing from the bundle.`)
      continue
    }
    const parsed = parseCsv(readFileSync(path, 'utf8'))
    tables[table] = parsed
    for (const r of checkTable(table, parsed.columns, parsed.rows, { knownTeams: teams, quarterId: table === 'team_quarter_surveys' ? quarterId : undefined, knownInterventions: table === 'check_ins' ? ivs : undefined })) {
      if (!r.passed) for (const e of r.errors) fail(r.check as (typeof LOAD_CHECKS)[number], e)
    }
  }
  const q = quarterById(quarterId)!
  const lastLoaded = (await s.db.teamWeek.aggregate({ _max: { weekStart: true } }))._max.weekStart
  for (const w of tables.team_weeks?.rows ?? []) {
    if (w.week_start >= q.arrives) {
      fail('Quarter order', `team_weeks.csv has a week (${w.week_start}) after ${q.label} ends.`)
      break
    }
    if (lastLoaded && w.week_start <= lastLoaded) {
      fail('Quarter order', `team_weeks.csv has a week (${w.week_start}) that is not after the latest loaded week (${lastLoaded}). A quarter only adds new weeks.`)
      break
    }
  }
  return { results: [...results.values()], tables }
}

/**
 * Said when the quarter an add names is no longer the next one, or another add loaded it meanwhile (govern-2), in D97's
 * words for a stale tab.
 */
export const QUARTER_CHANGED = 'The quarterly data changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.'

/** Thrown inside the load's transaction when another add has claimed the quarter first, which undoes the load. */
class QuarterTaken extends Error {}
/** Thrown inside the load's transaction when a change was saved after E4's engine was built, which undoes the load. */
class RevisionMoved extends Error {}

/** What a result kept as history holds (E4): only what the rules showed, never a figure beyond its confidence reasons. */
const snapshotOf = (a: Assessment, quarterId: string) => ({ interventionId: a.interventionId, quarterId, state: a.state, stateLabel: a.stateLabel, label: a.label ?? null, tier: a.tier, confidence: a.confidence ?? null, reasons: a.confidenceReasons, completion: a.completion, isFinal: a.isFinal, ruleVersion: RULE_VERSION })

/**
 * Loads the next prepared quarter. `expected` is the quarter the confirmation named (govern-2): when it is no longer the
 * next one, nothing is loaded. Without it, whatever quarter is next is loaded, as the scripts and tests ask.
 */
export async function addNextQuarter(s: Services, userId: number, dirOverride?: string, expected?: string) {
  // Read before `next`: a reset or another add since then moves it, and the load below refuses (server-1).
  const { actionEpoch } = await s.data.state()
  const next = await nextPreparedQuarter(s)
  if (expected !== undefined && next?.id !== expected) return { ok: false as const, status: 409, error: QUARTER_CHANGED }
  if (!next) return { ok: false as const, status: 409, error: 'There is no prepared quarter left to add.' }
  const dir = dirOverride ?? join(BUNDLE_DIR, next.id)
  const { results, tables } = await checkBundle(s, dir, next.id)
  const failed = results.filter((r) => !r.passed)
  // Administration's load history shows each load on the app's clock (UX-04): a rejected load leaves the date where it
  // is, an added quarter is stamped on the date it moves to.
  if (failed.length || !tables) {
    // An add that loaded this quarter while its bundle was checked fails the order check here; that is no rejection of the
    // bundle, so none is recorded (govern-2).
    if (await s.db.quarter.count({ where: { id: next.id, loaded: true } })) return { ok: false as const, status: 409, error: QUARTER_CHANGED }
    await s.db.dataLoad.create({ data: { quarterId: next.id, action: 'add', status: 'rejected', checks: JSON.stringify(results), errors: failed.flatMap((f) => f.errors).join('\n'), userId, createdAt: await appNow(s.db) } })
    return { ok: false as const, status: 422, error: `${next.label} was not loaded. Fix the problems below and try again.`, checks: results }
  }
  const q = quarterById(next.id)!
  const loadedAt = onAppDate(q.arrives)
  for (let tries = 1; ; tries++) {
    // E4's results as they stand before this load, built here: while the transaction below holds the lock every write
    // waits on, holding a connection each, it uses no connection but its own.
    const { dataRevision } = await s.data.state()
    const before = await s.data.engine()
    try {
      await s.db.$transaction(async (tx) => {
        // Waits for a reset in progress (it holds this row), so an add never lands between a reset's delete and its reseed.
        const [locked] = await tx.$queryRaw<{ dataRevision: number; actionEpoch: number }[]>`SELECT "dataRevision", "actionEpoch" FROM "AppState" WHERE id = 1 FOR UPDATE`
        // A reset or another add since `next` was chosen: it may no longer follow the quarter loaded last (server-1).
        if (locked.actionEpoch !== actionEpoch) throw new QuarterTaken()
        // The first write decides, never the read above: of two adds of one quarter sent at once, only one finds it not yet
        // loaded; the other waits for it, then finds the quarter loaded and loads nothing (govern-2).
        const claimed = await tx.quarter.updateMany({ where: { id: next.id, loaded: false }, data: { loaded: true, loadedAt } })
        if (!claimed.count) throw new QuarterTaken()
        // Every other change moves the revision under this lock, so an unchanged one means none saved since the engine above was built.
        if (locked.dataRevision !== dataRevision) throw new RevisionMoved()
        await tx.resultSnapshot.createMany({ data: [...before.interventions.keys()].map((id) => snapshotOf(before.assess(id), next.id)) })
        await tx.teamWeek.createMany({ data: tables.team_weeks.rows.map(weekRecord) })
        await tx.teamQuarter.createMany({ data: tables.team_quarter_surveys.rows.map(surveyRecord) as never })
        for (const r of tables.check_ins.rows) {
          if (!r.recorded_date) continue
          await tx.checkIn.updateMany({ where: { interventionId: r.intervention_id, dueDate: r.due_date, recordedDate: null }, data: { recordedDate: r.recorded_date, response: r.response || null } })
        }
        await tx.appState.update({ where: { id: 1 }, data: { loadedThrough: next.id, currentDate: q.arrives, dataRevision: { increment: 1 }, actionEpoch: { increment: 1 } } })
        await tx.dataLoad.create({ data: { quarterId: next.id, action: 'add', status: 'loaded', checks: JSON.stringify(results), userId, createdAt: loadedAt } })
      })
      break
    } catch (e) {
      // A change saved since the engine was built: build it again and retry, a few times, then say the data changed.
      if (e instanceof RevisionMoved && tries < 3) continue
      // A quarter's weeks already stored (P2002) mean another add got there first, as the claim does.
      if (e instanceof QuarterTaken || e instanceof RevisionMoved || (e as { code?: string }).code === 'P2002') return { ok: false as const, status: 409, error: QUARTER_CHANGED }
      throw e
    }
  }
  await s.notifyEveryone('quarter', `${q.label} results arrived. Every intervention was reassessed; check-ins due now count as on time if recorded before the next quarter is added.`)
  // The clock moves only here and at a reset, so the briefing needs no scheduled job (F8): one notice per account that
  // asks Loopy, the all-roles account (D35) once, opening the quarter's briefing, which is read live from the rules (C2).
  await s.notify([...new Set([...(await s.roleHolders('hrbp')), ...(await s.roleHolders('manager'))])], 'briefing', briefingNotice(q.label), `/ask?briefing=${next.id}`)
  await s.audit(userId, 'add quarter', next.id)
  return { ok: true as const, quarter: next.id, label: q.label, currentDate: q.arrives, checks: results }
}

/**
 * The notices about what a reset removes: added quarters and their briefings (C2), reminders sent again (G2), interventions logged since, approved
 * leadership summaries, and Ask answers with their flags and reviews. They go with it, so no bell keeps a quarter's
 * arrival dated after the restored current date, a logged entry whose id a new entry takes again (B19), or a link to a
 * conversation that is gone.
 */
export const RESET_REMOVES = ['quarter', 'logged', 'summary', 'review', 'flag', 'briefing', 'reminder'] as const satisfies readonly NoticeKind[]

/**
 * Restores the original data, with the example leadership summary where the seed profile has it (R-08; SEED_PROFILE,
 * server/env.ts), the risk register, the library and the playbook's withdrawals, turns the reviewer modes off and deletes
 * every conversation. Keeps accounts, the audit log, test reports, AI spending and sessions. The delete and the reseed are
 * one transaction, so a failure leaves the data as it was; it starts by locking the app state row, so two resets (or a
 * reset and a quarter add) run one after the other instead of mixing their rows. The revision only ever goes up, as the
 * engine cache and stored answers are keyed on it, and moves again once the example summary is in.
 */
export async function resetData(s: Services, userId: number) {
  await s.db.$transaction(
    async (tx) => {
      const [{ actionEpoch }] = await tx.$queryRaw<{ actionEpoch: number }[]>`SELECT "actionEpoch" FROM "AppState" WHERE id = 1 FOR UPDATE`
      await tx.checkIn.deleteMany()
      await tx.interventionChange.deleteMany()
      await tx.intervention.deleteMany()
      await tx.teamWeek.deleteMany()
      await tx.teamQuarter.deleteMany()
      await tx.leadershipSummary.deleteMany()
      await tx.menuOption.deleteMany()
      await tx.risk.deleteMany()
      await tx.libraryEntry.deleteMany()
      await tx.playbookWithdrawal.deleteMany()
      // E4: earlier results describe entries and quarters the reset takes back (FR-16 keeps no history of them).
      await tx.resultSnapshot.deleteMany()
      // Ratings, flags and review items go with their answers (onDelete: Cascade).
      await tx.agentQuery.deleteMany()
      await tx.notification.deleteMany({ where: { kind: { in: [...RESET_REMOVES] } } })
      await tx.quarter.updateMany({ data: { loaded: false, loadedAt: null } })
      await tx.quarter.updateMany({ where: { id: { lte: '2026Q3' } }, data: { loaded: true } })
      await tx.appState.update({ where: { id: 1 }, data: { currentDate: CURRENT_DATE, loadedThrough: '2026Q3', ruleVersion: RULE_VERSION, limitToDescriptions: false, pauseVerdicts: false, pauseActions: false, dataRevision: { increment: 1 }, actionEpoch: actionEpoch + 1, resetEpoch: actionEpoch + 1 } })
      await seedMenu(tx)
      await seedLibraryAndRisks(tx)
      await seedOriginalData(tx)
    },
    // About 10,000 rows go back in: far more than an ordinary write's 20 s budget on a waking Neon compute.
    { timeout: 120_000 },
  )
  await seedExampleSummary(s.db, s.cfg.seedProfile)
  await s.data.bump()
  await s.db.dataLoad.create({ data: { action: 'reset', status: 'loaded', checks: '[]', userId, createdAt: onAppDate(CURRENT_DATE) } })
  await s.audit(userId, 'reset data')
  await s.notifyEveryone('reset', 'The data was reset to the original synthetic data.')
}
