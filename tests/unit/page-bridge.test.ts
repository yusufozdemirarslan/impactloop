// F10: the page bridge lends Loopy handlers that fill and never write. tests/e2e/loopy-log.spec.ts shows a fill through it
// sends no save of any kind, and the Log page's own Save is what writes.
import { describe, expect, it, vi } from 'vitest'
import { PAGE_HANDLERS, pageRegistry } from '../../src/lib/pageBridge'

describe('page bridge', () => {
  it('names only the Log form’s fill and its follow-up sentence (B3)', () => {
    expect(PAGE_HANDLERS).toEqual(['fillLog', 'refineLog'])
  })

  it('refuses any handler that would save, submit, confirm, approve or record, so the bridge cannot write', () => {
    const changed = vi.fn()
    const bridge = pageRegistry(changed)
    for (const name of ['save', 'submit', 'confirm', 'approve', 'record', 'saveLog', 'requestSubmit'])
      expect(() => bridge.register(name as 'fillLog', () => [])).toThrow(`No page handler is named ${name}.`)
    expect(Object.keys(bridge.handlers)).toEqual([])
    expect(changed).not.toHaveBeenCalled()
  })

  it('lends a fill while its page shows and takes it back once, leaving a newer page’s alone', () => {
    const changed = vi.fn()
    const bridge = pageRegistry(changed)
    const first = () => ['team']
    const off = bridge.register('fillLog', first)
    expect(bridge.handlers.fillLog).toBe(first)
    // A remounted form lends its own before the old one's cleanup runs.
    const second = () => ['start date']
    const offSecond = bridge.register('fillLog', second)
    off()
    expect(bridge.handlers.fillLog).toBe(second)
    offSecond()
    expect(bridge.handlers.fillLog).toBeUndefined()
    expect(changed).toHaveBeenCalledTimes(3)
  })
})
