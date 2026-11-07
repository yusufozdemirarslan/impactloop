// QA fixes, review owner (November 6, 2026): what an address may carry as a row id (api-4). A larger id than a PostgreSQL
// integer column holds finds nothing, so the routes answer 404 instead of passing it to the database, which fails.
import { describe, expect, it } from 'vitest'
import { isRowId, MAX_ROW_ID } from '../../server/validation'

describe('api-4 isRowId', () => {
  it('admits whole numbers from 1 to the largest PostgreSQL integer', () => {
    expect(MAX_ROW_ID).toBe(2 ** 31 - 1)
    for (const n of [1, 2, 42, 2_147_483_647]) expect(isRowId(n), String(n)).toBe(true)
  })

  it('refuses zero, negatives, fractions, NaN and anything past the integer range, as the addresses parse them', () => {
    for (const n of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648, 9_007_199_254_740_992, Number('1e10'), Number('9007199254740993')]) expect(isRowId(n), String(n)).toBe(false)
  })
})
