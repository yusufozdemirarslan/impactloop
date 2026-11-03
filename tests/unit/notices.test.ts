// Where a notice opens for each role (R-16): its own screen when the role may open it, the role's own home for a
// Home link, and nowhere otherwise, so the bell never leads to "Not available".
import { describe, expect, it } from 'vitest'
import { noticeTarget } from '../../shared/access'

describe('notice links', () => {
  it('open their own screen when the role may open it', () => {
    expect(noticeTarget('/interventions/IL-1042', 'manager')).toBe('/interventions/IL-1042')
    expect(noticeTarget('/ask', 'hrbp')).toBe('/ask')
    // A reviewer's outcome opens the asker's conversation (R-13); the query string does not change the screen.
    expect(noticeTarget('/ask?c=conv-1', 'manager')).toBe('/ask?c=conv-1')
    expect(noticeTarget('/review', 'reviewer')).toBe('/review')
    expect(noticeTarget('/admin', 'admin')).toBe('/admin')
    expect(noticeTarget('/summary', 'leader')).toBe('/summary')
  })

  it('open the role’s own home for a Home link', () => {
    expect(noticeTarget('/', 'hrbp')).toBe('/')
    expect(noticeTarget('/', 'leader')).toBe('/')
    expect(noticeTarget('/', 'reviewer')).toBe('/review')
    expect(noticeTarget('/', 'admin')).toBe('/admin')
  })

  it('open nothing the role cannot open, and nothing for a missing or unknown link', () => {
    expect(noticeTarget('/review', 'hrbp')).toBeNull()
    expect(noticeTarget('/admin', 'manager')).toBeNull()
    expect(noticeTarget('/interventions/IL-1042', 'leader')).toBeNull()
    expect(noticeTarget('/ask?c=conv-1', 'leader')).toBeNull()
    expect(noticeTarget('/no-such-page', 'hrbp')).toBeNull()
    expect(noticeTarget(null, 'reviewer')).toBeNull()
  })
})
