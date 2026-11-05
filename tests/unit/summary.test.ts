// Leadership summary facts (FR-12, PRD Sections 7 and 9): the requester's units and one quarter, no team
// or person named, no money, every team figure covering at least 4 teams, Section 7 recommendations,
// "not proof" caveats, and nothing from interventions logged during use (PRD Section 8).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { leaderDashboard, readSummaryFacts, storeSummaryFacts, summaryFacts, type SummaryFacts } from '../../server/analysis/reports'
import type { RawData, RawIntervention } from '../../server/analysis/types'
import { rawFromCsv } from '../../server/data/load'
import { checkWording, renderSummaryHtml, SUMMARY_COLORS, SUMMARY_FONT_FILES, SUMMARY_FONTS, templateWording } from '../../server/routes/summaries'
import { themeColor } from './theme-colors'
import { DEMO_ACCOUNTS, TEST_ACCOUNTS } from '../../server/services/accounts'
import { quarterRange } from '../../shared/calendar'
import { PLAYBOOK_MIN, VERDICT_LABELS } from '../../shared/domain'
import { summaryVersion, type VersionFacts } from '../../shared/summaries'

const RECOMMENDATIONS = ['Consider expanding', 'Review or retire', 'Keep testing']
const UNITS = new Set(['ashford', 'bellmont'])
const engine = new Engine(rawFromCsv())
const facts = summaryFacts(engine, UNITS, '2026Q3')

/** Interventions the summary should cover: the units' teams, started by the quarter's end, from the original data. */
function covered(e: Engine, units: Set<string>, lastDay: string) {
  return [...e.interventions.values()].filter((iv) => units.has(e.teams.get(iv.teamId)!.unitId) && !iv.loggedDuringUse && iv.startDate <= lastDay)
}
const shown = (n: number) => (n >= PLAYBOOK_MIN ? n : null)

/** Every figure in the facts that counts teams. */
function teamFigures(f: SummaryFacts): [string, number | null][] {
  return [
    ['startedTeams', f.startedTeams],
    ...f.verdictCounts.map((v) => [`verdicts: ${v.label}`, v.teams] as [string, number | null]),
    ...f.completion.map((c) => [`completion: ${c.label}`, c.teams] as [string, number | null]),
    ...f.byType.flatMap((t) => [
      [`${t.type}: started`, t.started],
      [`${t.type}: completed`, t.completedTeams],
      [`${t.type}: with a verdict`, t.verdictTeams],
      [`${t.type}: outcome change`, t.outcomeChange?.teams ?? null],
    ] as [string, number | null][]),
    ...f.followThrough.map((u) => [`follow-through: ${u.unit}`, u.teams] as [string, number | null]),
  ]
}

describe('FR-12 leadership summary for Ashford and Bellmont, Q3 2026', () => {
  it("covers the requester's units and the chosen quarter", () => {
    expect(facts.quarterId).toBe('2026Q3')
    expect(facts.quarterLabel).toBe('Q3 2026')
    expect(facts.units).toEqual(['Ashford Center', 'Bellmont Center'])
    expect(facts.teamsCovered).toBe([...engine.teams.values()].filter((t) => UNITS.has(t.unitId)).length)
  })

  it('covers every intervention started by the end of the quarter', () => {
    const ivs = covered(engine, UNITS, '2026-09-30')
    expect(ivs.length).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
    expect(facts.started).toBe(ivs.length)
    expect(facts.startedTeams).toBe(new Set(ivs.map((iv) => iv.teamId)).size)
  })

  it('names no team or person', () => {
    const json = JSON.stringify(facts)
    expect(json).not.toMatch(/\bTeams?\s+[A-Z]{1,2}\b/)
    for (const t of engine.teams.values()) expect(json).not.toContain(`"${t.name}"`)
    const strings: string[] = []
    const walk = (v: unknown): void => {
      if (typeof v === 'string') strings.push(v)
      else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => (strings.push(k), walk(x)))
    }
    walk(facts)
    const teamIds = new Set(engine.teams.keys())
    expect(strings.filter((s) => teamIds.has(s))).toEqual([])
    expect(strings.filter((s) => /^team(Id|Ids|Name)$/i.test(s))).toEqual([])
    for (const part of [...DEMO_ACCOUNTS, ...TEST_ACCOUNTS].flatMap((a) => a.name.split(/\s+/))) expect(json, part).not.toMatch(new RegExp(`\\b${part}\\b`, 'i'))
  })

  it('shows no money figures', () => {
    expect(JSON.stringify(facts)).not.toMatch(/[$€£¥]|\b(USD|EUR|GBP|dollars?|cost|budget|ROI|return on investment|savings?|salar(y|ies)|pay)\b/i)
  })

  it('shows every team figure only when it covers at least 4 teams', () => {
    const figures = teamFigures(facts)
    for (const [name, n] of figures) if (n !== null) expect(n, name).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
    expect(figures.some(([, n]) => n === null)).toBe(true)
    if (facts.started !== null) expect(facts.started).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
  })

  it('hides each verdict and completion figure exactly when fewer than 4 teams are behind it', () => {
    const rows = covered(engine, UNITS, '2026-09-30').map((iv) => ({ iv, a: engine.assess(iv.id) }))
    const teams = (pred: (r: (typeof rows)[number]) => boolean) => new Set(rows.filter(pred).map((r) => r.iv.teamId)).size
    for (const v of facts.verdictCounts) expect(v.teams, v.label).toBe(shown(teams((r) => r.a.label === v.label)))
    const stopped = (r: (typeof rows)[number]) => !!r.iv.stoppedDate && r.iv.stoppedDate <= engine.currentDate
    for (const c of facts.completion) expect(c.teams, c.label).toBe(shown(teams((r) => !stopped(r) && r.a.completion === c.label)))
    expect(facts.verdictCounts.map((v) => v.label)).toEqual(VERDICT_LABELS)
  })

  it('recommends only "Consider expanding", "Review or retire" or "Keep testing", and only for types with verdicts from at least 4 teams', () => {
    for (const t of facts.byType) {
      if (t.recommendation === null) {
        expect(t.verdictTeams, t.type).toBeNull()
        expect(t.counts, t.type).toBeNull()
        expect([t.tiers, t.confidences], t.type).toEqual([[], []])
      } else {
        expect(RECOMMENDATIONS, t.type).toContain(t.recommendation)
        if (t.verdictTeams !== null) expect(t.verdictTeams, t.type).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
      }
    }
    expect(facts.byType.some((t) => t.recommendation !== null)).toBe(true)
    expect(facts.byType.some((t) => t.recommendation === null)).toBe(true)
  })

  it('applies the Section 7 recommendation rule to each qualifying type', () => {
    const rows = covered(engine, UNITS, '2026-09-30')
    for (const t of facts.byType) {
      const ofType = rows.filter((iv) => (iv.type === 'Other' ? iv.playbookCategory : iv.type) === t.type)
      const verdicts = ofType.map((iv) => engine.assess(iv.id)).filter((a) => a.state === 'verdict')
      const verdictTeams = new Set(verdicts.map((a) => a.teamId)).size
      // The total shows with the counts only; a recommendation marks a type with verdicts from at least 4 teams.
      expect(t.verdictTeams, t.type).toBe(t.counts ? verdictTeams : null)
      expect(t.recommendation !== null, t.type).toBe(verdictTeams >= PLAYBOOK_MIN)
      if (verdictTeams < PLAYBOOK_MIN) continue
      const expand = verdicts.filter((a) => a.expansionQualifies).length
      const noChange = verdicts.filter((a) => a.label === 'No meaningful change').length
      const confident = verdicts.filter((a) => a.confidence !== 'Low')
      const confidentDecline = confident.some((a) => a.label === 'Decline')
      const nothingImproved = (list: typeof verdicts) => list.every((a) => a.label === 'No meaningful change' || a.label === 'Decline')
      const consider = expand > noChange && !confidentDecline
      expect(t.recommendation === 'Consider expanding', t.type).toBe(consider)
      if (t.recommendation === 'Review or retire') expect(confident.length > 0 && nothingImproved(confident), t.type).toBe(true)
      if (!consider && confident.length > 0 && nothingImproved(verdicts)) expect(t.recommendation, t.type).toBe('Review or retire')
    }
  })

  it('says the results are not proof, and that the data is synthetic', () => {
    expect(facts.caveats.some((c) => /not proof|do(es)? not prove/i.test(c))).toBe(true)
    expect(facts.caveats.some((c) => /synthetic/i.test(c))).toBe(true)
  })

  it('counts no more teams with verdicts than teams that started interventions', () => {
    const sum = facts.verdictCounts.reduce((n, v) => n + (v.teams ?? 0), 0)
    expect(sum).toBeGreaterThan(0)
    expect(sum).toBeLessThanOrEqual(facts.startedTeams!)
    for (const v of facts.verdictCounts) if (v.teams !== null) expect(v.teams).toBeLessThanOrEqual(facts.startedTeams!)
  })

  it('reports follow-through for each unit as shares of at least 4 teams', () => {
    expect(facts.followThrough.map((u) => u.unit)).toEqual(['Ashford Center', 'Bellmont Center'])
    for (const u of facts.followThrough) {
      expect(u.teams, u.unit).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
      for (const share of [u.onTimeShare, u.carriedOutShare]) {
        expect(share, u.unit).not.toBeNull()
        expect(share!).toBeGreaterThanOrEqual(0)
        expect(share!).toBeLessThanOrEqual(1)
      }
    }
  })

  it('charts turnover by quarter up to the summary quarter, each point from at least 4 teams', () => {
    expect(facts.turnoverByQuarter.map((p) => p.quarter)).toEqual(quarterRange('2023Q4', '2026Q3').map((q) => q.id))
    const unitTeams = [...engine.teams.values()].filter((t) => UNITS.has(t.unitId)).map((t) => t.id)
    for (const p of facts.turnoverByQuarter) {
      const reportable = unitTeams.filter((t) => engine.panel.measure(t, p.quarter, 'turnover') !== undefined).length
      expect(p.value === null, p.quarter).toBe(reportable < PLAYBOOK_MIN)
    }
    // Team K (3 members) is below the privacy minimum and never part of a turnover point.
    for (const q of engine.panel.quarterIds) expect(engine.panel.measure('K', q, 'turnover')).toBeUndefined()
  })
})

describe('FR-12 the same rules for the other HR business partner (Carrow and Dunmore, Q3 2026)', () => {
  it('covers only its own units, names no team, and shows team figures only for at least 4 teams', () => {
    const units = new Set(['carrow', 'dunmore'])
    const other = summaryFacts(engine, units, '2026Q3')
    expect(other.units).toEqual(['Carrow Center', 'Dunmore Center'])
    expect(other.started).toBe(covered(engine, units, '2026-09-30').length)
    expect(JSON.stringify(other)).not.toMatch(/\bTeams?\s+[A-Z]{1,2}\b/)
    for (const [name, n] of teamFigures(other)) if (n !== null) expect(n, name).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
    for (const t of other.byType) {
      const verdicts = covered(engine, units, '2026-09-30')
        .filter((iv) => (iv.type === 'Other' ? iv.playbookCategory : iv.type) === t.type)
        .map((iv) => engine.assess(iv.id))
        .filter((a) => a.state === 'verdict')
      expect(t.recommendation === null ? null : RECOMMENDATIONS.includes(t.recommendation), t.type).toBe(new Set(verdicts.map((a) => a.teamId)).size >= PLAYBOOK_MIN ? true : null)
    }
  })
})

describe('FR-12 outcome changes against similar teams cover at least 4 teams', () => {
  const scopes: [string, string[]][] = [
    ['Ashford and Bellmont', ['ashford', 'bellmont']],
    ['Carrow and Dunmore', ['carrow', 'dunmore']],
    ['all four units', ['ashford', 'bellmont', 'carrow', 'dunmore']],
    ['Ashford', ['ashford']],
    ['Bellmont', ['bellmont']],
    ['Carrow', ['carrow']],
    ['Dunmore', ['dunmore']],
  ]
  const engines: [string, Engine, string][] = [
    ['Q3 2026', engine, '2026Q3'],
    ['Q1 2027 (two quarters added)', new Engine(rawFromCsv(['2026Q4', '2027Q1'])), '2027Q1'],
  ]

  it('averages the intended-outcome change of at least 4 Tier 3 teams, and counts exactly those teams', () => {
    const problems: string[] = []
    let figures = 0
    for (const [quarterName, e, quarterId] of engines) {
      const lastDay = quarterRange(quarterId, quarterId)[0].lastDay
      for (const [scopeName, units] of scopes) {
        const f = summaryFacts(e, new Set(units), quarterId)
        for (const t of f.byType) {
          if (!t.outcomeChange) continue
          figures++
          const lines = covered(e, new Set(units), lastDay)
            .filter((iv) => (iv.type === 'Other' ? iv.playbookCategory : iv.type) === t.type)
            .map((iv) => e.assess(iv.id))
            .filter((a) => a.state === 'verdict' && a.tier === 3)
            .map((a) => ({ teamId: a.teamId, line: a.lines.find((l) => l.role === 'Intended outcome')! }))
            .filter((x) => x.line.measure === t.outcomeChange!.measure)
          const teams = new Set(lines.map((x) => x.teamId)).size
          const mean = lines.reduce((n, x) => n + x.line.estimate, 0) / lines.length
          const where = `${quarterName}, ${scopeName}, ${t.type}: ${t.outcomeChange.measure} change shown as ${t.outcomeChange.teams} teams`
          if (teams < PLAYBOOK_MIN) problems.push(`${where}, but it comes from ${teams} team(s)`)
          else if (teams !== t.outcomeChange.teams) problems.push(`${where}, but it comes from ${teams} teams`)
          else if (Math.abs(mean - t.outcomeChange.value) > 1e-9) problems.push(`${where}, but its value is not their average`)
        }
      }
    }
    expect(figures).toBeGreaterThan(5)
    expect(problems).toEqual([])
  })
})

describe('FR-12 verdict counts by type cover at least 4 teams each, and reveal no smaller group (B04)', () => {
  const scopes: [string, string[]][] = [
    ['all four units', ['ashford', 'bellmont', 'carrow', 'dunmore']],
    ['Ashford and Bellmont', ['ashford', 'bellmont']],
    ['Carrow and Dunmore', ['carrow', 'dunmore']],
    ['Ashford', ['ashford']],
    ['Bellmont', ['bellmont']],
    ['Carrow', ['carrow']],
    ['Dunmore', ['dunmore']],
  ]
  const engines: [string, Engine, string][] = [
    ['Q3 2026', engine, '2026Q3'],
    ['Q1 2027 (two quarters added)', new Engine(rawFromCsv(['2026Q4', '2027Q1'])), '2027Q1'],
  ]
  const categoryOf = (iv: RawIntervention) => (iv.type === 'Other' ? iv.playbookCategory : iv.type)
  /** Each scope's verdicts by type and label, from the rules. */
  function verdictsOf(e: Engine, units: string[], quarterId: string) {
    const lastDay = quarterRange(quarterId, quarterId)[0].lastDay
    return covered(e, new Set(units), lastDay)
      .map((iv) => ({ iv, a: e.assess(iv.id) }))
      .filter((x) => x.a.state === 'verdict')
      .map((x) => ({ type: categoryOf(x.iv), label: x.a.label!, teamId: x.iv.teamId }))
  }
  const teamsIn = (vs: { teamId: string }[]) => new Set(vs.map((v) => v.teamId)).size

  it('shows a type’s counts only when every one covers no team or at least 4, and its total only beside them', () => {
    let shownTypes = 0
    let hiddenTypes = 0
    for (const [quarterName, e, quarterId] of engines) {
      for (const [scopeName, units] of scopes) {
        const vs = verdictsOf(e, units, quarterId)
        for (const t of summaryFacts(e, new Set(units), quarterId).byType) {
          const where = `${quarterName}, ${scopeName}, ${t.type}`
          const own = vs.filter((v) => v.type === t.type)
          if (!t.counts) {
            hiddenTypes++
            expect(t.verdictTeams, where).toBeNull()
            continue
          }
          shownTypes++
          expect(t.verdictTeams, where).toBe(teamsIn(own))
          for (const l of VERDICT_LABELS) {
            const teams = teamsIn(own.filter((v) => v.label === l))
            expect(teams === 0 || teams >= PLAYBOOK_MIN, `${where}: ${l} from ${teams} team(s)`).toBe(true)
            expect(t.counts[l], `${where}: ${l}`).toBe(own.filter((v) => v.label === l).length)
          }
        }
      }
    }
    expect(shownTypes).toBeGreaterThan(0)
    expect(hiddenTypes).toBeGreaterThan(0)
  })

  it('leaves no hidden headline count to recover by adding type counts, and no smaller group by subtracting them', () => {
    for (const [quarterName, e, quarterId] of engines) {
      for (const [scopeName, units] of scopes) {
        const f = summaryFacts(e, new Set(units), quarterId)
        const vs = verdictsOf(e, units, quarterId)
        const shown = f.byType.filter((t) => t.counts)
        for (const v of f.verdictCounts) {
          const where = `${quarterName}, ${scopeName}, ${v.label}`
          const added = shown.reduce((n, t) => n + t.counts![v.label], 0)
          // A hidden headline count: no shown type has that label, so adding the types gives nothing back.
          if (v.teams === null) expect(added, where).toBe(0)
          else {
            // A shown one: its teams that no shown type covers number none or at least 4.
            const covered = new Set(vs.filter((x) => x.label === v.label && shown.some((t) => t.type === x.type)).map((x) => x.teamId))
            const rest = new Set(vs.filter((x) => x.label === v.label && !covered.has(x.teamId)).map((x) => x.teamId)).size
            expect(rest === 0 || rest >= PLAYBOOK_MIN, `${where}: ${rest} team(s) left out of the shown types`).toBe(true)
          }
        }
        // The hidden types together cover no team or at least 4.
        const hidden = teamsIn(vs.filter((x) => f.byType.some((t) => t.type === x.type && !t.counts)))
        expect(hidden === 0 || hidden >= PLAYBOOK_MIN, `${quarterName}, ${scopeName}: hidden types cover ${hidden} team(s)`).toBe(true)
      }
    }
  })

  it('shows no single-team decline or mixed result for the four units in Q3 2026 (the approved example)', () => {
    const f = summaryFacts(engine, new Set(['ashford', 'bellmont', 'carrow', 'dunmore']), '2026Q3')
    expect(f.verdictCounts.filter((v) => v.teams === null).map((v) => v.label)).toEqual(['Mixed result', 'Decline'])
    // Weekly one-on-ones, Coaching, Workload rebalancing and Work-schedule redesign each have a verdict label from 1 to 3
    // teams, so only Recognition routine shows its counts; the others keep their tiers, outcome change and recommendation.
    expect(f.byType.filter((t) => t.counts).map((t) => t.type)).toEqual(['Recognition routine'])
    for (const t of f.byType.filter((x) => x.counts)) for (const l of ['Mixed result', 'Decline'] as const) expect(t.counts![l], `${t.type} ${l}`).toBe(0)
    for (const t of f.byType) expect(t.recommendation, t.type).not.toBeNull()
    expect(f.byType.filter((t) => !t.counts && t.tiers.length > 0 && t.outcomeChange)).toHaveLength(3)
  })
})

describe('FR-12 types with nothing started stay off the summary (B13)', () => {
  it('lists only types with an intervention started by the quarter’s end', () => {
    const f = summaryFacts(engine, UNITS, '2026Q3', ['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign', 'Peer circles'])
    expect(f.byType.map((t) => t.type)).not.toContain('Peer circles')
    const rows = covered(engine, UNITS, '2026-09-30')
    for (const t of f.byType) expect(rows.some((iv) => (iv.type === 'Other' ? iv.playbookCategory : iv.type) === t.type), t.type).toBe(true)
  })
})

describe('FR-12, FR-13 one follow-through rule for Leader Home and the summary (B02)', () => {
  it('gives each unit the same teams, on-time and carried-out shares as the latest quarter’s summary', () => {
    const units = new Set(['ashford', 'bellmont', 'carrow', 'dunmore'])
    const home = leaderDashboard(engine, units)
    const f = summaryFacts(engine, units, engine.panel.quarterIds[engine.panel.quarterIds.length - 1])
    expect(home.latestQuarter).toBe(f.quarterLabel)
    expect(home.units.map((u) => ({ unit: u.unitName, teams: u.teamsWithInterventions, onTimeShare: u.onTimeShare, carriedOutShare: u.carriedOutShare }))).toEqual(f.followThrough)
    // Check-ins recorded after the quarter's end (October 2026) count toward neither.
    const recordedLater = engine.raw.checkIns.filter((c) => c.recordedDate && c.recordedDate > '2026-09-30')
    expect(recordedLater.length).toBeGreaterThan(0)
  })
})

describe('PRD Section 8: interventions logged during use affect no summary', () => {
  // On October 26, 2026 a manager logs a recognition routine for Team B (Ashford) that started September 28, 2026,
  // so it started before the end of Q3 2026.
  const withLogged = (loggedDuringUse: boolean): RawData => {
    const raw = rawFromCsv()
    const iv: RawIntervention = {
      id: 'IL-1101', teamId: 'B', type: 'Recognition routine', otherName: null, playbookCategory: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity',
      startDate: '2026-09-28', loggedDate: '2026-10-26', owner: 'Manager', checkInWeeks: 4, stoppedDate: null,
      assessedFocusItem: 'Q04', assessedOutcome: 'productivity', assessedStartDate: '2026-09-28', loggedDuringUse,
    }
    raw.interventions.push(iv)
    raw.checkIns.push({ interventionId: 'IL-1101', number: 1, dueDate: '2026-10-26', recordedDate: null, response: null })
    return raw
  }

  it('leaves every figure unchanged', () => {
    expect(summaryFacts(new Engine(withLogged(true)), UNITS, '2026Q3')).toEqual(facts)
  })

  it('would count the same intervention if it were part of the original data (control)', () => {
    expect(summaryFacts(new Engine(withLogged(false)), UNITS, '2026Q3').started).toBe(facts.started! + 1)
  })
})

describe('FR-12 download: the same one page as the screen', () => {
  const HEADINGS = ['What was tried and completed', 'Verdicts by intervention type', 'What improved, what did not, and what to do next', 'Voluntary turnover by quarter', 'Follow-through by unit', 'Main caveats']
  const doc = (f: SummaryFacts, status = 'Approved') => ({
    quarterLabel: f.quarterLabel,
    units: f.units,
    status,
    facts: f,
    wording: { intro: 'Intro words here.', results: 'Results words here.', caveats: 'Caveat words here.', closing: 'Closing words here.' },
    approvedAt: status === 'Approved' ? new Date('2026-10-30T15:00:00Z') : null,
    approvedBy: status === 'Approved' ? 'Avery Approver' : null,
    createdAt: new Date('2026-10-29T15:00:00Z'),
  })

  it('uses the screen’s section headings, in the screen’s order', () => {
    const screen = readFileSync('src/pages/LeadershipSummaryPage.tsx', 'utf8')
    const html = renderSummaryHtml(doc(facts))
    for (const h of HEADINGS) expect(screen, h).toContain(`>${h}</h2>`)
    const at = HEADINGS.map((h) => html.indexOf(`>${h}</h2>`))
    for (const [i, h] of HEADINGS.entries()) expect(at[i], h).toBeGreaterThan(0)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(html.indexOf('aria-label="Verdict counts"')).toBeLessThan(html.indexOf('Intro words here.'))
  })

  it('shows hidden figures as "Fewer than 4", never as numbers', () => {
    const hidden: SummaryFacts = {
      ...facts,
      verdictCounts: facts.verdictCounts.map((v) => ({ ...v, teams: null })),
      byType: facts.byType.map((t) => ({ ...t, verdictTeams: null, counts: null, tiers: [], confidences: [], recommendation: null, outcomeChange: null })),
    }
    const html = renderSummaryHtml(doc(hidden))
    expect(html).not.toContain('class="big"')
    expect((html.match(/Fewer than 4/g) ?? []).length).toBeGreaterThanOrEqual(4)
    expect((html.match(/Fewer than 4 teams with a verdict/g) ?? []).length).toBe(hidden.byType.length)
    expect(html).toContain('No intervention type has verdict counts of at least 4 teams each yet.')
    expect((html.match(/<svg\b/g) ?? []).length).toBe(1)
  })

  it('keeps a type’s tiers, outcome change and recommendation when its counts are hidden, as the screen does (B04)', () => {
    const four = summaryFacts(engine, new Set(['ashford', 'bellmont', 'carrow', 'dunmore']), '2026Q3')
    const weekly = four.byType.find((t) => t.type === 'Weekly one-on-ones')!
    expect(weekly).toMatchObject({ counts: null, verdictTeams: null, recommendation: 'Keep testing' })
    const row = /<tr><td><strong>Weekly one-on-ones<\/strong><\/td>(.*?)<\/tr>/.exec(renderSummaryHtml(doc(four)))![1]
    expect(row).toContain('Not shown, so smaller groups cannot be worked out')
    expect(row).toContain(`Tiers ${weekly.tiers.join(' and ')}`)
    expect(row).toContain('voluntary turnover')
    expect(row).toContain('Keep testing')
    expect(row).not.toMatch(/decline|from \d+ teams/)
    // The screen says the same: its chart note and empty text are the download's.
    const screen = readFileSync('src/pages/LeadershipSummaryPage.tsx', 'utf8')
    for (const text of ['Not shown, so smaller groups cannot be worked out', 'Verdicts per type, where each count covers at least 4 teams and no smaller group can be worked out.', 'No intervention type has verdict counts of at least 4 teams each yet.']) {
      expect(screen, text).toContain(text)
      expect(renderSummaryHtml(doc(text.startsWith('No ') ? { ...four, byType: four.byType.map((t) => ({ ...t, counts: null, verdictTeams: null })) } : four)), text).toContain(text)
    }
  })

  it('draws turnover with a gap where fewer than 4 teams reported, and says so when none did', () => {
    const gap = { ...facts, turnoverByQuarter: facts.turnoverByQuarter.map((p, i) => (i === 3 ? { ...p, value: null } : p)) }
    const runs = gap.turnoverByQuarter.reduce((n, p, i, a) => n + (p.value !== null && (i === 0 || a[i - 1].value === null) ? 1 : 0), 0)
    expect(runs).toBeGreaterThan(1)
    const path = /<path d="([^"]+)"/.exec(renderSummaryHtml(doc(gap)))![1]
    expect(path.match(/M/g)!.length).toBe(runs)
    const none = renderSummaryHtml(doc({ ...facts, turnoverByQuarter: facts.turnoverByQuarter.map((p) => ({ ...p, value: null })) }))
    expect(none).toContain('Not shown: fewer than 4 teams reported turnover in each quarter.')
    expect(none).not.toContain('Voluntary turnover by quarter:')
  })

  it('marks approvals and drafts like the screen', () => {
    const approved = renderSummaryHtml(doc(facts))
    // The chip says the summary is frozen; the line after it says who approved it and when (CNT-04).
    expect(approved).toContain('<span class="chip brand">Frozen</span>Approved October 30, 2026 by Avery Approver')
    expect(approved).not.toContain('Approved · frozen')
    const draft = renderSummaryHtml(doc(facts, 'Draft'))
    expect(draft).toContain('Draft · ready for approval')
    expect(draft).toContain('Requested October 29, 2026')
    // Which version it is, as the Summary list numbers it, ends the line when another summary reads alike (B10).
    expect(approved).toContain('by Avery Approver</p>')
    expect(renderSummaryHtml({ ...doc(facts), version: 'version 2 of 2' })).toContain('<span class="chip brand">Frozen</span>Approved October 30, 2026 by Avery Approver · version 2 of 2</p>')
    expect(renderSummaryHtml({ ...doc(facts, 'Draft'), version: 'version 1 of 3' })).toContain('<span class="chip caution">Draft · ready for approval</span>Requested October 29, 2026 · version 1 of 3</p>')
  })

  it('uses only the theme’s colors and fonts', () => {
    const theme = readFileSync('src/styles/theme.css', 'utf8')
    // Each color is the value the theme's name resolves to through the brand package's tokens (D163).
    for (const [name, hex] of Object.entries(SUMMARY_COLORS)) expect(themeColor(name), name).toBe(hex.toLowerCase())
    expect(theme).toContain(`--font-sans: ${SUMMARY_FONTS.sans};`)
    expect(theme).toContain(`--font-serif: ${SUMMARY_FONTS.serif};`)
    const html = renderSummaryHtml(doc(facts))
    const allowed = new Set<string>(Object.values(SUMMARY_COLORS).map((c) => c.toLowerCase()))
    for (const c of new Set(html.match(/#[0-9a-f]{6}\b/gi) ?? [])) expect(allowed.has(c.toLowerCase()), c).toBe(true)
    expect(html).not.toContain('Georgia')
  })

  it('embeds the theme’s two latin fonts, the files the screen loads, ahead of the system fonts (CNT-11)', () => {
    const html = renderSummaryHtml(doc(facts))
    const faces = html.match(/@font-face\{[^}]*\}/g) ?? []
    expect(faces).toHaveLength(2)
    // The files index.html preloads for the screen (main.tsx imports their stylesheets).
    const preloaded = [...readFileSync('index.html', 'utf8').matchAll(/href="\/node_modules\/(@fontsource-variable\/[^"]+\.woff2)"/g)].map((m) => m[1])
    for (const [family, { file, weights }] of Object.entries(SUMMARY_FONT_FILES)) {
      const face = faces.find((f) => f.includes(`font-family:'${family}'`))
      expect(face, family).toBeDefined()
      expect(face, family).toContain(`font-weight:${weights};`)
      expect(face, family).toMatch(/src:url\(data:font\/woff2;base64,[A-Za-z0-9+/]+={0,2}\) format\('woff2-variations'\)/)
      expect(preloaded, family).toContain(file)
      // Embedded whole and unmodified (the OFL allows that).
      expect(Buffer.from(/base64,([^)]+)\)/.exec(face!)![1], 'base64').equals(readFileSync(`node_modules/${file}`)), family).toBe(true)
    }
    // The faces come first; each stack keeps its system fonts after the theme's font.
    expect(html.indexOf('@font-face')).toBeLessThan(html.indexOf('body{'))
    expect(html).toContain(`font-family:${SUMMARY_FONTS.sans};`)
    expect(html).toContain(`font-family:${SUMMARY_FONTS.serif};`)
    // About 210 KB of fonts: the one file stays well under 400 KB.
    expect(html.length).toBeLessThan(400_000)
  })

  it('escapes text, including inside the charts', () => {
    const evil = '<img src=x onerror=alert(1)>'
    const html = renderSummaryHtml(doc({ ...facts, byType: facts.byType.map((t, i) => (i === 0 ? { ...t, type: evil } : t)) }))
    expect(html).not.toContain(evil)
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })
})

// The four sites in Q3 2026, where B04 leaves only Recognition routine its verdict counts (D87).
const FOUR = summaryFacts(engine, new Set(['ashford', 'bellmont', 'carrow', 'dunmore']), '2026Q3')
describe('FR-12 which version a summary is (B10, D98)', () => {
  const at = (day: string, time = '12:00') => new Date(`${day}T${time}:00Z`)
  const summary = (id: number, over: Partial<VersionFacts> = {}): VersionFacts => ({ id, quarterId: '2026Q3', units: ['Ashford', 'Bellmont'], status: 'Approved', approvedAt: at('2026-10-26'), createdAt: at('2026-10-20'), ...over })

  it('numbers summaries that read alike in the order they were requested, and leaves one alone unnumbered', () => {
    const first = summary(4)
    const second = summary(9, { approvedAt: at('2026-10-26', '17:45') })
    const third = summary(12, { createdAt: at('2026-10-26') })
    const visible = [third, second, first]
    expect(visible.map((x) => summaryVersion(x, visible))).toEqual(['version 3 of 3', 'version 2 of 3', 'version 1 of 3'])
    expect(summaryVersion(first, [first])).toBeNull()
    expect(summaryVersion(first, [])).toBeNull()
  })

  it('counts only summaries of one quarter and the same units, approved, or requested, on the same day', () => {
    const x = summary(4)
    for (const other of [
      summary(5, { quarterId: '2026Q2' }),
      summary(6, { units: ['Ashford', 'Bellmont', 'Carrow'] }),
      summary(7, { approvedAt: at('2026-10-27') }),
      // A draft requested on the day another was approved reads as a draft, not as a version of it.
      summary(8, { status: 'Draft', approvedAt: null, createdAt: at('2026-10-26') }),
    ])
      expect(summaryVersion(x, [x, other]), JSON.stringify(other)).toBeNull()
    const drafts = [summary(10, { status: 'Draft', approvedAt: null, createdAt: at('2026-10-29', '09:00') }), summary(11, { status: 'Draft', approvedAt: null, createdAt: at('2026-10-29', '16:30') })]
    expect(drafts.map((d) => summaryVersion(d, drafts))).toEqual(['version 1 of 2', 'version 2 of 2'])
  })

  it('reads the browser’s ISO strings and the server’s dates alike, by the UTC day the screens show', () => {
    const onServer = summary(4)
    const inBrowser = { ...summary(5), approvedAt: at('2026-10-26', '23:30').toISOString(), createdAt: at('2026-10-20').toISOString() }
    expect(summaryVersion(inBrowser, [onServer, inBrowser])).toBe('version 2 of 2')
    // The copy of a summary as just approved, in place of the list's copy of it, is the one numbered.
    expect(summaryVersion({ ...inBrowser }, [onServer, inBrowser])).toBe('version 2 of 2')
  })

  it('numbers among the summaries its reader can see, so a reader shown fewer gets fewer versions', () => {
    const own = summary(4)
    const another = summary(5)
    expect(summaryVersion(own, [own, another])).toBe('version 1 of 2')
    expect(summaryVersion(own, [own])).toBeNull()
  })
})

/** The same summary's facts as stored before B04, as db/impactloop.db's two summaries hold them (D78, D87). */
const BEFORE_B04 = JSON.parse(readFileSync('tests/helpers/summary-facts-before-b04.json', 'utf8')) as SummaryFacts
const typeOf = (f: SummaryFacts, type: string) => f.byType.find((t) => t.type === type)!

describe('FR-12 stored summary facts, read back under B04’s rule (D26, D87)', () => {
  it('reads facts stored since B04 as they were computed', () => {
    expect(JSON.parse(storeSummaryFacts(FOUR))).toMatchObject({ countsRule: 2 })
    expect(readSummaryFacts(storeSummaryFacts(FOUR))).toEqual(FOUR)
    expect(typeOf(readSummaryFacts(storeSummaryFacts(FOUR)), 'Recognition routine').counts).not.toBeNull()
  })

  it('hides every type’s verdict counts and total in older facts once any count covers fewer than 4 teams, and nothing else', () => {
    // As stored: "1 decline" for Weekly one-on-ones, Workload rebalancing and Work-schedule redesign, "1 mixed result" for Coaching.
    const small = BEFORE_B04.byType.flatMap((t) => (t.counts ? VERDICT_LABELS.filter((l) => t.counts![l] > 0 && t.counts![l] < PLAYBOOK_MIN).map((l) => `${t.type}: ${t.counts![l]} ${l}`) : []))
    expect(small.length).toBeGreaterThan(0)
    const read = readSummaryFacts(JSON.stringify(BEFORE_B04))
    for (const t of read.byType) expect({ type: t.type, counts: t.counts, verdictTeams: t.verdictTeams }).toEqual({ type: t.type, counts: null, verdictTeams: null })
    // Tiers, confidence, outcome change, recommendation and every other figure stay as stored.
    const rest = (f: SummaryFacts) => ({ ...f, byType: f.byType.map(({ counts: _c, verdictTeams: _v, ...t }) => t) })
    expect(rest(read)).toEqual(rest(BEFORE_B04))
    // So the download shows none of them, nor a type's total.
    const html = renderSummaryHtml({ quarterLabel: read.quarterLabel, units: read.units, status: 'Approved', facts: read, wording: templateWording(read), approvedAt: new Date('2026-10-26T12:00:00Z'), approvedBy: 'Jordan Ellery', createdAt: new Date('2026-10-26T12:00:00Z') })
    expect(html).not.toMatch(/\b\d+ (?:decline|mixed result|meaningful improvement|no meaningful change)\b|from \d+ teams/)
    expect((html.match(/Not shown, so smaller groups cannot be worked out/g) ?? []).length).toBe(read.byType.filter((t) => t.recommendation).length)
  })

  it('keeps older counts only where the facts prove each one covers no team or at least 4, with no smaller group left over', () => {
    // Recognition routine alone shown, as B04 shows it: 5 and 5 of its 10 teams, against 15 and 24 teams in the headline.
    const recognition = typeOf(BEFORE_B04, 'Recognition routine')
    const only = { ...BEFORE_B04, byType: BEFORE_B04.byType.map((t) => (t === recognition ? t : { ...t, counts: null })) }
    const kept = readSummaryFacts(JSON.stringify(only))
    expect(typeOf(kept, 'Recognition routine')).toEqual(recognition)
    // A total beside hidden counts goes with them.
    for (const t of kept.byType.filter((x) => x.type !== 'Recognition routine')) expect([t.counts, t.verdictTeams], t.type).toEqual([null, null])

    const hidden = (f: SummaryFacts) => readSummaryFacts(JSON.stringify(f)).byType.every((t) => t.counts === null && t.verdictTeams === null)
    // Counts that add up to more than the type's teams are of interventions, and some team had two: not provably teams.
    expect(hidden({ ...only, byType: only.byType.map((t) => (t.type === 'Recognition routine' ? { ...t, verdictTeams: 9 } : t)) })).toBe(true)
    // 7 teams improved in all, 5 of them under the one shown type: subtracting would leave 2.
    expect(hidden({ ...only, verdictCounts: only.verdictCounts.map((v) => (v.label === 'Meaningful improvement' ? { ...v, teams: 7 } : v)) })).toBe(true)
    // When the one shown type covers every team with that verdict, none is left over.
    expect(hidden({ ...only, verdictCounts: only.verdictCounts.map((v) => (v.label === 'Meaningful improvement' ? { ...v, teams: 5 } : v)) })).toBe(false)
  })
})

describe('FR-12 numbers in connecting wording (D26, B04)', () => {
  const s = { db: { user: { findMany: async () => [] } } } as unknown as Parameters<typeof checkWording>[0]
  const problems = (results: string) => checkWording(s, { ...templateWording(FOUR), results }, FOUR)

  it('passes the template’s wording and ordinary figures, quarters, tiers, dates and years', async () => {
    expect(await checkWording(s, templateWording(FOUR), FOUR)).toEqual([])
    for (const results of [
      'Each figure covers at least four teams across the four sites and five intervention types in Q3 2026.',
      'Recognition routine coincided with 5 meaningful improvements from 10 teams, mostly in Tier 3.',
      'On-time check-ins ranged from 89% to 97%, and 39 teams carried out an intervention by October 26, 2026.',
      "Verdicts so far are spread across too few teams per result to show each one, as in Q2 '26 and Q3 '26.",
      'Meaningful improvements coincided with interventions on fifteen teams, and 24 teams showed no meaningful change.',
    ])
      expect(await problems(results), results).toEqual([])
  })

  it('reads a month with its year, and a day before its month, as a date, and still reads a figure beside one (D149)', async () => {
    // Before D149, "January 2026" read as the day January 20 and then the count 26, so these were refused.
    for (const results of [
      'Recognition routine coincided with 5 meaningful improvements from 10 teams since January 2026.',
      'Interventions started between Sept. 2025 and 12 January 2026 are included, and 39 teams carried out an intervention.',
      'The latest check-in counted here was on the 3rd of March 2026, as in Q3 2026.',
    ])
      expect(await problems(results), results).toEqual([])
    expect(await problems('Coaching coincided with 4 meaningful improvements since January 2026.')).toEqual(['Results: 4 is not one of the figures shown for Coaching.'])
    expect(await problems('By January 2026, 26 teams carried out an intervention.')).toEqual(["Results: 26 is not one of the summary's figures."])
  })

  it('refuses a count below 4, in digits or words', async () => {
    for (const [results, raw] of [
      ['Weekly one-on-ones coincided with 1 decline.', '1'],
      ['Three teams declined after workload rebalancing.', 'Three'],
      ['One team showed a mixed result.', 'One'],
      ['Only two of the teams with a verdict declined.', 'two'],
    ])
      expect(await problems(results), results).toContain(`Results: ${raw} is a count below 4, and summaries show no count that small.`)
  })

  it('refuses a count the facts hide for a type, even where another figure has the same value (B04)', async () => {
    // Coaching's counts are hidden; 4 is also the number of teams that did not carry out an intervention.
    expect(FOUR.completion.map((c) => c.teams)).toContain(4)
    expect(typeOf(FOUR, 'Coaching').counts).toBeNull()
    expect(await problems('Coaching coincided with 4 meaningful improvements.')).toEqual(['Results: 4 is not one of the figures shown for Coaching.'])
    expect(await problems('Weekly one-on-ones had verdicts on eight teams.')).toEqual(['Results: eight is not one of the figures shown for Weekly one-on-ones.'])
    // The owner's Draft, drafted before B04: each type's total, which B04 hides with its counts.
    const draft =
      'All five intervention types were marked "Keep testing." Work-schedule redesign coincided with 13 teams in the reviewed verdict group, recognition routine and coaching with 10 each, workload rebalancing with 9, and weekly one-on-ones with 8.'
    expect(await problems(draft)).toEqual([
      'Results: 13 is not one of the figures shown for Weekly one-on-ones, Recognition routine, Coaching, Workload rebalancing and Work-schedule redesign.',
      'Results: 8 is not one of the figures shown for Weekly one-on-ones, Recognition routine, Coaching, Workload rebalancing and Work-schedule redesign.',
    ])
  })
})
