// Page titles (WCAG 2.4.2, A11Y-02): every screen names itself as '<screen> · ImpactLoop', a detail page puts its id
// first, and a page the role cannot open, or that does not exist, is titled as the page it shows instead.
import { describe, expect, it } from 'vitest'
import { pageTitle, ROLE_SCREENS, SCREEN_NAMES, type Screen } from '../../shared/access'

const ALL = Object.keys(SCREEN_NAMES) as Screen[]
/** The role's own teams, as /api/meta lists them. */
const OWN = [{ id: 'C', name: 'Mortgage Servicing' }, { id: 'LL', name: 'Scam Recovery' }]

/** A path for each screen, as the main navigation and the header's Log intervention link it. */
const PATHS: Record<Screen, string> = {
  home: '/app',
  ask: '/ask',
  interventions: '/interventions',
  log: '/log',
  checkins: '/check-ins',
  teams: '/teams',
  playbook: '/playbook',
  summary: '/summary',
  review: '/review',
  dataguide: '/data-guide',
  library: '/library',
  menu: '/menu',
  admin: '/admin',
}

describe('page titles', () => {
  it('name every screen as the navigation does, then ImpactLoop', () => {
    expect(Object.fromEntries(ALL.map((s) => [s, pageTitle(PATHS[s], ALL)]))).toEqual({
      home: 'Home · ImpactLoop',
      ask: 'Ask · ImpactLoop',
      interventions: 'Interventions · ImpactLoop',
      log: 'Log intervention · ImpactLoop',
      checkins: 'Check-ins · ImpactLoop',
      teams: 'Team results · ImpactLoop',
      playbook: 'Playbook · ImpactLoop',
      summary: 'Leadership summary · ImpactLoop',
      review: 'Review queue · ImpactLoop',
      dataguide: 'Data guide · ImpactLoop',
      library: 'Library · ImpactLoop',
      menu: 'Menu · ImpactLoop',
      admin: 'Administration · ImpactLoop',
    })
  })

  it('put the id first on a detail page', () => {
    expect(pageTitle('/interventions/IL-1042', ALL)).toBe('IL-1042 · Interventions · ImpactLoop')
    expect(pageTitle('/interventions/IL-10420', ALL)).toBe('IL-10420 · Interventions · ImpactLoop')
    expect(pageTitle('/teams/C', ALL, OWN)).toBe('Mortgage Servicing · Team results · ImpactLoop')
    expect(pageTitle('/teams/LL', ALL, OWN)).toBe('Scam Recovery · Team results · ImpactLoop')
    // A team outside the role's own is never named.
    expect(pageTitle('/teams/QQ', ALL, OWN)).toBe('Team results · ImpactLoop')
  })

  it('ignore a query string, a hash and a trailing slash', () => {
    expect(pageTitle('/interventions?result=Meaningful%20improvement&team=Mortgage%20Servicing', ALL)).toBe('Interventions · ImpactLoop')
    expect(pageTitle('/menu?entry=IL-1016', ALL)).toBe('Menu · ImpactLoop')
    expect(pageTitle('/app#intervention-dashboard', ALL)).toBe('Home · ImpactLoop')
    expect(pageTitle('/teams/C/', ALL, OWN)).toBe('Mortgage Servicing · Team results · ImpactLoop')
    expect(pageTitle('/interventions/IL-1042?x=1', ALL)).toBe('IL-1042 · Interventions · ImpactLoop')
  })

  it('title a path that leads nowhere as not found', () => {
    for (const path of ['/nope', '/interventions/1042', '/teams/c', '/teams/C/results', '/library/items']) expect(pageTitle(path, ALL), path).toBe('Page not found · ImpactLoop')
  })

  it('title a screen the role cannot open as not available, without naming it', () => {
    expect(pageTitle('/review', ROLE_SCREENS.hrbp)).toBe('Not available · ImpactLoop')
    expect(pageTitle('/summary', ROLE_SCREENS.manager)).toBe('Not available · ImpactLoop')
    expect(pageTitle('/interventions/IL-1042', ROLE_SCREENS.leader)).toBe('Not available · ImpactLoop')
    expect(pageTitle('/teams/C', ROLE_SCREENS.admin)).toBe('Not available · ImpactLoop')
    expect(pageTitle('/app', ROLE_SCREENS.reviewer)).toBe('Not available · ImpactLoop')
    // Each role's own screens keep their names.
    for (const [role, screens] of Object.entries(ROLE_SCREENS)) for (const s of screens) expect(pageTitle(PATHS[s], screens), `${role} ${s}`).toBe(`${SCREEN_NAMES[s]} · ImpactLoop`)
  })
})
