// Read-only agent tools. Each one enforces the signed-in user's data scope on the server and
// returns only team-level, privacy-filtered numbers computed by the rules (never by the model).
import { quarterById } from '../../shared/calendar'
import { ITEM_IDS, OUTCOME_IDS, measureMeta, measureName, type MeasureId } from '../../shared/domain'
import type { Assessment } from '../../shared/types'
import type { AuthUser } from '../auth'
import { typeLabel, type Engine } from '../analysis/engine'
import { interventionSummary, playbook, quarterTrend, summaryFacts, teamSummary, weekTrend, type SummaryFacts } from '../analysis/reports'
import type { Scope } from '../scope'
import type { Services } from '../services'
import { summaryList } from '../routes/summaries'
import { teamsNamed, type SummaryCounts } from './check'
import { moded } from './history'
import type { ToolDef } from './llm'

export interface ToolContext {
  s: Services
  user: AuthUser
  scope: Scope
  engine: Engine
  modes: { pauseVerdicts: boolean; limitToDescriptions: boolean }
}

export const nullable = (type: string, extra: Record<string, unknown> = {}) => ({ type: [type, 'null'], ...extra })
export const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
export const fn = (name: string, description: string, parameters: Record<string, unknown>): ToolDef => ({ type: 'function', function: { name, description, parameters, strict: true } })

export const METRICS = [...ITEM_IDS, 'engagement', ...OUTCOME_IDS, 'response', 'work_completed'] as const

export const TOOL_DEFS: ToolDef[] = [
  fn('list_teams', "List the teams the user may see, with their unit, function and logged interventions. Use it to resolve team names in the question.", obj({})),
  fn(
    'list_decisions',
    'List interventions (decisions) the user may see, optionally for one team or type, with their current result label. Use it to find intervention ids.',
    obj({ team_id: nullable('string', { description: 'Team id such as "C" or "QQ", or null for all teams in scope' }), intervention_type: nullable('string', { description: 'Menu type or Other name, or null' }) }),
  ),
  fn(
    'compute_impact',
    'Assess whether a meaningful change followed an intervention, using the fixed PRD rules (baseline, after quarters, similar teams, ranges, label, tier, confidence, caveats, next step). Pass an intervention id, or a team id plus intervention type.',
    obj({ intervention_id: nullable('string'), team_id: nullable('string'), intervention_type: nullable('string') }),
  ),
  fn(
    'get_metric_trend',
    'Get a privacy-filtered trend for one team: quarterly survey items, engagement, outcomes and response rate, or weekly absenteeism, productivity, csat and work completed.',
    obj({ team_id: { type: 'string' }, metric: { type: 'string', enum: [...METRICS] }, granularity: { type: 'string', enum: ['quarter', 'week'] } }),
  ),
  fn(
    'get_playbook',
    'Get the organizational playbook: verdict counts by intervention type and function, with cells of fewer than 4 teams hidden.',
    obj({ outcome: { type: 'string', enum: ['all', ...OUTCOME_IDS] }, function: { type: 'string', enum: ['all', 'Customer service', 'Card disputes and fraud'] } }),
  ),
  fn('get_leadership_summary', "Get the leadership summary figures for the user's units for a quarter (HR business partners only). Quarter like \"2026Q3\", or null for the latest.", obj({ quarter: nullable('string') })),
  fn('search_library', 'Search the reference library: Gallup Q12 item wording and discussion questions, measure definitions and method notes.', obj({ query: { type: 'string' } })),
  fn('get_summaries', "List the leadership summaries the user has requested, drafts and approved, by quarter, with no figures (HR business partners only). Use it to find whether a quarter's draft exists.", obj({})),
  fn(
    'list_rollouts',
    "List the saves that logged one intervention for several of the user's teams together (rollouts), optionally of one type or logged on one date, with no counts. Code links the save they ask about to its entries on Interventions.",
    obj({ intervention_type: nullable('string', { description: 'Menu type or Other name, or null' }), logged_date: nullable('string', { description: 'YYYY-MM-DD, or null' }) }),
  ),
]

export const ANSWER_TYPES = ['verdict', 'completion', 'trend', 'playbook', 'summary', 'general', 'decline', 'clarify'] as const

export const FINAL_ANSWER: ToolDef = fn(
  'final_answer',
  'Give the final answer. Always finish by calling this exactly once.',
  obj({
    answer_type: { type: 'string', enum: [...ANSWER_TYPES] },
    restatement: { type: 'string', description: 'One sentence restating the question in neutral words; an empty string for a greeting or thanks' },
    explanation: { type: 'string', description: 'At most 80 words, using only facts and numbers from tool results or the facts sent; "coincided with" or "consistent with", never causal words' },
    intervention_ids: { type: 'array', items: { type: 'string' } },
    team_ids: { type: 'array', items: { type: 'string' } },
    trend_metric: nullable('string', { enum: [...METRICS, null] }),
    trend_granularity: nullable('string', { enum: ['quarter', 'week', null] }),
    playbook_outcome: nullable('string', { enum: ['all', ...OUTCOME_IDS, null] }),
    library_ids: { type: 'array', items: { type: 'string' } },
    decline_reason: nullable('string', { description: 'For declines: one plain-language sentence saying why, never a code' }),
    alternative: nullable('string', { description: 'For declines: one plain-language sentence offering something ImpactLoop can do instead' }),
    clarifying_question: nullable('string', { description: 'For clarify: one short question naming the options' }),
  }),
)

const r = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d

/**
 * A result line's meaning for the team, in words that cannot be read as the number falling: a rise in turnover is worse
 * for the team, and its line said "declined", which the model repeated as "turnover declined 78 pp" (RV-05).
 */
const FOR_THE_TEAM = { improved: 'improved', declined: 'got worse', 'no meaningful change': 'no meaningful change' } as const

/** An entry's kind apart from its name, which someone typed and so reaches the model only in a marked field (I2). */
const named = (iv: { type: string; otherName: string | null }) => ({ kind: iv.type === 'Other' ? 'Other' : 'Menu option', stored_name: iv.type === 'Other' ? iv.otherName : iv.type })

/** Compact, rounded facts about one assessment for the model (no data beyond what the UI shows). */
export function impactFacts(engine: Engine, id: string, modes: ToolContext['modes']) {
  const iv = engine.interventions.get(id)!
  const s = interventionSummary(engine, iv)
  const a: Assessment = s.assessment
  const descriptive = modes.pauseVerdicts || modes.limitToDescriptions
  // The result and next step in the words of the card beside the answer, which name the mode in force (govern-5).
  const shown = moded(a, modes)
  const confidenceReasons = descriptive ? [] : a.confidenceReasons
  const caveats = descriptive ? a.caveats.filter((c) => !/^Change matched/.test(c)) : a.caveats
  // The rules' own list, never ids read back out of sentences that quote a stored name. Those sentences say "Other: <name>
  // (IL-1068)"; the model reads the id there and the name in a marked field (I2).
  const overlapping = a.overlapIds.map((x) => engine.interventions.get(x)!)
  const idsOnly = (text: string) => [iv, ...overlapping].reduce((t, o) => t.replace(`${typeLabel(o)} (${o.id})`, o.id), text)
  return {
    intervention_id: id,
    team_id: iv.teamId,
    team: s.teamName,
    ...named(iv),
    overlapping: overlapping.map((o) => ({ intervention_id: o.id, ...named(o) })),
    focus_item: measureName(iv.assessedFocusItem),
    intended_outcome: measureName(iv.assessedOutcome),
    start_date: iv.startDate,
    status: s.status,
    completion: a.completion,
    result: shown.stateLabel,
    label: descriptive ? null : (a.label ?? null),
    tier: descriptive ? 1 : a.tier,
    tier_name: descriptive ? 'Descriptive' : a.tierName,
    confidence: descriptive ? null : (a.confidence ?? null),
    confidence_reasons: confidenceReasons.map(idsOnly),
    result_lines: a.lines.map((l) => {
      const change = r(l.estimate, l.decimals)
      return {
        measure: l.measureName,
        role: l.role,
        change,
        // Which way the number itself went, and apart from it what that meant for the team (lower turnover is better).
        moved: change > 0 ? 'rose' : change < 0 ? 'fell' : 'no change',
        likely_range: [r(l.low, l.decimals), r(l.high, l.decimals)],
        unit: l.unit,
        compared_with: descriptive ? null : a.tier === 3 ? 'similar teams' : 'own baseline',
        meaningful: descriptive ? null : l.meaningful,
        for_the_team: descriptive ? null : FOR_THE_TEAM[l.direction],
        before_after_change: r(l.beforeAfter, l.decimals),
        similar_teams_change: descriptive || l.comparisonChange === null ? null : r(l.comparisonChange, l.decimals),
        matched_similar_teams: descriptive ? null : l.matchedSimilarTeams,
        matched_broader_trend: descriptive ? null : l.matchedBroaderTrend,
      }
    }),
    // The after quarters the result uses: one that under half the team answered is left out, and a stopped result uses
    // none (home-5). Both headline lines use the same quarters.
    after_quarters_used: a.lines[0]?.quartersUsed ?? 0,
    comparison: descriptive ? null : (a.comparison?.description ?? 'No comparison group'),
    caveats: caveats.map(idsOnly),
    what_is_missing: a.missing,
    next_step: shown.nextStep,
    next_step_reason: descriptive ? '' : a.nextStepReason,
    earliest_verdict_date: a.earliestVerdictDate ?? null,
    final_verdict_date: a.finalVerdictDate ?? null,
  }
}

/**
 * A leadership summary's facts as the model reads them. Its started counts cover every intervention started by the
 * quarter's end (FR-12, B02, B13), as the summary page and the download say, so they are named and noted that way: beside
 * the quarter's label, a plain "started" was read as started during it (loopy-2). The answer's card, stored summaries, the
 * page and the download keep summaryFacts as it is.
 */
export function summaryForModel(f: SummaryFacts) {
  const { started, startedTeams, byType, ...facts } = f
  return {
    // First, so a rewrite, which reads the tools' first 6000 characters (agent.ts), always has it.
    note: `Every figure covers the interventions started by the end of ${f.quarterLabel}, not only those started during it, with verdicts as of then. Say "by the end of ${f.quarterLabel}" whenever you give how many interventions or teams started.`,
    ...facts,
    interventionsStartedByQuarterEnd: started,
    teamsWithInterventionsStartedByQuarterEnd: startedTeams,
    byType: byType.map(({ started: teams, type, ...t }) => ({ stored_name: type, ...t, teamsStartedByQuarterEnd: teams })),
  }
}

/** The started counts of a leadership summary the model read, for the answer check (loopy-2). */
export const startedCounts = (m: ReturnType<typeof summaryForModel>): SummaryCounts => ({
  quarterLabel: m.quarterLabel,
  counts: [m.interventionsStartedByQuarterEnd, m.teamsWithInterventionsStartedByQuarterEnd, ...m.byType.map((t) => t.teamsStartedByQuarterEnd)].filter((n): n is number => typeof n === 'number'),
})

/** Rows under their column names, given once: an HR business partner's summary at half the tokens of one object per row. */
export type SummaryTable = { columns: string[]; rows: (string | boolean | null)[][] }
type Summary = { teams: SummaryTable; interventions: SummaryTable }

/** Everything a scope summary holds, by Engine, and an Engine is one data revision (DataService), so a change makes a new one. */
const summaries = new WeakMap<Engine, Map<string, Summary>>()

/**
 * The teams and interventions in one scope, for the data message: the index a question is routed by, with no figures and no
 * members (FR-21: figures come only from tool results or focus facts). Keyed by the sorted ids, since a scope's own order
 * is not fixed and identical bytes are what the prompt cache needs. Tables, not objects: every prompt token counts against
 * the AI service's rate limit, cached or not, and a 48-team scope's keys alone were about half its size.
 */
export function scopeSummary(engine: Engine, user: AuthUser, scope: Scope, modes: ToolContext['modes']) {
  const teamIds = [...scope.teamIds].sort()
  const key = `${user.role}|${teamIds.join(',')}|${+modes.pauseVerdicts}${+modes.limitToDescriptions}`
  const memo = summaries.get(engine) ?? new Map<string, Summary>()
  summaries.set(engine, memo)
  let summary = memo.get(key)
  if (!summary) {
    summary = {
      teams: {
        columns: ['team_id', 'name', 'unit', 'function', 'below_privacy_minimum'],
        rows: teamIds.map((id) => {
          const t = teamSummary(engine, id)
          return [id, t.name, t.unitName, t.function, t.suppressed]
        }),
      },
      interventions: {
        columns: ['intervention_id', 'team_id', 'kind', 'stored_name', 'focus_item', 'intended_outcome', 'start_date', 'status', 'result'],
        rows: [...engine.interventions.values()]
          .filter((iv) => scope.teamIds.has(iv.teamId))
          .map((iv) => interventionSummary(engine, iv))
          .map((x) => {
            const n = named(x)
            return [x.id, x.teamId, n.kind, n.stored_name, x.focusItem, x.outcome, x.startDate, x.status, moded(x.assessment, modes).stateLabel]
          }),
      },
    }
    memo.set(key, summary)
  }
  return summary
}

/** G6: each save of one intervention for several teams (its batch id) with two or more entries in these teams, newest first. */
export function rollouts(engine: Engine, teamIds: Set<string>) {
  const saves = new Map<string, ReturnType<typeof interventionSummary>[]>()
  for (const iv of engine.interventions.values()) if (iv.batchId && teamIds.has(iv.teamId)) saves.set(iv.batchId, [...(saves.get(iv.batchId) ?? []), interventionSummary(engine, iv)])
  return [...saves].filter(([, rows]) => rows.length > 1).map(([id, rows]) => ({ id, rows })).sort((a, b) => b.rows[0].loggedDate.localeCompare(a.rows[0].loggedDate) || b.id.localeCompare(a.id))
}

/** IL ids written in text, upper-cased. */
export const idsIn = (text: string) => [...text.matchAll(/\bIL-\d+\b/gi)].map((m) => m[0].toUpperCase())

/**
 * The entries named outright in these texts, in the order the texts come: IL ids, then each named team's entries, newest
 * first. Only the asker's own, checked before the cap so an id outside the scope never takes a place.
 */
export function entriesNamed(engine: Engine, scope: Scope, texts: string[]) {
  const named = new Set<string>()
  for (const text of texts) {
    for (const id of idsIn(text)) named.add(id)
    for (const team of teamsNamed(text)) for (const iv of [...engine.interventions.values()].filter((x) => x.teamId === team).sort((a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id))) named.add(iv.id)
  }
  return [...named].filter((id) => scope.teamIds.has(engine.interventions.get(id)?.teamId ?? ''))
}

/** The entries whose facts go with this question: what it names first, then the last turn's, at most 4 (S3). */
export const focusEntries = (engine: Engine, scope: Scope, question: string, lastTurn: string) => entriesNamed(engine, scope, [question, lastTurn]).slice(0, 4)

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** A team id as the model may pass it ("Team c"). */
export const teamIdOf = (teamId: unknown) => String(teamId ?? '').toUpperCase().replace(/^TEAM\s+/, '')
/** Every tool's reply for a team outside the asker's scope. */
export const OUTSIDE_SCOPE = 'That team is outside the user’s scope. Do not share anything about it; say it is outside their teams and offer an alternative.'

export async function runTool(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<unknown> {
  const { engine, scope, modes } = ctx
  const inScope = (teamId: unknown) => typeof teamId === 'string' && scope.teamIds.has(teamId.toUpperCase().replace(/^TEAM\s+/, ''))
  const outside = { error: OUTSIDE_SCOPE }
  switch (name) {
    case 'list_teams': {
      if (!scope.teamLevel) return { teams: [], note: 'This role sees unit-level figures only.' }
      return {
        teams: [...scope.teamIds].sort().map((id) => {
          const t = teamSummary(engine, id)
          return {
            team_id: id,
            name: t.name,
            unit: t.unitName,
            function: t.function,
            members: t.suppressed ? null : t.members,
            below_privacy_minimum: t.suppressed,
            // Names only, under one marked key: this result is large, and repeats in every later round (I2, S3's cached share).
            stored_intervention_names: [...engine.interventions.values()].filter((iv) => iv.teamId === id).map((iv) => named(iv).stored_name),
          }
        }),
      }
    }
    case 'list_decisions': {
      const team = args.team_id ? teamIdOf(args.team_id) : null
      if (team && !inScope(team)) return outside
      const type = typeof args.intervention_type === 'string' ? norm(args.intervention_type) : null
      return {
        decisions: [...engine.interventions.values()]
          .filter((iv) => scope.teamIds.has(iv.teamId) && (!team || iv.teamId === team))
          .map((iv) => interventionSummary(engine, iv))
          .filter((x) => !type || norm(x.typeLabel).includes(type) || type.includes(norm(x.type)))
          .map((x) => ({ intervention_id: x.id, team_id: x.teamId, team: x.teamName, ...named(x), focus_item: x.focusItem, intended_outcome: x.outcome, start_date: x.startDate, status: x.status, result: modes.pauseVerdicts || modes.limitToDescriptions ? 'see compute_impact' : x.assessment.stateLabel })),
      }
    }
    case 'compute_impact': {
      let ids: string[] = []
      if (typeof args.intervention_id === 'string' && args.intervention_id) {
        const id = args.intervention_id.toUpperCase()
        const iv = engine.interventions.get(id)
        if (!iv) return { error: `No intervention ${id}. Use list_decisions to find ids.` }
        if (!scope.teamIds.has(iv.teamId)) return outside
        ids = [id]
      } else if (args.team_id) {
        const team = teamIdOf(args.team_id)
        if (!inScope(team)) return outside
        const type = typeof args.intervention_type === 'string' ? norm(args.intervention_type) : null
        ids = [...engine.interventions.values()]
          .filter((iv) => iv.teamId === team)
          .map((iv) => interventionSummary(engine, iv))
          .filter((x) => !type || norm(x.typeLabel).includes(type) || type.includes(norm(x.type)))
          .map((x) => x.id)
        if (!ids.length) return { error: `Team ${team} has no matching intervention. Use list_decisions.` }
      } else return { error: 'Pass intervention_id, or team_id with intervention_type.' }
      return { assessments: ids.map((id) => impactFacts(engine, id, modes)) }
    }
    case 'get_metric_trend': {
      const team = teamIdOf(args.team_id)
      if (!inScope(team)) return outside
      const t = teamSummary(engine, team)
      if (t.suppressed) return { team: t.name, below_privacy_minimum: true, points: [], note: 'Below the privacy minimum: no numbers can be shown for this team.' }
      const metric = String(args.metric)
      if (args.granularity === 'week') {
        const key = metric === 'work_completed' ? 'workCompleted' : metric
        if (!['absenteeism', 'productivity', 'csat', 'workCompleted'].includes(key)) return { error: 'Weekly trends exist for absenteeism, productivity, csat and work_completed only.' }
        const pts = weekTrend(engine, team, key as 'absenteeism').slice(-26)
        return { team: t.name, metric: metric, granularity: 'week', points: pts.map((p) => ({ week: p.period, value: p.value === null ? null : r(p.value, 1) })) }
      }
      const m = metric === 'work_completed' ? 'productivity' : metric
      const meta = measureMeta(m)
      return {
        team: t.name,
        metric: measureName(m as MeasureId),
        granularity: 'quarter',
        points: quarterTrend(engine, team, m as MeasureId).map((p) => ({ quarter: quarterById(p.period)!.label, value: p.value === null ? null : r(p.value, meta.decimals) })),
      }
    }
    case 'get_playbook': {
      if (ctx.modes.pauseVerdicts) return { note: 'Reviewers have paused verdicts, so the playbook shows no counts for now.', cells: [] }
      const withdrawn = await ctx.s.db.playbookWithdrawal.findMany()
      const cells = playbook(engine, String(args.outcome ?? 'all'), withdrawn, await ctx.s.menuTypes()).filter((c) => args.function === 'all' || !args.function || c.function === args.function)
      return {
        note: 'Cells with verdicts from fewer than 4 teams are hidden, and with an outcome chosen so is any cell that would let subtraction reveal one. Results coincided with interventions; they are not proof.',
        cells: cells.map((c) => (c.suppressed ? { stored_name: c.type, function: c.function, shown: false, reason: c.withdrawn ? 'withdrawn by reviewers' : 'too few teams' } : { stored_name: c.type, function: c.function, shown: true, teams: c.teams, counts: c.counts, tier3: c.tier3, tier2: c.tier2, overlaps: c.overlaps })),
      }
    }
    case 'get_leadership_summary': {
      if (ctx.user.role !== 'hrbp') return { error: 'Leadership summaries are requested by HR business partners.' }
      if (ctx.modes.pauseVerdicts) return { error: 'Reviewers have paused verdicts, so leadership summaries wait until they resume.' }
      const latest = engine.panel.quarterIds[engine.panel.quarterIds.length - 1]
      const q = typeof args.quarter === 'string' && engine.panel.quarterIds.includes(args.quarter) ? args.quarter : latest
      const e = await ctx.s.data.engineAsOf(q)
      return summaryForModel(summaryFacts(e, scope.unitIds, q, await ctx.s.menuTypes()))
    }
    case 'get_summaries': {
      if (ctx.user.role !== 'hrbp') return { error: 'Leadership summaries are requested by HR business partners.' }
      if (ctx.modes.pauseVerdicts) return { error: 'Reviewers have paused verdicts, so leadership summaries wait until they resume.' }
      return { summaries: await summaryList(ctx.s, ctx.user) }
    }
    case 'list_rollouts': {
      // G6: one save's entries for two or more of the user's teams, by its batch id; never a count, which code gives.
      const type = typeof args.intervention_type === 'string' ? norm(args.intervention_type) : null
      return {
        rollouts: rollouts(engine, scope.teamIds)
          .filter(({ rows: [x] }) => (!type || norm(x.typeLabel).includes(type) || type.includes(norm(x.type))) && (typeof args.logged_date !== 'string' || x.loggedDate === args.logged_date))
          .map(({ id, rows: [x] }) => ({ rollout_id: id, ...named(x), logged_date: x.loggedDate })),
      }
    }
    case 'search_library': {
      const words = norm(String(args.query ?? '')).split(' ').filter((w) => w.length > 2)
      // In id order, as SQLite returned them: on equal scores, the order decides which entries and items the model sees.
      const entries = await ctx.s.db.libraryEntry.findMany({ orderBy: { id: 'asc' } })
      const items = await ctx.s.db.gallupItem.findMany({ orderBy: { id: 'asc' } })
      const score = (text: string) => words.filter((w) => norm(text).includes(w)).length
      return {
        entries: entries
          .map((e) => ({ id: e.id, stored_title: e.title, stored_body: e.body, source: e.source, score: score(`${e.title} ${e.body}`) }))
          .filter((e) => e.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map(({ score: _s, ...e }) => e),
        gallup_items: items
          .map((i) => ({ id: i.id, name: i.name, wording: i.wording, score: score(`${i.id} ${i.name} ${i.wording}`) }))
          .filter((i) => i.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map(({ score: _s, ...i }) => i),
      }
    }
    default:
      return { error: `Unknown tool ${name}.` }
  }
}
