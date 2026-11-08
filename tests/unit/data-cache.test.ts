// The engine cache (server/services/data.ts, audit 9): requests at the same time share one build, and a slow build of an
// older data revision is never served as the current one. The engine is stubbed: only the caching is under test.
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../server/analysis/engine', () => ({
  Engine: class {
    constructor(readonly raw: unknown) {}
  },
}))
const { DataService } = await import('../../server/services/data')

/** A data service whose revision the test sets and whose reads finish when the test says. */
class Held extends DataService {
  rev = 1
  reads: ((raw: unknown) => void)[] = []
  constructor() {
    super({} as never)
  }
  override state() {
    return Promise.resolve({ dataRevision: this.rev, loadedThrough: '2026Q3' }) as never
  }
  override raw() {
    return new Promise((resolve) => this.reads.push(resolve)) as never
  }
}
const settle = () => new Promise((r) => setTimeout(r, 0))
const rawOf = async (e: Promise<unknown>) => ((await e) as { raw: unknown }).raw

describe('engine cache', () => {
  it('builds once for requests at the same time', async () => {
    const data = new Held()
    const [a, b] = [data.engine(), data.engine()]
    await settle()
    expect(data.reads).toHaveLength(1)
    data.reads[0]('now')
    expect(await rawOf(a)).toBe('now')
    expect(await rawOf(b)).toBe('now')
  })

  it('never serves a slow build of an older revision once the data has changed', async () => {
    const data = new Held()
    const old = data.engineAsOf('2026Q1')
    await settle()
    data.rev = 2
    const fresh = data.engineAsOf('2026Q1')
    await settle()
    expect(data.reads).toHaveLength(2)
    data.reads[1]('after the change')
    data.reads[0]('before the change')
    expect(await rawOf(old)).toBe('before the change')
    expect(await rawOf(fresh)).toBe('after the change')
    expect(await rawOf(data.engineAsOf('2026Q1'))).toBe('after the change')
    expect(data.reads).toHaveLength(2)
  })
})
