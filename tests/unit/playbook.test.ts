// Organizational playbook (FR-11): verdict counts by intervention type and function, cells of at
// least 4 teams, no subtraction that reveals a hidden cell, withdrawn entries (FR-24), and only
// categorized entries from the original data (FR-01, PRD Section 8).
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { playbook, type PlaybookCell } from '../../server/analysis/reports'
import type { RawData, RawIntervention } from '../../server/analysis/types'
import { rawFromCsv } from '../../server/data/load'
import { FUNCTIONS, MENU_TYPES, OUTCOME_IDS, PLAYBOOK_MIN, VERDICT_LABELS, type FunctionName, type VerdictLabel } from '../../shared/domain'

/** One verdict as the PRD says the playbook counts it: menu types, plus "Other" entries an HR business partner categorized. */
interface Rec {
  type: string
  fn: FunctionName
  outcome: string
  teamId: string
  label: VerdictLabel
  tier: number
  overlap: boolean
}

function verdictRecords(engine: Engine): Rec[] {
  const out: Rec[] = []
  for (const iv of engine.interventions.values()) {
    const category = iv.type === 'Other' ? iv.playbookCategory : iv.type
    if (iv.loggedDuringUse || !category || !(MENU_TYPES as readonly string[]).includes(category)) continue
    const a = engine.assess(iv.id)
    if (a.state !== 'verdict') continue
    out.push({ type: category, fn: engine.teams.get(iv.teamId)!.function, outcome: iv.assessedOutcome, teamId: iv.teamId, label: a.label!, tier: a.tier, overlap: a.overlapIds.length > 0 })
  }
  return out
}

const teamsOf = (recs: Rec[]) => new Set(recs.map((r) => r.teamId)).size
const inCell = (recs: Rec[], c: { type: string; function: string }) => recs.filter((r) => r.type === c.type && r.fn === c.function)
const findCell = (cells: PlaybookCell[], type: string, fn: string) => cells.find((c) => c.type === type && c.function === fn)!
const total = (c: PlaybookCell) => VERDICT_LABELS.reduce((n, l) => n + c.counts[l], 0)
const VIEWS = ['all', ...OUTCOME_IDS]

/** Re-files existing verdicts as "Other" entries an HR business partner categorized. Verdicts do not depend on the category. */
function recategorized(map: Record<string, string>, raw: RawData = rawFromCsv()) {
  for (const iv of raw.interventions) {
    if (!map[iv.id]) continue
    iv.otherName = `Re-filed ${iv.type}`
    iv.type = 'Other'
    iv.playbookCategory = map[iv.id]
  }
  return new Engine(raw)
}

const base = new Engine(rawFromCsv())
const ENGINES: [string, Engine][] = [
  ['original data', base],
  ['after Q4 2026', new Engine(rawFromCsv(['2026Q4']))],
  ['after Q1 2027', new Engine(rawFromCsv(['2026Q4', '2027Q1']))],
  ['after Q2 2027', new Engine(rawFromCsv(['2026Q4', '2027Q1', '2027Q2']))],
  ['after Q3 2027', new Engine(rawFromCsv(['2026Q4', '2027Q1', '2027Q2', '2027Q3']))],
]

// A customer service Coaching cell with three intended outcomes: customer satisfaction (5 teams, as seeded),
// turnover (Credit Limit Services as seeded plus four Workload rebalancing verdicts re-filed as categorized "Other" entries)
// and productivity (Premier Client Services alone).
const mixed = recategorized({ 'IL-0926': 'Coaching', 'IL-0962': 'Coaching', 'IL-0991': 'Coaching', 'IL-0954': 'Coaching' })

describe('FR-11 playbook cells by intervention type and function', () => {
  it('has one cell for every menu type and function', () => {
    const cells = playbook(base, 'all', [])
    expect(cells.map((c) => `${c.type}|${c.function}`)).toEqual(MENU_TYPES.flatMap((t) => FUNCTIONS.map((f) => `${t}|${f}`)))
  })

  it('shows a cell only when verdicts come from at least 4 distinct teams, in every outcome view', () => {
    let shown = 0
    for (const [name, engine] of [...ENGINES, ['mixed-outcome cell', mixed] as [string, Engine]]) {
      const recs = verdictRecords(engine)
      for (const view of VIEWS) {
        for (const cell of playbook(engine, view, [])) {
          const mine = inCell(recs, cell).filter((r) => view === 'all' || r.outcome === view)
          const where = `${name}, ${view}: ${cell.type} / ${cell.function}`
          if (teamsOf(mine) < PLAYBOOK_MIN) expect(cell.suppressed, where).toBe(true)
          if (!cell.suppressed) {
            shown++
            expect(cell.teams, where).toBe(teamsOf(mine))
            expect(cell.teams, where).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
          }
        }
      }
    }
    expect(shown).toBeGreaterThan(10)
  })

  it('counts every verdict by label, with tiers and overlaps, unsuccessful ones included', () => {
    for (const [name, engine] of [...ENGINES, ['mixed-outcome cell', mixed] as [string, Engine]]) {
      const recs = verdictRecords(engine)
      for (const view of VIEWS) {
        for (const cell of playbook(engine, view, []).filter((c) => !c.suppressed)) {
          const mine = inCell(recs, cell).filter((r) => view === 'all' || r.outcome === view)
          const where = `${name}, ${view}: ${cell.type} / ${cell.function}`
          for (const l of VERDICT_LABELS) expect(cell.counts[l], `${where}: ${l}`).toBe(mine.filter((r) => r.label === l).length)
          expect(cell.tier3, where).toBe(mine.filter((r) => r.tier === 3).length)
          expect(cell.tier2, where).toBe(mine.filter((r) => r.tier === 2).length)
          expect(cell.overlaps, where).toBe(mine.filter((r) => r.overlap).length)
          expect(cell.tier2 + cell.tier3, where).toBe(total(cell))
        }
      }
    }
    const shown = playbook(base, 'all', []).filter((c) => !c.suppressed)
    expect(shown.some((c) => c.counts['No meaningful change'] > 0)).toBe(true)
    expect(shown.some((c) => c.counts.Decline > 0)).toBe(true)
    // Small Business Banking's planted "no meaningful change" (IL-1044, work-schedule redesign) is one of its cell's verdicts.
    const h = verdictRecords(base).filter((r) => r.teamId === 'H')
    expect(h).toEqual([expect.objectContaining({ type: 'Work-schedule redesign', fn: 'Customer service', label: 'No meaningful change', tier: 3 })])
    expect(findCell(shown, 'Work-schedule redesign', 'Customer service').teams).toBe(teamsOf(inCell(verdictRecords(base), { type: 'Work-schedule redesign', function: 'Customer service' })))
  })

  it('counts teams, not interventions, toward the minimum of 4', () => {
    // Card disputes Weekly one-on-ones: Wire Fraud Investigations and Stolen Card Services as seeded, plus Wire Fraud Investigations again and Chargeback Operations.
    const threeTeams = recategorized({ 'IL-0916': 'Weekly one-on-ones', 'IL-0918': 'Weekly one-on-ones' })
    const recs = inCell(verdictRecords(threeTeams), { type: 'Weekly one-on-ones', function: 'Card disputes and fraud' })
    expect([recs.length, teamsOf(recs)]).toEqual([4, 3])
    expect(findCell(playbook(threeTeams, 'all', []), 'Weekly one-on-ones', 'Card disputes and fraud').suppressed).toBe(true)

    const fourTeams = recategorized({ 'IL-0916': 'Weekly one-on-ones', 'IL-0918': 'Weekly one-on-ones', 'IL-0900': 'Weekly one-on-ones' })
    const cell = findCell(playbook(fourTeams, 'all', []), 'Weekly one-on-ones', 'Card disputes and fraud')
    expect(cell.suppressed).toBe(false)
    expect(cell.teams).toBe(4)
    expect(total(cell)).toBe(5)
  })
})

describe('FR-11 cells below the minimum show "too few teams" and no numbers', () => {
  it('gives every suppressed cell zero teams and zero counts, tiers and overlaps', () => {
    let suppressed = 0
    for (const [name, engine] of [...ENGINES, ['mixed-outcome cell', mixed] as [string, Engine]]) {
      for (const view of VIEWS) {
        for (const cell of playbook(engine, view, []).filter((c) => c.suppressed)) {
          suppressed++
          const where = `${name}, ${view}: ${cell.type} / ${cell.function}`
          expect(cell.teams, where).toBe(0)
          expect(total(cell), where).toBe(0)
          expect([cell.tier3, cell.tier2, cell.overlaps], where).toEqual([0, 0, 0])
        }
      }
    }
    expect(suppressed).toBeGreaterThan(10)
  })

  it('hides a real cell with verdicts from fewer than 4 teams (Weekly one-on-ones, card disputes and fraud)', () => {
    const recs = inCell(verdictRecords(base), { type: 'Weekly one-on-ones', function: 'Card disputes and fraud' })
    expect(teamsOf(recs)).toBeGreaterThan(0)
    expect(teamsOf(recs)).toBeLessThan(PLAYBOOK_MIN)
    expect(findCell(playbook(base, 'all', []), 'Weekly one-on-ones', 'Card disputes and fraud').suppressed).toBe(true)
  })
})

describe('FR-11 outcome filter: subtraction cannot reveal a hidden cell', () => {
  it('hides an outcome view whose remainder would cover 1 to 3 teams (Coaching, customer service, customer satisfaction)', () => {
    const recs = inCell(verdictRecords(base), { type: 'Coaching', function: 'Customer service' })
    const csat = recs.filter((r) => r.outcome === 'csat')
    const rest = recs.filter((r) => r.outcome !== 'csat')
    expect(teamsOf(csat)).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
    expect(teamsOf(rest)).toBeGreaterThan(0)
    expect(teamsOf(rest)).toBeLessThan(PLAYBOOK_MIN)
    expect(findCell(playbook(base, 'all', []), 'Coaching', 'Customer service').suppressed).toBe(false)
    expect(findCell(playbook(base, 'csat', []), 'Coaching', 'Customer service').suppressed).toBe(true)
  })

  it('leaves a remainder of 0 or at least 4 teams between any shown outcome view and its shown cell', () => {
    let pairs = 0
    for (const [name, engine] of [...ENGINES, ['mixed-outcome cell', mixed] as [string, Engine]]) {
      const recs = verdictRecords(engine)
      const all = playbook(engine, 'all', [])
      for (const outcome of OUTCOME_IDS) {
        const filtered = playbook(engine, outcome, [])
        all.forEach((cell, i) => {
          if (cell.suppressed || filtered[i].suppressed) return
          pairs++
          const where = `${name}, ${outcome}: ${cell.type} / ${cell.function}`
          const rest = inCell(recs, cell).filter((r) => r.outcome !== outcome)
          expect(teamsOf(rest) === 0 || teamsOf(rest) >= PLAYBOOK_MIN, `${where}: remainder of ${teamsOf(rest)} teams`).toBe(true)
          expect(total(cell) - total(filtered[i]), where).toBe(rest.length)
        })
      }
    }
    expect(pairs).toBeGreaterThan(10)
  })

  it('shows outcome views only while what stays hidden covers no team or at least 4 teams', () => {
    // Coaching / Customer service here has csat and turnover views of at least 4 teams each and a
    // productivity view of fewer than 4. Showing both large views would let "cell minus csat minus
    // turnover" reveal the productivity teams, so the smaller large view is hidden with it.
    const recs = inCell(verdictRecords(mixed), { type: 'Coaching', function: 'Customer service' })
    for (const outcome of ['csat', 'turnover']) expect(teamsOf(recs.filter((r) => r.outcome === outcome)), outcome).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
    expect(teamsOf(recs.filter((r) => r.outcome === 'productivity'))).toBeLessThan(PLAYBOOK_MIN)
    expect(findCell(playbook(mixed, 'productivity', []), 'Coaching', 'Customer service').suppressed).toBe(true)
    const shown = (['csat', 'turnover'] as const).filter((o) => !findCell(playbook(mixed, o, []), 'Coaching', 'Customer service').suppressed)
    expect(shown).toHaveLength(1)
    const hidden = recs.filter((r) => r.outcome !== shown[0])
    expect(teamsOf(hidden)).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
  })

  /** The cell's shown total minus every shown outcome view: what a reader can work out about the hidden outcomes. */
  function derivedHidden(engine: Engine, type: string, fn: string) {
    const all = findCell(playbook(engine, 'all', []), type, fn)
    const shownViews = OUTCOME_IDS.filter((o) => !findCell(playbook(engine, o, []), type, fn).suppressed)
    const derived = Object.fromEntries(VERDICT_LABELS.map((l) => [l, all.counts[l] - shownViews.reduce((n, o) => n + findCell(playbook(engine, o, []), type, fn).counts[l], 0)]))
    const hidden = inCell(verdictRecords(engine), { type, function: fn }).filter((r) => !shownViews.includes(r.outcome as (typeof OUTCOME_IDS)[number]))
    return { shown: !all.suppressed, derived, hiddenTeams: teamsOf(hidden), hiddenVerdicts: hidden.length }
  }

  it('never lets the shown cell minus its shown outcome views reveal fewer than 4 teams (original data and every added quarter)', () => {
    for (const [name, engine] of ENGINES) {
      for (const cell of playbook(engine, 'all', []).filter((c) => !c.suppressed)) {
        const d = derivedHidden(engine, cell.type, cell.function)
        const where = `${name}: ${cell.type} / ${cell.function}, derived ${JSON.stringify(d.derived)}`
        expect(d.hiddenTeams === 0 || d.hiddenTeams >= PLAYBOOK_MIN, where).toBe(true)
      }
    }
  })

  it('never lets the shown cell minus its shown outcome views reveal fewer than 4 teams (cell with three outcomes)', () => {
    const d = derivedHidden(mixed, 'Coaching', 'Customer service')
    expect(d.shown).toBe(true)
    // What subtraction yields is exactly the hidden verdicts...
    expect(Object.values(d.derived).reduce((a, b) => a + b, 0)).toBe(d.hiddenVerdicts)
    // ...so they must come from no team or from at least 4 teams.
    expect(d.hiddenTeams === 0 || d.hiddenTeams >= PLAYBOOK_MIN, `derived ${JSON.stringify(d.derived)} from ${d.hiddenTeams} team(s)`).toBe(true)
  })
})

describe('FR-24 withdrawn playbook entries', () => {
  const withdrawn = [{ type: 'Work-schedule redesign', function: 'Customer service' }]

  it('suppresses a withdrawn cell in every view, with no numbers, and leaves the other cells unchanged', () => {
    expect(findCell(playbook(base, 'all', []), 'Work-schedule redesign', 'Customer service').suppressed).toBe(false)
    for (const view of VIEWS) {
      const before = playbook(base, view, [])
      const after = playbook(base, view, withdrawn)
      after.forEach((cell, i) => {
        if (cell.type === 'Work-schedule redesign' && cell.function === 'Customer service') {
          expect(cell).toMatchObject({ suppressed: true, withdrawn: true, teams: 0, tier3: 0, tier2: 0, overlaps: 0 })
          expect(total(cell)).toBe(0)
        } else expect(cell, `${view}: ${cell.type} / ${cell.function}`).toEqual(before[i])
      })
    }
  })

  it('marks no cell as withdrawn when nothing is withdrawn', () => {
    for (const view of VIEWS) expect(playbook(base, view, []).some((c) => c.withdrawn)).toBe(false)
  })
})

describe('FR-01 and PRD Section 8: only categorized entries from the original data count', () => {
  it('leaves out uncategorized "Other" entries, even those with verdicts, until they are categorized', () => {
    const uncategorized = [...base.interventions.values()].filter((iv) => iv.type === 'Other' && !iv.playbookCategory)
    expect(uncategorized.filter((iv) => base.assess(iv.id).state === 'verdict').length).toBeGreaterThan(0)

    // IL-1016 (Retirement Accounts, "Other: No-meeting Wednesdays", aimed at productivity): No meaningful change, Tier 3.
    const cc = base.assess('IL-1016')
    expect([cc.state, cc.label, cc.tier]).toEqual(['verdict', 'No meaningful change', 3])
    const before = findCell(playbook(base, 'all', []), 'Recognition routine', 'Customer service')
    const raw = rawFromCsv()
    raw.interventions.find((iv) => iv.id === 'IL-1016')!.playbookCategory = 'Recognition routine'
    const after = findCell(playbook(new Engine(raw), 'all', []), 'Recognition routine', 'Customer service')
    expect(after.teams).toBe(before.teams + 1)
    expect(after.counts['No meaningful change']).toBe(before.counts['No meaningful change'] + 1)
    expect(after.tier3).toBe(before.tier3 + 1)
  })

  it('leaves out interventions logged during use, even once they reach a verdict', () => {
    // Auto Loan Servicing logs a recognition routine during use (current date October 26, 2026) that started September 28, 2026;
    // after two more quarters, with check-ins done, it has a verdict of its own.
    const quarters = ['2026Q4', '2027Q1']
    const logged = (loggedDuringUse: boolean): RawData => {
      const raw = rawFromCsv(quarters)
      const iv: RawIntervention = {
        id: 'IL-1101', teamId: 'B', type: 'Recognition routine', otherName: null, playbookCategory: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity',
        startDate: '2026-09-28', loggedDate: '2026-10-26', owner: 'Manager', checkInWeeks: 4, stoppedDate: null,
        assessedFocusItem: 'Q04', assessedOutcome: 'productivity', assessedStartDate: '2026-09-28', loggedDuringUse,
      }
      raw.interventions.push(iv)
      for (const [number, dueDate, recordedDate] of [[1, '2026-10-26', '2026-10-27'], [2, '2026-11-23', '2026-11-24'], [3, '2027-01-18', '2027-01-19'], [4, '2027-02-15', '2027-02-16']] as const) {
        raw.checkIns.push({ interventionId: 'IL-1101', number, dueDate, recordedDate, response: 'Done as planned' })
      }
      return raw
    }
    const without = new Engine(rawFromCsv(quarters))
    const duringUse = new Engine(logged(true))
    expect(duringUse.assess('IL-1101').state).toBe('verdict')
    for (const view of VIEWS) expect(playbook(duringUse, view, []), view).toEqual(playbook(without, view, []))

    // Control: the same verdict from the original data would count.
    const seeded = new Engine(logged(false))
    const cell = (e: Engine) => findCell(playbook(e, 'all', []), 'Recognition routine', 'Customer service')
    expect(cell(seeded).teams).toBe(cell(without).teams + 1)
  })
})
