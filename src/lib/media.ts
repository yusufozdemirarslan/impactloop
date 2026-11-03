// Screen width for layouts that CSS alone cannot give (A11Y-08): a page whose parts sit in two columns on a computer and
// in another order in one column on a phone builds each part once and places it by width, so the order of its markup,
// which Tab and screen readers follow, is the order on screen at every size.
import { useCallback, useSyncExternalStore } from 'react'

/** Whether a CSS media query matches, read during render (the first paint is already right) and followed as it changes. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** At least Tailwind's lg breakpoint (64rem, 1024 px), where the intervention and team pages show two columns. */
export const useWide = () => useMediaQuery('(min-width: 64rem)')
