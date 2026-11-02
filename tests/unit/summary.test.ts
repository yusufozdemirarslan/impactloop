// Leadership summary facts (FR-12, PRD Sections 7 and 9): the requester's units and one quarter, no team
// or person named, no money, every team figure covering at least 4 teams, Section 7 recommendations,
// "not proof" caveats, and nothing from interventions logged during use (PRD Section 8).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { summaryFacts, type SummaryFacts } from '../../server/analysis/reports'
import type { RawData, RawIntervention } from '../../server/analysis/types'
import { rawFromCsv } from '../../server/data/load'
import { renderSummaryHtml, SUMMARY_COLORS, SUMMARY_FONT_FILES, SUMMARY_FONTS } from '../../server/routes/summaries'
import { DEMO_ACCOUNTS, TEST_ACCOUNTS } from '../../server/services/accounts'
import { quarterRange } from '../../shared/calendar'
import { PLAYBOOK_MIN, VERDICT_LABELS } from '../../shared/domain'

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
      if (t.verdictTeams === null) {
        expect(t.recommendation, t.type).toBeNull()
        expect(t.counts, t.type).toBeNull()
      } else {
        expect(t.verdictTeams, t.type).toBeGreaterThanOrEqual(PLAYBOOK_MIN)
        expect(RECOMMENDATIONS, t.type).toContain(t.recommendation)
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
      expect(t.verdictTeams, t.type).toBe(shown(verdictTeams))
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
    for (const t of other.byType) expect(t.recommendation === null ? null : RECOMMENDATIONS.includes(t.recommendation), t.type).toBe(t.verdictTeams === null ? null : true)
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
    expect(html).toContain('No intervention type has verdicts from at least 4 teams yet.')
    expect((html.match(/<svg\b/g) ?? []).length).toBe(1)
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
  })

  it('uses only the theme’s colors and fonts', () => {
    const theme = readFileSync('src/styles/theme.css', 'utf8')
    for (const [name, hex] of Object.entries(SUMMARY_COLORS)) expect(theme, name).toContain(`--color-${name}: ${hex};`)
    expect(theme).toContain(`--font-sans: ${SUMMARY_FONTS.sans};`)
    expect(theme).toContain(`--font-serif: ${SUMMARY_FONTS.serif};`)
    const html = renderSummaryHtml(doc(facts))
    const allowed = new Set<string>(Object.values(SUMMARY_COLORS))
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
