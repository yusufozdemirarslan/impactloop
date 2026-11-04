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

export class DataService {
  private cached?: { revision: number; engine: Engine }
  private asOf = new Map<string, Engine>()
  private asOfRevision = -1

  constructor(private db: Db) {}

  state() {
    return this.db.appState.findUniqueOrThrow({ where: { id: 1 } })
  }

  async bump() {
    await this.db.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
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
    const ivs = await this.db.intervention.findMany({ where: { createdAt: { lte: new Date() } }, orderBy: { id: 'asc' } })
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

  /** The engine for the current data, rebuilt only when the data revision changes. */
  async engine(): Promise<Engine> {
    const { dataRevision } = await this.state()
    if (this.cached?.revision === dataRevision) return this.cached.engine
    const engine = new Engine(await this.raw())
    this.cached = { revision: dataRevision, engine }
    return engine
  }

  /** The engine as of an earlier loaded quarter (leadership summaries "as of that quarter"). */
  async engineAsOf(quarterId: string): Promise<Engine> {
    const { dataRevision, loadedThrough } = await this.state()
    if (quarterId === loadedThrough) return this.engine()
    if (this.asOfRevision !== dataRevision) {
      this.asOf.clear()
      this.asOfRevision = dataRevision
    }
    if (!this.asOf.has(quarterId)) this.asOf.set(quarterId, new Engine(await this.raw(quarterId)))
    return this.asOf.get(quarterId)!
  }

  async revision() {
    return (await this.state()).dataRevision
  }
}
