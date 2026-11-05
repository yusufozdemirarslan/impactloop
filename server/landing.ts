// The public landing page at / (landing.html): one page for every visitor, signed in or not. Each {{name}} in it is
// filled in here as the page is sent: the price from shared/pricing.ts (the one place it is set), the Q12 notice from
// the reference data the database is seeded from, this site's own address for the link-preview tags, and the header's
// account link: Sign in, to the existing sign-in page, or Open app, to the signed-in role's own first screen. The page
// itself runs no script, so it calls no API.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Request } from 'express'
import { ROLE_HOME } from '../shared/access'
import { PRICE, PRICE_UNIT } from '../shared/pricing'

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
