// Success metrics (PRD Section 10, R-11), counted from first-party events in the audit log. Counts only, never
// shares: one account holds every role (D35), so a percentage of a handful of sign-ins would read as more than it is.
import type { SuccessMetricsDto } from '../../shared/api'
import { CHECK_IN_RESPONSES } from '../../shared/domain'
import { DEVICES, FIRST_RUN_STEPS, METRIC_EVENTS } from '../../shared/metrics'

type Row = { action: string; detail: string | null }
type Detail = Record<string, unknown>

/** Activation: a verdict opened within 10 minutes of signing in. */
const ACTIVATION_SECONDS = 600
/** Time to log: the PRD's target is under two minutes (Section 10). */
const LOG_TARGET_SECONDS = 120
/** Visits that start where verdicts can be opened. */
const WORK_ROLES = new Set(['hrbp', 'manager'])

/** A row's detail; anything that is not a JSON object reads as empty. */
const parse = (d: string | null): Detail => {
  try {
    const v: unknown = d ? JSON.parse(d) : null
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Detail) : {}
  } catch {
    return {}
  }
}
const visitOf = (d: Detail) => (typeof d.visit === 'string' ? d.visit : null)

/** The middle value in whole seconds; null when there is none. */
export function median(xs: number[]) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2)
}

export function successMetrics(rows: Row[]): SuccessMetricsDto {
  const events = rows.map((r) => ({ action: r.action, d: parse(r.detail) }))
  const rowsOf = (action: string) => events.filter((e) => e.action === action).map((e) => e.d)
  // Sign-ins from before measuring began carry no visit key, so they are not counted.
  const signInRows = rowsOf('sign-in').filter((d) => visitOf(d))
  const signIns = new Set(signInRows.filter((d) => WORK_ROLES.has(String(d.role))).map((d) => visitOf(d)!))
  // A verdict has a label; descriptive results and paused verdicts do not.
  const verdicts = rowsOf('verdict_viewed').filter((d) => typeof d.label === 'string')
  // Each counted sign-in's first verdict, in seconds after signing in.
  const first = new Map<string, number>()
  for (const d of verdicts) {
    const v = visitOf(d)
    if (!v || !signIns.has(v)) continue
    const s = typeof d.secondsSinceSignIn === 'number' ? d.secondsSinceSignIn : Infinity
    first.set(v, Math.min(first.get(v) ?? Infinity, s))
  }
  const saves = rowsOf('log_saved')
  const recorded = rowsOf('checkin_recorded')
  const lists = rowsOf('interventions_filtered')
  const steps = rowsOf('first_run_step')
  return {
    events: signInRows.length + events.filter((e) => (METRIC_EVENTS as readonly string[]).includes(e.action)).length,
    activation: {
      signIns: signIns.size,
      openedVerdict: first.size,
      within10Minutes: [...first.values()].filter((s) => s <= ACTIVATION_SECONDS).length,
      verdictsOpened: verdicts.length,
      fromDetail: verdicts.filter((d) => d.source === 'detail').length,
      fromAsk: verdicts.filter((d) => d.source === 'ask').length,
      improvements: verdicts.filter((d) => d.label === 'Meaningful improvement').length,
    },
    logging: {
      saves: saves.length,
      withAiFill: saves.filter((d) => d.aiFillUsed === true).length,
      // Saves with no form-open event are counted, but not timed.
      byDevice: DEVICES.map((device) => {
        const timed = saves.filter((d) => d.device === device && typeof d.durationSeconds === 'number').map((d) => d.durationSeconds as number)
        return { device, timed: timed.length, medianSeconds: median(timed), underTwoMinutes: timed.filter((s) => s < LOG_TARGET_SECONDS).length }
      }),
    },
    checkIns: {
      recorded: recorded.length,
      responses: CHECK_IN_RESPONSES.map((response) => ({ response, count: recorded.filter((d) => d.response === response).length })),
      late: recorded.filter((d) => d.late === true).length,
      onPhone: recorded.filter((d) => d.device === 'phone').length,
      undone: rowsOf('checkin_undone').length,
    },
    filters: {
      listViews: lists.length,
      withResult: lists.filter((d) => typeof d.result === 'string' && d.result !== 'all').length,
      improvements: lists.filter((d) => d.result === 'Meaningful improvement').length,
      searched: lists.filter((d) => d.searched === true).length,
    },
    // Each step counts a visit once, however often the card showed in it.
    firstRun: FIRST_RUN_STEPS.map((step) => ({ step, signIns: new Set(steps.filter((d) => d.step === step).map((d, i) => visitOf(d) ?? `row ${i}`)).size })),
  }
}
