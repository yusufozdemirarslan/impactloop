// Which screens each role may open (PRD Section 4). The server enforces this on every page and
// API route; the client uses it only to hide navigation it cannot use.
import type { Role } from './domain'

export type Screen = 'home' | 'ask' | 'interventions' | 'log' | 'checkins' | 'teams' | 'playbook' | 'summary' | 'review' | 'dataguide' | 'library' | 'menu' | 'admin'

export const ROLE_SCREENS: Record<Role, Screen[]> = {
  hrbp: ['home', 'ask', 'interventions', 'log', 'checkins', 'teams', 'playbook', 'summary', 'library', 'menu'],
  manager: ['home', 'ask', 'interventions', 'log', 'checkins', 'teams', 'playbook', 'library'],
  leader: ['home', 'summary', 'library'],
  reviewer: ['review', 'dataguide', 'playbook', 'library'],
  admin: ['admin', 'library', 'menu'],
}

/** The Home screen's address. "/" is the public landing page (landing.html, server/landing.ts). */
export const HOME_PATH = '/app'

export const ROLE_HOME: Record<Role, string> = { hrbp: HOME_PATH, manager: HOME_PATH, leader: HOME_PATH, reviewer: '/review', admin: '/admin' }

export const CAN_ASK: Record<Role, boolean> = { hrbp: true, manager: true, leader: false, reviewer: false, admin: false }

/** Each screen's name, as the main navigation and the page titles show it. */
export const SCREEN_NAMES: Record<Screen, string> = {
  home: 'Home',
  ask: 'Ask',
  interventions: 'Interventions',
  log: 'Log intervention',
  checkins: 'Check-ins',
  teams: 'Team results',
  playbook: 'Playbook',
  summary: 'Leadership summary',
  review: 'Review queue',
  dataguide: 'Data guide',
  library: 'Library',
  menu: 'Menu',
  admin: 'Administration',
}

/** The one nav label that is not a page title: Playbook and Leadership summary as one item, for a role that holds both (D193). */
export const REPORTS_NAME = 'Reports'

/** A path without its query string, hash or trailing slashes. */
const bare = (path: string) => path.split(/[?#]/)[0].replace(/\/+$/, '') || '/'

/** The screen a page path belongs to, or null for unknown paths. A query string (such as a filter) is ignored. */
export function screenForPath(path: string): Screen | null {
  const p = bare(path)
  if (p === HOME_PATH) return 'home'
  if (p === '/ask') return 'ask'
  if (p === '/interventions' || /^\/interventions\/IL-\d{4,}$/.test(p)) return 'interventions'
  if (p === '/log') return 'log'
  if (p === '/check-ins') return 'checkins'
  if (p === '/teams' || /^\/teams\/[A-Z]{1,2}$/.test(p)) return 'teams'
  if (p === '/playbook') return 'playbook'
  if (p === '/summary') return 'summary'
  if (p === '/review') return 'review'
  if (p === '/data-guide') return 'dataguide'
  if (p === '/library') return 'library'
  if (p === '/menu') return 'menu'
  if (p === '/admin') return 'admin'
  return null
}

export const canOpen = (role: Role, screen: Screen) => ROLE_SCREENS[role].includes(screen)

/** The titles of the pages shown in place of a screen: an unknown path or record, and one the role or its scope may not open. */
export const NOT_FOUND_TITLE = 'Page not found · ImpactLoop'
export const NOT_AVAILABLE_TITLE = 'Not available · ImpactLoop'

/**
 * The browser title for a page path (WCAG 2.4.2): '<screen> · ImpactLoop', with the id first on a detail page
 * ('IL-1042 · Interventions · ImpactLoop', 'Mortgage Servicing · Team results · ImpactLoop', the name from the role's own
 * `teams`, none for a team outside them). `screens` are the ones the signed-in role may open; any other screen is titled
 * as the page it shows instead, as is an unknown path. A detail page whose record does not exist or is outside the scope
 * takes the same titles once the server says so (E2E-04).
 */
export function pageTitle(path: string, screens: readonly string[], teams: readonly { id: string; name: string }[] = []): string {
  const screen = screenForPath(path)
  if (!screen) return NOT_FOUND_TITLE
  if (!screens.includes(screen)) return NOT_AVAILABLE_TITLE
  const p = bare(path)
  const team = /^\/teams\/([A-Z]{1,2})$/.exec(p)?.[1]
  const detail = /^\/interventions\/(IL-\d{4,})$/.exec(p)?.[1] ?? teams.find((t) => t.id === team)?.name ?? null
  return [detail, SCREEN_NAMES[screen], 'ImpactLoop'].filter(Boolean).join(' · ')
}

/** A link to Home's address before the landing page took "/" ("/", "/#…", "/?…"), as notices stored then hold it, moved to Home's address now. */
export const fromOldHome = (link: string) => (/^\/(?=[?#]|$)/.test(link) ? HOME_PATH + link.slice(1) : link)

/** Where a notice opens for a role (R-16): its own link when the role may open that screen, the role's own home for a Home link, otherwise nowhere. */
export function noticeTarget(link: string | null, role: Role): string | null {
  if (!link) return null
  const target = fromOldHome(link)
  const screen = screenForPath(target)
  if (screen && canOpen(role, screen)) return target
  return screen === 'home' ? ROLE_HOME[role] : null
}
