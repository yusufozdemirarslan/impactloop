// Where a notice opens for each role (R-16): its own screen when the role may open it, the role's own home for a
// Home link, and nowhere otherwise, so the bell never leads to "Not available". Each kind shows only in its roles.
import { describe, expect, it } from 'vitest'
import { hiddenNoticeKinds, NOTICE_ROLES, type NoticeKind } from '../../server/services'
import { noticeTarget } from '../../shared/access'

describe('notice links', () => {
  it('open their own screen when the role may open it', () => {
    expect(noticeTarget('/interventions/IL-1042', 'manager')).toBe('/interventions/IL-1042')
    expect(noticeTarget('/ask', 'hrbp')).toBe('/ask')
    // A reviewer's outcome opens the asker's conversation (R-13); the query string does not change the screen.
    expect(noticeTarget('/ask?c=conv-1', 'manager')).toBe('/ask?c=conv-1')
    expect(noticeTarget('/ask?briefing=2026Q4', 'hrbp')).toBe('/ask?briefing=2026Q4')
    expect(noticeTarget('/review', 'reviewer')).toBe('/review')
    expect(noticeTarget('/admin', 'admin')).toBe('/admin')
    expect(noticeTarget('/summary', 'leader')).toBe('/summary')
  })

  it('open the role’s own home for a Home link', () => {
    expect(noticeTarget('/app', 'hrbp')).toBe('/app')
    expect(noticeTarget('/app', 'leader')).toBe('/app')
    expect(noticeTarget('/app', 'reviewer')).toBe('/review')
    expect(noticeTarget('/app', 'admin')).toBe('/admin')
  })

  it('open Home for a link stored while Home was at "/", now the landing page', () => {
    expect(noticeTarget('/', 'hrbp')).toBe('/app')
    expect(noticeTarget('/', 'manager')).toBe('/app')
    expect(noticeTarget('/#intervention-dashboard', 'manager')).toBe('/app#intervention-dashboard')
    expect(noticeTarget('/', 'reviewer')).toBe('/review')
    expect(noticeTarget('/', 'admin')).toBe('/admin')
  })

  it('open nothing the role cannot open, and nothing for a missing or unknown link', () => {
    expect(noticeTarget('/review', 'hrbp')).toBeNull()
    expect(noticeTarget('/admin', 'manager')).toBeNull()
    expect(noticeTarget('/interventions/IL-1042', 'leader')).toBeNull()
    expect(noticeTarget('/ask?c=conv-1', 'leader')).toBeNull()
    expect(noticeTarget('/ask?briefing=2026Q4', 'reviewer')).toBeNull()
    expect(noticeTarget('/no-such-page', 'hrbp')).toBeNull()
    expect(noticeTarget(null, 'reviewer')).toBeNull()
  })
})

// Which roles see each kind of notice (R-16). A kind missing from NOTICE_ROLES would show in every role, so notify(),
// notifyEveryone() and the spending alert take only listed kinds: the type check refuses any other.
describe('notice kinds', () => {
  it('show only in the roles they are for', () => {
    // G2: a reminder about overdue check-ins is for a team's managers alone, never an HR business partner's to read.
    expect(hiddenNoticeKinds('hrbp')).toEqual(['summary', 'ai-spend', 'flag', 'reminder'])
    expect(hiddenNoticeKinds('manager')).toEqual(['summary', 'ai-spend', 'flag'])
    // A quarter's briefing opens Loopy (C2, F8), which only HR business partners and managers use.
    expect(hiddenNoticeKinds('leader')).toEqual(['logged', 'review', 'ai-spend', 'flag', 'briefing', 'reminder'])
    expect(hiddenNoticeKinds('reviewer')).toEqual(['logged', 'review', 'summary', 'ai-spend', 'briefing', 'reminder'])
    expect(hiddenNoticeKinds('admin')).toEqual(['logged', 'review', 'summary', 'flag', 'briefing', 'reminder'])
  })

  it('are only the listed ones', () => {
    // @ts-expect-error: an unlisted kind is refused by the type check (npm run typecheck), so it never reaches the bell.
    const unlisted: NoticeKind = 'invite'
    expect(Object.keys(NOTICE_ROLES)).not.toContain(unlisted)
    for (const [kind, roles] of Object.entries(NOTICE_ROLES)) expect(roles.length, kind).toBeGreaterThan(0)
  })
})
