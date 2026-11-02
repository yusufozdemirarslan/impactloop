// Barriers for tests whose requests must overlap (ENG-18): a test-only query hook, passed in through startApp's wrapDb
// and armed only inside one test, holds each request at the point where a race would happen, so the race happens on every
// run and the test fails when the route loses it.

/**
 * A barrier for two calls: each waits until the other has arrived too, so two requests run side by side past that point.
 * If the second has not come within 10 seconds, it opens anyway and `met` stays false. Later calls pass straight through.
 */
export function twoArrivals(timeoutMs = 10_000) {
  let arrived = 0
  let met = false
  let timedOut = false
  let open!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  const timer = setTimeout(() => {
    timedOut = true
    open()
  }, timeoutMs)
  return {
    get met() {
      return met
    },
    async arrive() {
      arrived += 1
      if (arrived === 2 && !timedOut) {
        met = true
        clearTimeout(timer)
        open()
      }
      await opened
    },
  }
}
