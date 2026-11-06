// The app's clock (D23, UX-04): every date a screen shows follows the app's synthetic current date (Administration
// shows it), not the real one, so a demo run after the data's last day never shows a date later than "today". Audit
// logs, success-metric events, notice read times and test reports keep the real clock, since they record real runs.
import type { Db } from '../db'

/** A time on the app's clock: the synthetic date at the real time of day, so stamps made on one app day keep their order. */
export const onAppDate = (date: string) => new Date(`${date}T${new Date().toISOString().slice(11)}`)

/** Now on the app's clock, from the app state; it takes the database alone, so the AI meter (MeteredLlm) can stamp too. */
export async function appNow(db: Db) {
  const { currentDate } = await db.appState.findUniqueOrThrow({ where: { id: 1 }, select: { currentDate: true } })
  return onAppDate(currentDate)
}
