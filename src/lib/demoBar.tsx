// Whether the demo bar shows (D167): the top bar with the workspace, the synthetic-data label, Help and the demo role,
// which the reader may hide since it serves the demo. Shown at first; this browser remembers the choice per account.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

const key = (userId: number) => `impactloop.demobar.${userId}`

function readHidden(userId: number) {
  try {
    return window.localStorage.getItem(key(userId)) === 'hidden'
  } catch {
    // Storage blocked: the bar shows.
    return false
  }
}

interface DemoBar {
  shown: boolean
  setShown(shown: boolean): void
}
const Ctx = createContext<DemoBar>({ shown: true, setShown: () => undefined })

export function DemoBarProvider({ userId, children }: { userId: number; children: ReactNode }) {
  const [shown, setState] = useState(() => !readHidden(userId))
  const setShown = useCallback(
    (next: boolean) => {
      setState(next)
      try {
        if (next) window.localStorage.removeItem(key(userId))
        else window.localStorage.setItem(key(userId), 'hidden')
      } catch {
        // Storage blocked: the choice holds until the page reloads.
      }
    },
    [userId],
  )
  return <Ctx.Provider value={{ shown, setShown }}>{children}</Ctx.Provider>
}

export const useDemoBar = () => useContext(Ctx)
