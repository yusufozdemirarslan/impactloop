// Fixed verdict rules (PRD Section 7). Every label, tier, confidence reason, caveat,
// next step and date shown in the demo is derived here from the mock numbers.
import type {
  Assessment,
  Completion,
  Confidence,
  Intervention,
  ItemId,
  MeasureId,
  ResultLine,
  ResultState,
  Tier,
  VerdictLabel,
} from '../types'
import { ITEMS, ITEM_THRESHOLD, ORG, OUTCOMES, TEAMS } from '../data/org'
import { COMPARISON, TEAM_DATA, quarterIndex } from '../data/series'
import { INTERVENTIONS, checkInQuarter } from '../data/interventions'
import { daysBetween, formatDate } from './dates'
import { earliestVerdictDate, planQuarters, quarterById, requiredAfter } from './periods'

export const TIER_NAMES: Record<Tier, string> = {
  1: 'Descriptive',
  2: 'Before/after',
  3: 'Compared with similar teams',
}

export const measureName = (m: MeasureId) => {
  const item = ITEMS.find((i) => i.id === m)
  if (item) return `${item.id} ${item.name}`
  if (m === 'engagement') return 'Engagement score'
  if (m === 'response') return 'Response rate'
  return OUTCOMES.find((o) => o.id === m)!.name
}

export const measureMeta = (m: MeasureId) => {
  const o = OUTCOMES.find((x) => x.id === m)
  if (o) return { unit: o.unit, decimals: o.decimals, direction: o.direction, threshold: o.threshold }
  return { unit: '', decimals: 2, direction: 1 as const, threshold: ITEM_THRESHOLD }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four']

function surveyQuarterOk(teamId: string, qid: string, item: ItemId) {
  const i = quarterIndex[qid]
  const d = TEAM_DATA[teamId]
  if (i === undefined) return false
  return d.measures[item][i] !== null && d.responses[i] >= ORG.privacyMinimum && d.responseRate[i] >= 0.5
}
const outcomeOk = (teamId: string, qid: string, m: MeasureId) => {
  const i = quarterIndex[qid]
  return i !== undefined && TEAM_DATA[teamId].measures[m][i] !== null
}

function completionOf(iv: Intervention, after: string[]): Completion {
  if (after.length === 0) return 'Not yet assessed'
  const recorded = iv.checkIns.filter((c) => c.recorded && after.includes(checkInQuarter(c)))
  if (after.some((q) => !recorded.some((c) => checkInQuarter(c) === q))) return 'Completion unknown'
  const notDone = recorded.filter((c) => c.response === 'Not done').length
  if (notDone > recorded.length / 2) return 'Not carried out'
  if (recorded.every((c) => c.response === 'Done as planned')) return 'Carried out'
  return 'Partly carried out'
}

/** Other interventions on the same team, active in any after quarter, sharing the focus item or intended outcome. */
function overlapsOf(iv: Intervention, after: string[]) {
  return INTERVENTIONS.filter((o) => {
    if (o.id === iv.id || o.teamId !== iv.teamId) return false
    if (o.focusItem !== iv.focusItem && o.outcome !== iv.outcome) return false
    return after.some((qid) => {
      const q = quarterById(qid)
      return o.startDate <= q.surveyCloses && (!o.stoppedDate || o.stoppedDate >= q.firstDay)
    })
  })
}

export const typeLabel = (iv: Intervention) => (iv.type === 'Other' ? `Other: ${iv.otherName}` : iv.type)

function assessInternal(iv: Intervention): Assessment {
  const team = TEAMS.find((t) => t.id === iv.teamId)!
  const data = TEAM_DATA[iv.teamId]
  const plan = planQuarters(iv.startDate)
  const after = plan.after
  const comp = COMPARISON[iv.id]
  const loggedDelay = daysBetween(iv.startDate, iv.loggedDate)
  const completion = completionOf(iv, after)
  const measures: [ResultLine['role'], MeasureId][] = [
    ['Focus item', iv.focusItem],
    ['Intended outcome', iv.outcome],
  ]

  const privacyBlocked = team.members < ORG.privacyMinimum
  const baselineOk = plan.baseline.filter((q) => surveyQuarterOk(iv.teamId, q, iv.focusItem) && outcomeOk(iv.teamId, q, iv.outcome)).length
  const afterOk = after.filter((q) => surveyQuarterOk(iv.teamId, q, iv.focusItem) && outcomeOk(iv.teamId, q, iv.outcome)).length
  const need = requiredAfter(iv.focusItem)
  const defensible = iv.spec.comparisonTeams >= ORG.comparisonMinimum && iv.spec.comparisonInStep

  let state: ResultState
  if (iv.stoppedDate) state = 'stopped'
  else if (privacyBlocked || baselineOk < 3) state = 'not-reportable'
  else if (loggedDelay > 30) state = 'unreliable'
  else if (completion === 'Not carried out') state = 'not-carried-out'
  else if (completion === 'Completion unknown') state = 'completion-unknown'
  else if (afterOk < need) state = 'descriptive'
  else state = 'verdict'

  const tier: Tier = state === 'verdict' ? (defensible ? 3 : 2) : 1

  // Result lines: season-paired changes, against similar teams at Tier 3.
  const lines: ResultLine[] = []
  if (!privacyBlocked && state !== 'not-reportable') {
    for (const [role, m] of measures) {
      const usable = after.filter((q) => TEAM_DATA[iv.teamId].measures[m][quarterIndex[q]] !== null)
      if (usable.length === 0) continue
      const s = data.measures[m]
      const ba = mean(usable.map((q) => (s[quarterIndex[q]] as number) - (s[quarterIndex[plan.pairs[q]]] as number)))
      let est = ba
      const cs = comp?.measures[m]
      if (tier === 3 && cs) est = ba - mean(usable.map((q) => (cs[quarterIndex[q]] as number) - (cs[quarterIndex[plan.pairs[q]]] as number)))
      const meta = measureMeta(m)
      const hw = iv.spec.halfWidth[role === 'Focus item' ? 'focus' : 'outcome']
      const low = est - hw
      const high = est + hw
      const excludesZero = low > 0 || high < 0
      const meaningful = excludesZero && Math.abs(est) >= meta.threshold - 1e-9
      const good = est * meta.direction > 0
      const baMeaningfulGood = (ba - hw > 0 || ba + hw < 0) && Math.abs(ba) >= meta.threshold && ba * meta.direction > 0
      lines.push({
        measure: m,
        measureName: measureName(m),
        role,
        estimate: est,
        low,
        high,
        unit: meta.unit,
        decimals: meta.decimals,
        meaningful,
        direction: meaningful ? (good ? 'improved' : 'declined') : 'no meaningful change',
        beforeAfter: ba,
        matchedSimilarTeams: tier === 3 && !(meaningful && good) && baMeaningfulGood,
      })
    }
  }

  let label: VerdictLabel | undefined
  if (state === 'verdict') {
    const imp = lines.filter((l) => l.direction === 'improved').length
    const dec = lines.filter((l) => l.direction === 'declined').length
    label = imp > 0 && dec === 0 ? 'Meaningful improvement' : dec > 0 && imp === 0 ? 'Decline' : imp > 0 && dec > 0 ? 'Mixed result' : 'No meaningful change'
  }
  const matchedSimilarTeams = lines.some((l) => l.matchedSimilarTeams)

  // Confidence and caution flags.
  const overlaps = overlapsOf(iv, after)
  const confidenceReasons: string[] = []
  let confidence: Confidence | undefined
  if (state === 'verdict') {
    let level = tier === 3 ? 0 : 1
    if (after.length < 4) confidenceReasons.push(`Fewer than four after quarters (${COUNT_WORDS[after.length]} of four so far)`)
    if (completion === 'Partly carried out') confidenceReasons.push('Partly carried out')
    for (const o of overlaps) confidenceReasons.push(`Overlaps with ${typeLabel(o)} (${o.id}), which shares the ${o.outcome === iv.outcome ? 'intended outcome' : 'focus item'}`)
    const lowQuarter = [...plan.baseline, ...after].find((q) => {
      const i = quarterIndex[q]
      return i !== undefined && data.responseRate[i] < 0.6
    })
    if (lowQuarter) {
      const rate = Math.round(data.responseRate[quarterIndex[lowQuarter]] * 100)
      confidenceReasons.push(`A survey quarter used had a response rate below 60% (${quarterById(lowQuarter).label}: ${rate}%)`)
    }
    if (loggedDelay > 7) confidenceReasons.push(`Logged ${loggedDelay} days after the start`)
    if (lines.length === 2 && lines[0].direction !== lines[1].direction) confidenceReasons.push('Headline measures show different results')
    level = Math.min(2, level + confidenceReasons.length)
    confidence = (['High', 'Moderate', 'Low'] as const)[level]
  }

  // Caveats noted on every verdict, plus situational ones.
  const caveats = [
    'Synthetic data: results come from a simulated organization.',
    'Self-selection: teams that choose an intervention may differ from teams that do not.',
    'Planning and follow-through alone can bring a lift, whatever the intervention.',
  ]
  if (overlaps.length) caveats.push(`Overlapping interventions cannot be separated: ${[iv, ...overlaps].map((o) => `${typeLabel(o)} (${o.id})`).join(' and ')}.`)
  if (team.members < 10 && !privacyBlocked) caveats.push(`${team.name} has fewer than 10 members (${team.members}), so quarter-to-quarter swings are larger.`)
  if (lines.some((l) => {
    const t = measureMeta(l.measure).threshold
    return (l.high - l.low) / 2 >= 1.5 * t - 1e-9
  })) caveats.push('Very wide likely range: treat the estimate with extra care.')

  // What is missing and when a verdict becomes possible.
  const missing: string[] = []
  let earliest: string | undefined
  if (state === 'not-reportable') {
    if (privacyBlocked) missing.push(`${team.name} has fewer than ${ORG.privacyMinimum} members, below the privacy minimum. Its survey results and outcomes are excluded from every view and calculation.`)
    else missing.push(`Only ${baselineOk} of 4 baseline quarters meet the privacy minimum of ${ORG.privacyMinimum} responses; at least 3 are needed.`)
  }
  if (state === 'unreliable') missing.push(`Logged ${loggedDelay} days after the start date. Verdicts need logging within 30 days, so this result stays descriptive permanently.`)
  if (state === 'not-carried-out') missing.push('More than half of the check-ins in after quarters were Not done.')
  if (state === 'completion-unknown') {
    const gaps = after.filter((q) => !iv.checkIns.some((c) => c.recorded && checkInQuarter(c) === q))
    missing.push(`No check-in recorded in ${gaps.map((q) => quarterById(q).label).join(', ')}. A verdict is possible once it is recorded.`)
  }
  if (state === 'descriptive') {
    missing.push(`${need === 4 ? 'Four' : 'Two'} reportable after quarters are needed (${afterOk} of ${need} so far).`)
    earliest = earliestVerdictDate(iv.startDate, iv.focusItem)
  }

  // Recommended next step: the first matching rule applies.
  const bothImproved = lines.length === 2 && lines.every((l) => l.direction === 'improved')
  let nextStep: string
  let nextStepReason: string
  if (state === 'stopped') {
    nextStep = 'Discontinue, as the team chose'
    nextStepReason = `The team stopped this intervention on ${formatDate(iv.stoppedDate!)}.`
  } else if (state === 'not-reportable' || state === 'unreliable') {
    nextStep = 'No verdict possible; discuss in team reviews'
    nextStepReason = state === 'unreliable' ? 'The dates are unreliable, so no verdict can be reached.' : 'The results are not reportable under the privacy minimum.'
  } else if (state === 'not-carried-out') {
    nextStep = 'Adjust: complete or re-plan before assessing'
    nextStepReason = 'The intervention was not carried out, so its effect cannot be assessed.'
  } else if (state === 'completion-unknown') {
    nextStep = 'Record the missing check-in'
    nextStepReason = 'Completion is unknown until every after quarter has a check-in.'
  } else if (state === 'descriptive') {
    nextStep = 'Continue until a verdict is possible'
    nextStepReason = 'The evidence minimum is not met yet.'
  } else if (label === 'Mixed result') {
    nextStep = 'Adjust how it is done, and discuss with the team'
    nextStepReason = 'One headline measure improved and the other declined.'
  } else if (label === 'Meaningful improvement' && bothImproved && tier === 3 && confidence !== 'Low' && overlaps.length === 0) {
    nextStep = 'Expand to similar teams, or continue'
    nextStepReason = `Both headline measures improved against similar teams with ${confidence} confidence and no overlap.`
  } else if (label === 'Meaningful improvement' || confidence === 'Low') {
    nextStep = 'Continue and re-check at the next team review'
    nextStepReason = confidence === 'Low' ? 'The verdict has Low confidence.' : 'A meaningful improvement on one headline measure.'
  } else if (label === 'No meaningful change') {
    nextStep = 'Adjust how it is done, or discontinue'
    nextStepReason = `No meaningful change with ${confidence} confidence.`
  } else {
    nextStep = 'Adjust or discontinue, and discuss with the team'
    nextStepReason = `A decline with ${confidence} confidence.`
  }

  const fn = lower(team.function)
  const focusName = iv.focusItem
  const outcomeName = lower(measureName(iv.outcome))
  const comparison = iv.spec.comparisonTeams
    ? {
        teams: iv.spec.comparisonTeams,
        defensible,
        description: defensible
          ? `${iv.spec.comparisonTeams} other ${fn} teams with similar starting ${focusName} scores that ran nothing aimed at ${focusName} or ${outcomeName}`
          : `Only ${iv.spec.comparisonTeams} similar ${fn} teams qualified; at least ${ORG.comparisonMinimum} are needed, so the verdict stops at Tier 2`,
      }
    : undefined

  const stateLabel =
    state === 'verdict'
      ? label!
      : {
          descriptive: 'Below the evidence minimum',
          'not-reportable': 'Not reportable',
          unreliable: 'Descriptive only: dates unreliable',
          'not-carried-out': 'Not carried out',
          'completion-unknown': 'Completion unknown',
          stopped: 'Stopped',
        }[state]

  const a: Assessment = {
    interventionId: iv.id,
    state,
    stateLabel,
    label,
    tier,
    tierName: TIER_NAMES[tier],
    confidence,
    confidenceReasons,
    lines,
    completion,
    plan: { baseline: plan.baseline, skipped: plan.skipped, after, pairs: plan.pairs },
    comparison,
    matchedSimilarTeams,
    caveats,
    missing,
    earliestVerdictDate: earliest,
    nextStep,
    nextStepReason,
    expansionQualifies: nextStep.startsWith('Expand'),
    overlapIds: overlaps.map((o) => o.id),
    isFinal: state === 'verdict' && after.length >= 4,
    explanation: '',
  }
  a.explanation = explain(iv, a)
  return a
}

/** Plain-language explanation (at most 80 words) written only from the fixed facts above. */
function explain(iv: Intervention, a: Assessment): string {
  const team = TEAMS.find((t) => t.id === iv.teamId)!.name
  const type = lower(typeLabel(iv))
  const [f, o] = a.lines
  const nAfter = COUNT_WORDS[a.plan.after.length] ?? String(a.plan.after.length)
  const conf = a.confidence ? ` Confidence is ${a.confidence}${a.confidenceReasons.length ? `: ${a.confidenceReasons.map(lower).join('; ')}` : ''}.` : ''
  const n = a.comparison?.teams
  switch (a.state) {
    case 'verdict':
      if (a.label === 'Meaningful improvement') {
        const which = [f, o].filter((l) => l.direction === 'improved').map((l) => (l.role === 'Intended outcome' ? lower(l.measureName) : l.measureName))
        return a.tier === 3
          ? `${team}'s ${which.join(' and ')} improved more than at ${n} similar teams over ${nAfter} after quarters, consistent with ${type} contributing. This does not prove the intervention made the difference.${conf}`
          : `${team}'s improvement in ${which.join(' and ')} coincided with ${type}. Too few similar teams qualified for a fair comparison, so the team is compared with its own baseline only.${conf}`
      }
      if (a.label === 'No meaningful change')
        return `${team}'s ${f.measureName} and ${lower(o.measureName)} moved no more than at ${n} similar teams over ${nAfter} after quarters.${a.matchedSimilarTeams ? ' Before/after alone shows an improvement, but the change matched similar teams.' : ''}${conf}`
      if (a.label === 'Mixed result')
        return `${team}'s ${f.direction === 'improved' ? f.measureName : o.measureName} improved more than at similar teams, while ${lower(f.direction === 'declined' ? f.measureName : o.measureName)} declined. The two headline measures point in different directions.${conf}`
      return `${team}'s ${f.measureName} and ${lower(o.measureName)} moved in an unfavorable direction compared with ${n} similar teams. This is learning about the intervention, not about the manager.${conf}`
    case 'descriptive':
      return a.plan.after.length
        ? `Here is what has changed so far. ${team} has ${nAfter} after quarter${a.plan.after.length === 1 ? '' : 's'}; a verdict needs two. Changes are shown with their ranges and no label.`
        : `Here is what has changed so far: no after quarter has arrived yet. The next survey that counts opens in December 2026.`
    case 'not-reportable':
      return `${team}'s results are not reportable because they fall below the privacy minimum. ImpactLoop shows no numbers for this team, but the team can keep logging interventions and check-ins.`
    case 'unreliable':
      return `Here is what has changed so far. This intervention was logged ${daysBetween(iv.startDate, iv.loggedDate)} days after it started, so its dates are unreliable and the result stays descriptive.`
    case 'not-carried-out':
      return `Check-ins show ${type} was mostly Not done, so ImpactLoop cannot assess whether it made a difference. Completing or re-planning it comes first.`
    case 'completion-unknown':
      return `A check-in is missing for an after quarter, so completion is unknown. Once it is recorded, ImpactLoop reassesses this intervention.`
    case 'stopped':
      return `The team stopped ${type}. Check-ins ended at the stop and no verdict will be reached.`
  }
}

const CACHE = new Map<string, Assessment>()
export function assess(iv: Intervention): Assessment {
  if (!CACHE.has(iv.id)) CACHE.set(iv.id, assessInternal(iv))
  return CACHE.get(iv.id)!
}

export function formatChange(value: number, decimals: number, unit: string) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(decimals)}${unit ? ` ${unit}` : ''}`
}

export function formatRange(low: number, high: number, decimals: number) {
  const f = (v: number) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(decimals)}`
  return `${f(low)} to ${f(high)}`
}
