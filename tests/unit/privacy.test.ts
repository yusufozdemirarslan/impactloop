// Small-group suppression (PRD Section 9, FR-17): data below the privacy minimum never reaches a calculation or view.
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { Panel } from '../../server/analysis/panel'
import { rawFromCsv } from '../../server/data/load'
import { ITEM_IDS, OUTCOME_IDS } from '../../shared/domain'

const raw = rawFromCsv()
const panel = new Panel(raw)
const engine = new Engine(raw)

describe('privacy minimum of 4', () => {
  it('suppresses every survey result with fewer than 4 responses', () => {
    for (const s of raw.surveys.filter((x) => x.responses < 4)) {
      expect(s.privacySuppressed).toBe(true)
      for (const i of ITEM_IDS) expect(s.means[i]).toBeNull()
      for (const i of ITEM_IDS) expect(panel.measure(s.teamId, s.quarterId, i)).toBeUndefined()
    }
  })

  it('shows nothing for Identity Theft Response (3 members): no survey items, outcomes, response rate or weekly points', () => {
    for (const q of raw.loadedQuarterIds) {
      for (const m of [...ITEM_IDS, ...OUTCOME_IDS, 'engagement', 'response']) expect(panel.measure('K', q, m)).toBeUndefined()
    }
    expect(panel.weeks('K')).toEqual([])
  })

  it('reports Identity Theft Response as not reportable without any numbers', () => {
    const a = engine.assess('IL-1051')
    expect(a.state).toBe('not-reportable')
    expect(a.lines).toEqual([])
    expect(engine.chart('IL-1051', 'Q05')).toBeUndefined()
  })

  it('keeps suppressed teams out of every comparison group', () => {
    for (const iv of engine.interventions.values()) {
      const a = engine.assess(iv.id)
      if (a.tier !== 3) continue
      // Identity Theft Response can never qualify: it has no reportable quarter.
      expect(panel.counts('K', a.plan.after[0], iv.assessedFocusItem)).toBe(false)
    }
  })

  it('never reports a response rate below the members minimum', () => {
    for (const t of raw.teams) {
      for (const q of raw.loadedQuarterIds) {
        const c = panel.cell(t.id, q)!
        if (c.members !== null && c.members < 4) expect(c.responseRate).toBeNull()
      }
    }
  })
})
