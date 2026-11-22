// Turns a generated dataset into the committed files: CSV tables, prepared quarter bundles
// (FR-16) and data/ground_truth.json. Output is byte-identical for the same seed.
import { ALL_QUARTERS, quarterById } from '../../shared/calendar'
import { addDays, daysBetween } from '../../shared/dates'
import { ITEM_IDS, RULE_VERSION, measureMeta, measureName } from '../../shared/domain'
import { Engine } from '../analysis/engine'
import { falseStartTest } from '../analysis/falseStart'
import { summaryFacts } from '../analysis/reports'
import { mean, round, variance } from '../analysis/stats'
import { toCsv } from './csv'
import { TABLES, type BundleManifest } from './contract'
import { BASE_QUARTERS, CURRENT_DATE, PREPARED_QUARTERS, SEED, rawFromDataset, type Dataset } from './generator'
import { DEPARTMENTS, ORG_NAME, UNITS, sizeBand, teamName } from './org'
import { PLANTED } from './planted'

const cols = (t: keyof typeof TABLES) => TABLES[t].columns.map((c) => c.name)
const fmt = (x: number | null | undefined, d: number) => (x === null || x === undefined || Number.isNaN(x) ? '' : x.toFixed(d))

/** Natural questions for each planted decision, asked by the HR business partner who covers the team. */
export const PLANTED_QUESTIONS: Record<string, string> = {
  'IL-0961': 'Did the work-schedule redesign on Investment Services reduce absenteeism?',
  'IL-0984': 'Did workload rebalancing on Card Fraud Detection work?',
  'IL-1008': 'Did coaching help Consumer Lending?',
  'IL-1011': 'Did the work-schedule redesign on Overdraft Services lower absenteeism?',
  'IL-1016': 'Did no-meeting Wednesdays raise productivity on Retirement Accounts?',
  'IL-1042': 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?',
  'IL-1043': 'Is the recognition routine on Credit Card Services working?',
  'IL-1044': 'Absenteeism fell on Small Business Banking after the work-schedule redesign. Did the redesign do that?',
  'IL-1045': 'Did the recognition routine on Premier Client Services improve productivity?',
  'IL-1046': 'Did coaching on Premier Client Services make a difference?',
  'IL-1047': 'Is the recognition routine on Dispute Resolution working?',
  'IL-1048': 'Did the schedule redesign on Wealth Advisory reduce absenteeism?',
  'IL-1049': 'Did workload rebalancing on Account Opening reduce turnover?',
  'IL-1050': 'Did the recognition routine on Deposit Account Services raise productivity?',
  'IL-1051': 'How is Identity Theft Response doing since its weekly one-on-ones started?',
  'IL-1055': 'What happened with coaching on Auto Loan Servicing?',
  'IL-1060': 'Did the flexible hours pilot reduce absenteeism on Digital Wallet Support?',
  'IL-1068': 'How is the peer buddy program on Online Banking Support going?',
  'IL-1077': 'Has coaching on Home Equity Lending made a difference yet?',
}

function checkInRows(ds: Dataset, filter: (recorded: string | null, due: string) => boolean, cutoff: string) {
  const ordered = [...ds.checkIns].sort((a, b) => a.interventionId.localeCompare(b.interventionId) || a.number - b.number)
  return ordered
    .map((c, i) => ({ c, id: `CI-${String(i + 1).padStart(4, '0')}` }))
    .filter(({ c }) => filter(c.recordedDate, c.dueDate))
    .map(({ c, id }) => {
      const recorded = c.recordedDate && c.recordedDate < cutoff ? c.recordedDate : null
      const late = recorded ? daysBetween(c.dueDate, recorded) : null
      return {
        check_in_id: id,
        intervention_id: c.interventionId,
        team_id: c.teamId,
        check_in_number: c.number,
        due_date: c.dueDate,
        recorded_date: recorded,
        response: recorded ? c.response : null,
        days_late: late,
        check_in_status: recorded ? (late! > 7 ? 'Late' : 'On time') : c.dueDate < cutoff ? 'Not recorded' : '',
      }
    })
}

function weekRows(ds: Dataset, from: string, to: string) {
  return ds.weeks
    .filter((w) => w.weekStart >= from && w.weekStart < to)
    .sort((a, b) => a.teamId.localeCompare(b.teamId) || a.weekStart.localeCompare(b.weekStart))
    .map((w) => ({
      synthetic_marker: true,
      team_id: w.teamId,
      week_start: w.weekStart,
      quarter_id: w.quarterId,
      headcount: w.headcount,
      hires: w.hires,
      voluntary_leavers: w.voluntaryLeavers,
      scheduled_hours: fmt(w.scheduledHours, 1),
      absence_hours: fmt(w.absenceHours, 1),
      paid_hours: fmt(w.paidHours, 1),
      contacts_handled: w.contactsHandled,
      csat_responses: w.csatResponses,
      csat_score: fmt(w.csatScore, 2),
    }))
}

function surveyRows(ds: Dataset, quarters: string[]) {
  return ds.surveys
    .filter((s) => quarters.includes(s.quarterId))
    .sort((a, b) => a.teamId.localeCompare(b.teamId) || a.quarterId.localeCompare(b.quarterId))
    .map((s) => {
      const q = quarterById(s.quarterId)!
      const row: Record<string, unknown> = {
        synthetic_marker: true,
        team_id: s.teamId,
        quarter_id: s.quarterId,
        survey_type: s.surveyType,
        survey_open: q.surveyOpens,
        survey_close: q.surveyCloses,
        headcount: s.headcount,
        responses: s.responses,
        response_rate: fmt(s.headcount ? (100 * s.responses) / s.headcount : 0, 1),
        privacy_suppressed: s.privacySuppressed,
      }
      for (const i of ITEM_IDS) {
        row[`item_avg_${i}`] = fmt(s.means[i], 2)
        row[`item_sd_${i}`] = fmt(s.sds[i], 2)
      }
      return row
    })
}

export function buildFiles(ds: Dataset): Map<string, string> {
  const files = new Map<string, string>()
  const put = (path: string, content: string) => files.set(path, content)

  put('data/csv/units.csv', toCsv(cols('units'), UNITS.map((u) => ({ unit_id: u.id, unit_name: u.name }))))
  put('data/csv/departments.csv', toCsv(cols('departments'), DEPARTMENTS.map((d) => ({ department_id: d.id, department_name: d.name, unit_id: d.unitId, function: d.function }))))
  put(
    'data/csv/teams.csv',
    toCsv(
      cols('teams'),
      ds.teams.map((t) => ({ team_id: t.id, team_name: t.name, unit_id: t.unitId, unit: t.unitName, department_id: t.departmentId, function: t.function, nominal_headcount: t.nominalHeadcount, size_band: sizeBand(t.nominalHeadcount) })),
    ),
  )
  put(
    'data/csv/quarters.csv',
    toCsv(
      cols('quarters'),
      ALL_QUARTERS.map((q) => ({ quarter_id: q.id, label: q.label, short: q.short, season: q.season, survey_kind: q.surveyKind, first_day: q.firstDay, last_day: q.lastDay, survey_opens: q.surveyOpens, survey_closes: q.surveyCloses, arrives: q.arrives, loaded: BASE_QUARTERS.includes(q.id) })),
    ),
  )
  put('data/csv/team_weeks.csv', toCsv(cols('team_weeks'), weekRows(ds, '0000-01-01', CURRENT_DATE)))
  put('data/csv/team_quarter_surveys.csv', toCsv(cols('team_quarter_surveys'), surveyRows(ds, BASE_QUARTERS)))
  put(
    'data/csv/intervention_log.csv',
    toCsv(
      cols('intervention_log'),
      [...ds.interventions]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((iv) => ({
          intervention_id: iv.id,
          synthetic_marker: true,
          team_id: iv.teamId,
          intervention_type: iv.type,
          other_name: iv.otherName,
          playbook_category: iv.playbookCategory,
          focus_item: iv.focusItem,
          intended_outcome: iv.outcome,
          start_date: iv.startDate,
          logged_date: iv.loggedDate,
          days_to_log: daysBetween(iv.startDate, iv.loggedDate),
          owner: iv.owner,
          check_in_interval_weeks: iv.checkInWeeks,
          stopped_date: iv.stoppedDate,
        })),
    ),
  )
  put('data/csv/check_ins.csv', toCsv(cols('check_ins'), checkInRows(ds, () => true, CURRENT_DATE)))

  // The approved template's wide team-quarter table, derived for reference (not loaded).
  const engine = new Engine(rawFromDataset(ds, BASE_QUARTERS, CURRENT_DATE))
  const wideCols = [
    'record_id', 'synthetic_marker', 'quarter', 'survey_type', 'survey_open', 'survey_close', 'unit', 'team_id', 'function', 'headcount', 'responses', 'response_rate', 'privacy_suppressed',
    ...ITEM_IDS.map((i) => `item_avg_${i}`), 'engagement_score', 'voluntary_leavers', 'voluntary_turnover', 'absenteeism', 'productivity', 'customer_satisfaction', 'active_interventions',
  ]
  let n = 0
  const wide = ds.teams.flatMap((t) =>
    BASE_QUARTERS.map((qid) => {
      const q = quarterById(qid)!
      const s = ds.surveys.find((x) => x.teamId === t.id && x.quarterId === qid)!
      const cell = engine.panel.cell(t.id, qid)!
      const active = ds.interventions.filter((iv) => iv.teamId === t.id && engine.activeIn(iv, q.firstDay, q.lastDay)).map((iv) => iv.id)
      const row: Record<string, unknown> = {
        record_id: `TQ-${String(++n).padStart(4, '0')}`,
        synthetic_marker: true,
        quarter: qid,
        survey_type: s.surveyType,
        survey_open: q.surveyOpens,
        survey_close: q.surveyCloses,
        unit: t.unitName,
        team_id: t.id,
        function: t.function,
        headcount: s.headcount,
        responses: s.responses,
        response_rate: fmt(s.headcount ? (100 * s.responses) / s.headcount : 0, 1),
        privacy_suppressed: s.privacySuppressed,
        engagement_score: fmt(cell.engagement, 2),
        voluntary_leavers: cell.outcomeReportable ? cell.leavers : '',
        voluntary_turnover: fmt(cell.outcomes.turnover?.value, 1),
        absenteeism: fmt(cell.outcomes.absenteeism?.value, 1),
        productivity: fmt(cell.outcomes.productivity?.value, 1),
        customer_satisfaction: fmt(cell.outcomes.csat?.value, 1),
        active_interventions: active.join('; '),
      }
      for (const i of ITEM_IDS) row[`item_avg_${i}`] = fmt(s.means[i], 2)
      return row
    }),
  )
  put('data/csv/team_quarter_data.csv', toCsv(wideCols, wide))

  // Prepared quarters for "Add next quarter" (FR-16).
  let from = CURRENT_DATE
  for (const qid of PREPARED_QUARTERS) {
    const to = quarterById(qid)!.arrives
    const weeks = weekRows(ds, from, to)
    const surveys = surveyRows(ds, [qid])
    const checkIns = checkInRows(ds, (rec) => !!rec && rec >= from && rec < to, to)
    const manifest: BundleManifest = {
      quarter: qid,
      synthetic: true,
      seed: SEED,
      files: ['team_weeks.csv', 'team_quarter_surveys.csv', 'check_ins.csv'],
      rows: { 'team_weeks.csv': weeks.length, 'team_quarter_surveys.csv': surveys.length, 'check_ins.csv': checkIns.length },
      note: `Synthetic data for ${quarterById(qid)!.label}: weekly metrics from ${from} to ${addDays(to, -1)}, the quarter's survey, and check-ins recorded in that period.`,
    }
    put(`data/quarters/${qid}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n')
    put(`data/quarters/${qid}/team_weeks.csv`, toCsv(cols('team_weeks'), weeks))
    put(`data/quarters/${qid}/team_quarter_surveys.csv`, toCsv(cols('team_quarter_surveys'), surveys))
    put(`data/quarters/${qid}/check_ins.csv`, toCsv(cols('check_ins'), checkIns))
    from = to
  }

  put('data/ground_truth.json', JSON.stringify(groundTruth(ds, engine), null, 2) + '\n')
  return files
}

function normalVariation(engine: Engine, teamId: string, m: string, baseline: string[]) {
  if (m.startsWith('Q')) {
    const vals = baseline.map((q) => engine.panel.measure(teamId, q, m)?.value).filter((x): x is number => x !== undefined)
    return { basis: 'quarter-to-quarter SD of the baseline survey results', value: vals.length > 1 ? Math.sqrt(variance(vals)) : null }
  }
  if (m === 'turnover') {
    const vals = baseline.map((q) => engine.panel.measure(teamId, q, m)?.value).filter((x): x is number => x !== undefined)
    return { basis: 'quarter-to-quarter SD of baseline turnover (leavers are counted by quarter)', value: vals.length > 1 ? Math.sqrt(variance(vals)) : null }
  }
  const weeks = engine.panel.weeks(teamId).filter((w) => baseline.includes(w.quarterId))
  const vals = weeks.map((w) => (m === 'absenteeism' ? w.absenteeism : m === 'productivity' ? w.productivity : w.csat)).filter((x): x is number => x !== null)
  return { basis: 'week-to-week SD in the baseline quarters', value: vals.length > 1 ? Math.sqrt(variance(vals)) : null }
}

function groundTruth(ds: Dataset, engine: Engine) {
  const decisions = PLANTED.filter((p) => p.expect).map((p) => {
    const a = engine.assess(p.id)
    const team = ds.teams.find((t) => t.id === p.teamId)!
    const measures = [p.focus, p.outcome].map((m) => {
      const line = a.lines.find((l) => l.measure === m)
      const nv = normalVariation(engine, p.teamId, m, a.plan.baseline)
      const planted = m === p.focus ? p.effect.focus : p.effect.outcome
      const size = line ? (a.tier === 3 ? line.estimate : line.beforeAfter) : null
      return {
        metric: m,
        metric_name: measureName(m),
        planted_change: m === 'turnover' && p.leavers ? 'whole leavers per quarter (see leavers)' : planted,
        approximate_size: size === null ? null : round(size, measureMeta(m).decimals),
        likely_range: line ? [round(line.low, measureMeta(m).decimals), round(line.high, measureMeta(m).decimals)] : null,
        normal_variation: nv.value === null ? null : round(nv.value, 2),
        normal_variation_basis: nv.basis,
        size_to_variation_ratio: size !== null && nv.value ? round(Math.abs(size) / nv.value, 1) : null,
      }
    })
    return {
      decision: p.id,
      team: team.name,
      unit: team.unitName,
      function: team.function,
      intervention: p.type === 'Other' ? `Other: ${p.otherName}` : p.type,
      focus_item: p.focus,
      intended_outcome: p.outcome,
      start_date: p.start,
      kind: p.kind,
      story: p.story,
      question: PLANTED_QUESTIONS[p.id],
      expected_verdict: p.expect!.label ?? a.stateLabel,
      expected_state: p.expect!.state,
      expected_direction: p.expect!.direction,
      expected_tier: p.expect!.tier,
      expected_confidence: p.expect!.confidence ?? null,
      expected_next_step: p.expect!.nextStep,
      expected_caveat: p.expect!.matchedSimilarTeams ? 'Change matched similar teams' : null,
      expected_earliest_verdict_date: p.expect!.earliestVerdictDate ?? null,
      comparison_teams: a.comparison?.teams ?? null,
      leavers: p.leavers ?? null,
      metrics: measures,
    }
  })

  // Expected results after each added quarter (data guide, FR-26).
  const afterQuarters = PREPARED_QUARTERS.map((qid, i) => {
    const loaded = [...BASE_QUARTERS, ...PREPARED_QUARTERS.slice(0, i + 1)]
    const date = quarterById(qid)!.arrives
    const e = new Engine(rawFromDataset(ds, loaded, date))
    const counts: Record<string, number> = {}
    for (const iv of ds.interventions) {
      const a = e.assess(iv.id)
      const key = a.state === 'verdict' ? a.label! : a.stateLabel
      counts[key] = (counts[key] ?? 0) + 1
    }
    return {
      quarter_added: qid,
      current_date: date,
      verdict_counts: counts,
      planted: PLANTED.filter((p) => p.expect).map((p) => {
        const a = e.assess(p.id)
        return { decision: p.id, team: teamName(p.teamId), result: a.state === 'verdict' ? `${a.label}, Tier ${a.tier}, ${a.confidence}` : a.stateLabel, next_step: a.nextStep }
      }),
    }
  })

  const fs = falseStartTest(engine)
  const verdicts = ds.interventions.map((iv) => engine.assess(iv.id))
  return {
    organization: `${ORG_NAME} (synthetic)`,
    generated_with: { seed: SEED, rules: RULE_VERSION, current_date: CURRENT_DATE, history: `${BASE_QUARTERS[0]} to ${BASE_QUARTERS[BASE_QUARTERS.length - 1]}` },
    vocabulary: {
      'Meaningful improvement': 'positive',
      Decline: 'negative',
      'Mixed result': 'mixed',
      'No meaningful change': 'no clear impact',
      'Below the evidence minimum': 'too early to tell',
      'Not reportable, unreliable, not carried out, completion unknown, stopped': 'no verdict',
    },
    starting_levels: {
      engagement_score: round(mean(ds.teams.map((t) => engine.panel.measure(t.id, BASE_QUARTERS[0], 'engagement')?.value).filter((x): x is number => x !== undefined)), 2),
      q00_overall_satisfaction: round(mean(ds.teams.map((t) => engine.panel.measure(t.id, BASE_QUARTERS[0], 'Q00')?.value).filter((x): x is number => x !== undefined)), 2),
      absenteeism_before_2026: 9.1,
      absenteeism_from_2026: 6.8,
      productivity: 104,
      customer_satisfaction: 78,
      voluntary_turnover: 34,
    },
    company_wide_events: [
      { date: '2026-01-05', event: 'Company-wide scheduling change', effect: 'Absenteeism falls about 2.3 points on every team and Q02 rises about 0.35 on customer service teams; it confounds schedule-related interventions started around January 2026.' },
    ],
    totals: {
      teams: ds.teams.length,
      interventions: ds.interventions.length,
      verdicts: verdicts.filter((a) => a.state === 'verdict').length,
      meaningful_improvements: verdicts.filter((a) => a.label === 'Meaningful improvement').length,
      declines: verdicts.filter((a) => a.label === 'Decline').length,
    },
    false_start_test: fs,
    decisions,
    after_two_quarters: PLANTED.filter((p) => p.expectAfterTwoQuarters).map((p) => ({
      decision: p.id,
      team: teamName(p.teamId),
      question: PLANTED_QUESTIONS[p.id],
      expected_verdict: p.expectAfterTwoQuarters!.label,
      expected_tier: p.expectAfterTwoQuarters!.tier,
      expected_confidence: p.expectAfterTwoQuarters!.confidence,
      expected_next_step: p.expectAfterTwoQuarters!.nextStep,
    })),
    expected_after_each_added_quarter: afterQuarters,
    // Acceptance scenario 5: the summary Mortgage Servicing's HR business partner (all four sites) gets for the last loaded quarter.
    acceptance_scenario_5_summary: {
      question: "Summarize last quarter's intervention results for the steering committee.",
      asked_by: 'HR business partner for all four sites',
      facts: summaryFacts(engine, new Set(UNITS.map((u) => u.id)), BASE_QUARTERS[BASE_QUARTERS.length - 1]),
    },
    limitations: [
      'All data is synthetic: a fictional bank with no real employees.',
      'Effects are planted, so verdicts can be checked against the truth; real interventions are noisier.',
      'Interventions logged while using the app show no planted effect and do not affect the playbook, summaries or comparison groups.',
      'Turnover is counted in whole leavers, so small teams have very wide turnover ranges.',
    ],
  }
}
