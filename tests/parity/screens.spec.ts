// Parity, screen by screen, at the size of the project running it (desktop 1440x900, phone 390x844): each screen of
// each role keeps the ARIA snapshot, controls and axe results it had before the Gallup UI redesign (support.ts).
import { allowed, test } from '../e2e/fixtures'
import { checkScreen, SCREENS, settle, signIn } from './support'

for (const screen of SCREENS) {
  test(screen.key, async ({ page }, info) => {
    for (const s of screen.allow ?? []) allowed.statuses.add(s)
    await signIn(page, screen.role)
    await page.goto(screen.path)
    await settle(page)
    if (screen.act) {
      await screen.act(page)
      await settle(page)
    }
    await checkScreen(page, `${screen.key}-${info.project.name}`)
  })
}
