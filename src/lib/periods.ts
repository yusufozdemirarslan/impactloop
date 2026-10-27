// Assessment periods (PRD Section 7, "Periods").
import type { ItemId, QuarterPlan } from '../types'
import { FUTURE_QUARTERS, ORG, QUARTERS } from '../data/org'
import { addDays } from './dates'

const ALL = [...QUARTERS, ...FUTURE_QUARTERS]
export const quarterById = (id: string) => ALL.find((q) => q.id === id)!
export const isLoaded = (id: string) => quarterById(id).arrives <= ORG.currentDate

export interface FullPlan extends QuarterPlan {
  /** Loaded after quarters beyond the fourth (shown on charts, not assessed). */
  later: string[]
  /** Every after quarter, loaded or not, in order. */
  allAfter: string[]
}

/**
 * Baseline: the four latest quarters whose surveys closed before the start date.
 * After quarters: surveys opening at least six weeks after the start; any quarter in between is skipped.
 * Each after quarter is paired with the same season's baseline quarter.
 */
export function planQuarters(startDate: string, _focus?: ItemId): FullPlan {
  const baseline = ALL.filter((q) => q.surveyCloses < startDate).slice(-4).map((q) => q.id)
  const sixWeeks = addDays(startDate, 42)
  const allAfter = ALL.filter((q) => q.surveyOpens >= sixWeeks).map((q) => q.id)
  const skipped = ALL.filter((q) => q.surveyCloses >= startDate && q.surveyOpens < sixWeeks).map((q) => q.id)
  const loadedAfter = allAfter.filter(isLoaded)
  const after = loadedAfter.slice(0, 4)
  const later = loadedAfter.slice(4)
  const pairs: Record<string, string> = {}
  for (const a of allAfter) {
    const season = quarterById(a).season
    const b = baseline.find((id) => quarterById(id).season === season)
    if (b) pairs[a] = b
  }
  return { baseline, skipped, after, later, allAfter, pairs }
}

/** Number of after quarters a verdict needs: two, or four for Q12 (a past-year question). */
export const requiredAfter = (focus: ItemId) => (focus === 'Q12' ? 4 : 2)

/** When the last required after quarter arrives. Undefined if already loaded. */
export function earliestVerdictDate(startDate: string, focus: ItemId): string | undefined {
  const plan = planQuarters(startDate, focus)
  const need = plan.allAfter[requiredAfter(focus) - 1]
  if (!need) return undefined
  const arrives = quarterById(need).arrives
  return arrives > ORG.currentDate ? arrives : undefined
}

/** When the fourth after quarter, which gives the final verdict, arrives. */
export function finalVerdictDate(startDate: string): string {
  const plan = planQuarters(startDate)
  const fourth = plan.allAfter[3]
  return fourth ? quarterById(fourth).arrives : startDate
}
