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

export const ROLE_HOME: Record<Role, string> = { hrbp: '/', manager: '/', leader: '/', reviewer: '/review', admin: '/admin' }

export const CAN_ASK: Record<Role, boolean> = { hrbp: true, manager: true, leader: false, reviewer: false, admin: false }

/** The screen a page path belongs to, or null for unknown paths. A query string (such as a filter) is ignored. */
export function screenForPath(path: string): Screen | null {
  const p = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  if (p === '/') return 'home'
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

/** Where a notice opens for a role (R-16): its own link when the role may open that screen, the role's own home for a Home link, otherwise nowhere. */
export function noticeTarget(link: string | null, role: Role): string | null {
  if (!link) return null
  const screen = screenForPath(link)
  if (screen && canOpen(role, screen)) return link
  return screen === 'home' ? ROLE_HOME[role] : null
}
