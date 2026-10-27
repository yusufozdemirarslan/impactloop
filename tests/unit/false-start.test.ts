// False-start test (PRD Section 9, FR-25): made-up start dates reported as meaningful improvement at most 1 in 10 per team-size group.
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { FALSE_START_LIMIT, falseStartTest } from '../../server/analysis/falseStart'
import { rawFromCsv } from '../../server/data/load'

describe('false-start test', () => {
  const result = falseStartTest(new Engine(rawFromCsv()))
  for (const g of result.groups) {
    it(`${g.group}: at most 1 in 10 made-up starts read as meaningful improvement`, () => {
      expect(g.assessed).toBeGreaterThan(50)
      expect(g.rate).toBeLessThanOrEqual(FALSE_START_LIMIT)
    })
  }
})
