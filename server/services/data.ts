// Builds engine input from the database and caches one engine per data revision. Any change to the
// data (a logged intervention, a check-in, an added quarter, a reset) bumps the revision, which every
// server instance reads, so each rebuilds its cached engine after a change made on another.
// Rows are read in a fixed order: PostgreSQL returns them in no particular order (an updated row moves),
// and the engine's float sums and tie-breaks follow input order, so the order SQLite gave is kept.
import { quarterById } from '../../shared/calendar'
import { ITEM_IDS, type FunctionName, type ItemId } from '../../shared/domain'
import { Engine } from '../analysis/engine'
import type { RawData } from '../analysis/types'
import type { Db } from '../db'

/** A confirmed Loopy card's write met a reset or new quarter that landed after its claim (contract section A). */
export class EpochMoved extends Error {}

export class DataService {
  /**
   * Engines by data revision and quarter ('' for the current data), held as promises: requests at the same time share one
   * build, and a slow build of an older revision is stored under its own revision, never as the current one (audit 9).
   */
  private engines = new Map<string, Promise<Engine>>()

  constructor(private db: Db) {}

  state() {
    return this.db.appState.findUniqueOrThrow({ where: { id: 1 } })
  }

  /**
   * A write transaction's first statement: the AppState row lock its bump takes anyway, taken first, in the order a reset
   * and a quarter add lock in, so a write never holds a data row while it waits for them, nor they for it (server-2).
   */
  async lock(tx: Pick<Db, '$queryRaw'>) {
    await tx.$queryRaw`SELECT id FROM "AppState" WHERE id = 1 FOR UPDATE`
  }

  /**
   * Pass the transaction's client when the change is written in one, so the two commit or roll back together. A confirmed
   * Loopy card passes the epoch it claimed under: a reset or a new quarter since then throws, which rolls the change back.
   */
  async bump(db: Pick<Db, 'appState'> = this.db, epoch?: number) {
    const data = { dataRevision: { increment: 1 } }
    if (epoch === undefined) return void (await db.appState.update({ where: { id: 1 }, data }))
    const { count } = await db.appState.updateMany({ where: { id: 1, actionEpoch: epoch }, data })
    if (!count) throw new EpochMoved()
  }

  async raw(throughQuarter?: string): Promise<RawData> {
    const st = await this.state()
    const loadedRows = await this.db.quarter.findMany({ where: { loaded: true }, orderBy: { id: 'asc' } })
    let loaded = loadedRows.map((q) => q.id)
    let currentDate = st.currentDate
    if (throughQuarter && loaded.includes(throughQuarter)) {
      loaded = loaded.filter((q) => q <= throughQuarter)
      const arrives = quarterById(throughQuarter)!.arrives
      if (arrives < currentDate) currentDate = arrives
    }
    const teams = await this.db.team.findMany({ include: { unit: true, department: true }, orderBy: { id: 'asc' } })
    const weeks = await this.db.teamWeek.findMany({ where: { weekStart: { lt: currentDate } }, orderBy: [{ weekStart: 'asc' }, { teamId: 'asc' }] })
    const surveys = await this.db.teamQuarter.findMany({ where: { quarterId: { in: loaded } }, orderBy: [{ quarterId: 'asc' }, { teamId: 'asc' }] })
    // An entry removed the day it was logged (H3) is in no list, result or tool; its check-ins left with it.
    const ivs = await this.db.intervention.findMany({ where: { removedDate: null }, orderBy: { id: 'asc' } })
    const checkIns = await this.db.checkIn.findMany()
    return {
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        unitId: t.unitId,
        unitName: t.unit.name,
        departmentId: t.departmentId,
        departmentName: t.department.name,
        function: t.function as FunctionName,
        nominalHeadcount: t.nominalHeadcount,
      })),
      weeks: weeks.map((w) => ({ ...w })),
      surveys: surveys.map((s) => {
        const rec = s as unknown as Record<string, number | null>
        return {
          teamId: s.teamId,
          quarterId: s.quarterId,
          surveyType: s.surveyType,
          headcount: s.headcount,
          responses: s.responses,
          privacySuppressed: s.privacySuppressed,
          means: Object.fromEntries(ITEM_IDS.map((i) => [i, rec[i.toLowerCase()]])) as Record<ItemId, number | null>,
          sds: Object.fromEntries(ITEM_IDS.map((i) => [i, rec[`${i.toLowerCase()}Sd`]])) as Record<ItemId, number | null>,
        }
      }),
      interventions: ivs
        .filter((iv) => !throughQuarter || iv.startDate <= quarterById(throughQuarter)!.lastDay)
        .map((iv) => ({
          id: iv.id,
          teamId: iv.teamId,
          type: iv.type,
          otherName: iv.otherName,
          playbookCategory: iv.playbookCategory,
          focusItem: iv.focusItem as ItemId,
          outcome: iv.outcome,
          startDate: iv.startDate,
          loggedDate: iv.loggedDate,
          owner: iv.owner,
          checkInWeeks: iv.checkInWeeks,
          stoppedDate: iv.stoppedDate,
          assessedFocusItem: iv.assessedFocusItem as ItemId,
          assessedOutcome: iv.assessedOutcome,
          assessedStartDate: iv.assessedStartDate,
          loggedDuringUse: iv.loggedDuringUse,
          batchId: iv.batchId,
        })),
      checkIns: checkIns.map((c) => ({
        id: c.id,
        interventionId: c.interventionId,
        number: c.number,
        dueDate: c.dueDate,
        recordedDate: c.recordedDate && c.recordedDate <= currentDate ? c.recordedDate : null,
        response: c.recordedDate && c.recordedDate <= currentDate ? c.response : null,
        recordedInApp: c.recordedById !== null,
      })),
      loadedQuarterIds: loaded,
      currentDate,
    }
  }

  private build(revision: number, quarterId: string): Promise<Engine> {
    const key = `${revision}|${quarterId}`
    let engine = this.engines.get(key)
    if (!engine) {
      for (const k of this.engines.keys()) if (Number(k.split('|')[0]) < revision) this.engines.delete(k)
      engine = this.raw(quarterId || undefined).then((raw) => new Engine(raw))
      // A failed read is not kept: the next request tries again.
      engine.catch(() => this.engines.delete(key))
      this.engines.set(key, engine)
    }
    return engine
  }

  /** The engine for the current data, rebuilt only when the data revision changes. */
  async engine(): Promise<Engine> {
    return this.build((await this.state()).dataRevision, '')
  }

  /** The engine as of an earlier loaded quarter (leadership summaries "as of that quarter"). */
  async engineAsOf(quarterId: string): Promise<Engine> {
    const { dataRevision, loadedThrough } = await this.state()
    return quarterId === loadedThrough ? this.engine() : this.build(dataRevision, quarterId)
  }

  async revision() {
    return (await this.state()).dataRevision
  }
}
