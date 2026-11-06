// Buttons change only under the pointer and when pressed, and the two show the same thing (D166): touch screens never
// hover, so a press that showed less than the hover (a white fill without its teal label) would read as a broken button
// there, and hover and press are both kept off disabled buttons, which browsers still match :hover and :active on.
import { describe, expect, it } from 'vitest'
import { buttonColors } from '../../src/components/ui/primitives'

const changes = (classes: string, state: 'hover' | 'active') =>
  classes
    .split(/\s+/)
    .filter((c) => c.split(':').slice(0, -1).includes(state))
    .map((c) => c.split(':').filter((part) => part !== state).join(':'))
    .sort()

describe('button recipes', () => {
  for (const variant of ['primary', 'secondary', 'ghost', 'inverse'] as const) {
    it(`${variant}: a press shows every change the pointer does, and neither reaches a disabled button`, () => {
      const classes = buttonColors(variant)
      const hover = changes(classes, 'hover')
      expect(hover.length, 'the button changes under the pointer').toBeGreaterThan(0)
      expect(changes(classes, 'active')).toEqual(hover)
      for (const c of [...hover, ...changes(classes, 'active')]) expect(c.startsWith('not-disabled:'), c).toBe(true)
    })
  }
})
