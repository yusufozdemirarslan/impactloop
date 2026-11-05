// The public landing page at / (landing.html): one page for every visitor, signed in or not. Each {{name}} in it is
// filled in here as the page is sent: the price and its worked example from shared/pricing.ts (the one place the price
// is set), the rules the page quotes from shared/domain.ts (the constants the rules engine uses), the Q12 notice from
// the reference data the database is seeded from, this site's own address for the link-preview tags, and the header's
// account link: Sign in, to the existing sign-in page, or Open app, to the signed-in role's own first screen. The page
// itself runs no script, so it calls no API.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Request } from 'express'
import { ROLE_HOME } from '../shared/access'
import {
  BASELINE_QUARTERS,
  COMPARISON_MIN,
  ITEM_THRESHOLD,
  LOG_LIMIT_DAYS,
  MIN_AFTER_QUARTERS,
  MIN_AFTER_QUARTERS_Q12,
  MIN_BASELINE_QUARTERS,
  OUTCOMES,
  PRIVACY_MIN,
  SIMILAR_BAND,
  type OutcomeId,
} from '../shared/domain'
import { PRICE, PRICE_EXAMPLE, PRICE_EXAMPLE_SEATS, PRICE_UNIT } from '../shared/pricing'

/** An outcome's meaningful-change threshold, written as the app writes it (one decimal for absenteeism's 1.0 points). */
const threshold = (id: OutcomeId, decimals: number) => OUTCOMES.find((o) => o.id === id)!.threshold.toFixed(decimals)

/**
 * The rules the page states, from the constants the rules engine uses, so the page cannot drift from them (PRD
 * Sections 7 and 9): the evidence minimum (baseline and after quarters, the logging limit), the privacy minimum, what
 * makes a comparison group, and the smallest change that counts as meaningful on a survey item and on each outcome.
 */
export const RULE_VALUES: Readonly<Record<string, string>> = {
  baselineQuarters: String(BASELINE_QUARTERS),
  minBaselineQuarters: String(MIN_BASELINE_QUARTERS),
  minAfterQuarters: String(MIN_AFTER_QUARTERS),
  minAfterQuartersQ12: String(MIN_AFTER_QUARTERS_Q12),
  logLimitDays: String(LOG_LIMIT_DAYS),
  privacyMin: String(PRIVACY_MIN),
  comparisonMin: String(COMPARISON_MIN),
  similarBand: SIMILAR_BAND.toFixed(2),
  itemThreshold: ITEM_THRESHOLD.toFixed(2),
  turnoverThreshold: threshold('turnover', 0),
  absenteeismThreshold: threshold('absenteeism', 1),
  productivityThreshold: threshold('productivity', 0),
  csatThreshold: threshold('csat', 0),
}

let notice: string | undefined
/** Gallup's notice for the Q12 item wording the product shots show, as the app's footer gives it. */
function gallupNotice(): string {
  notice ??= (JSON.parse(readFileSync(join('data', 'reference', 'gallup.json'), 'utf8')) as { notice: string }).notice
  return notice
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The header's account link: Sign in when no one is signed in, otherwise Open app to the role's own first screen. */
export function accountLink(user: Express.User | undefined): { href: string; label: string } {
  return user ? { href: ROLE_HOME[user.role], label: 'Open app' } : { href: '/login', label: 'Sign in' }
}

/**
 * The site's own address for the canonical link and the link-preview tags: on Vercel its production domain, so every
 * deployment URL and alias names the same page and no request's Host header chooses it; elsewhere the address the page
 * was asked for (behind Vercel's proxy req.protocol is https, as server/app.ts trusts that one hop).
 */
export function siteOrigin(req: Request, env: NodeJS.ProcessEnv = process.env): string {
  const production = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  return production ? `https://${production}` : `${req.protocol}://${req.get('host') ?? 'localhost'}`
}

/** Every value landing.html names, for this request. */
export function landingValues(req: Request): Record<string, string> {
  const account = accountLink(req.user)
  return {
    origin: siteOrigin(req),
    accountHref: account.href,
    accountLabel: account.label,
    price: PRICE,
    priceUnit: PRICE_UNIT,
    exampleSeats: String(PRICE_EXAMPLE_SEATS),
    exampleTotal: PRICE_EXAMPLE,
    ...RULE_VALUES,
    gallupNotice: gallupNotice(),
    year: String(new Date().getFullYear()),
  }
}

/**
 * The page as it is sent: the template's notes for whoever maintains it are left out, and each {{name}} is filled in
 * with its value, escaped for HTML. A name with no value stops the page instead of showing.
 */
export function fillLanding(template: string, values: Record<string, string>): string {
  return template.replace(/<!--[\s\S]*?-->\s*/g, '').replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`landing.html names {{${name}}}, which server/landing.ts does not fill in.`)
    return escapeHtml(values[name])
  })
}
