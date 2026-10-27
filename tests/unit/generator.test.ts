// The generator is deterministic: the same seed reproduces every committed data file.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildFiles } from '../../server/data/export'
import { generate } from '../../server/data/generator'

describe('synthetic data generator', () => {
  const first = buildFiles(generate())

  it('produces identical output on a second run', () => {
    const second = buildFiles(generate())
    expect([...second.keys()]).toEqual([...first.keys()])
    for (const [path, content] of first) expect(second.get(path), path).toBe(content)
  })

  it('matches the committed files byte for byte', () => {
    for (const [path, content] of first) expect(readFileSync(path, 'utf8'), path).toBe(content)
  })

  it('carries the synthetic marker on every data row and no person-level columns', () => {
    for (const [path, content] of first) {
      if (!path.endsWith('.csv')) continue
      const [header, ...rows] = content.trim().split('\n')
      expect(header).not.toMatch(/employee|email|first_name|last_name|comment/i)
      if (header.includes('synthetic_marker')) {
        const idx = header.split(',').indexOf('synthetic_marker')
        for (const r of rows) expect(r.split(',')[idx]).toBe('TRUE')
      }
    }
  })
})
