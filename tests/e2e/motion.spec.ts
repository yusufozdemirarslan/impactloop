// D199: the app's brief motion, with no reduced-motion preference (the rest of the suite asks for reduced motion, so it
// reads settled pages). Each check records the transitions the browser starts (transitionrun) rather than timing a frame.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'

test.use({ reducedMotion: 'no-preference' })

const launcher = (page: Page) => page.getByRole('button', { name: /^Open Loopy/ })
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })

/** Records each transition that starts from now on, as "<page, role or tag>[inert]:<property>"; "page" is a screen's root in main. */
async function recordTransitions(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { runs: string[] }
    w.runs = []
    document.addEventListener(
      'transitionrun',
      (e) => {
        const el = e.target as Element
        const who = el.parentElement?.id === 'main' ? 'page' : (el.getAttribute('role') ?? el.tagName.toLowerCase())
        w.runs.push(`${who}${el.hasAttribute('inert') ? '[inert]' : ''}:${e.propertyName}`)
      },
      true,
    )
  })
  return {
    runs: () => page.evaluate(() => (window as unknown as { runs: string[] }).runs),
    clear: () => page.evaluate(() => void ((window as unknown as { runs: string[] }).runs = [])),
  }
}

test('Loopy grows out of its launcher and closes back into it, inert while it goes', async ({ page }) => {
  await signIn(page, 'jordan')
  await expect(page.locator('main h1').first()).toBeVisible()
  const t = await recordTransitions(page)
  await launcher(page).click()
  await expect(widget(page)).toBeVisible()
  await expect.poll(t.runs).toEqual(expect.arrayContaining(['dialog:opacity', 'dialog:clip-path']))
  await expect(widget(page)).toHaveCSS('opacity', '1')
  await t.clear()
  await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
  // The close runs on the window, which takes no input meanwhile, and the launcher fades back in.
  await expect.poll(t.runs).toEqual(expect.arrayContaining(['dialog[inert]:opacity', 'dialog[inert]:clip-path', 'button:opacity']))
  await expect(widget(page)).toBeHidden()
  await expect(launcher(page)).toBeVisible()
  await expect(launcher(page)).toHaveCSS('opacity', '1')
})

test('the command bar and the account menu drop in from where they open', async ({ page }) => {
  await signIn(page, 'jordan')
  await expect(page.locator('main h1').first()).toBeVisible()
  const t = await recordTransitions(page)
  await page.keyboard.press('ControlOrMeta+k')
  await expect(page.getByRole('dialog', { name: 'Go to a page', exact: true })).toBeVisible()
  await expect.poll(t.runs).toEqual(expect.arrayContaining(['dialog:opacity', 'dialog:translate']))
  await page.keyboard.press('Escape')
  await t.clear()
  await page.getByRole('button', { name: /,\s/ }).first().click()
  await expect.poll(t.runs).toEqual(expect.arrayContaining(['div:opacity', 'div:translate']))
})

test('a screen fades in as it opens', async ({ page }) => {
  await signIn(page, 'jordan')
  await expect(page.locator('main h1').first()).toBeVisible()
  const t = await recordTransitions(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Team results', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect.poll(t.runs).toContain('page:opacity')
})

test('with reduced motion nothing moves: Loopy opens and closes at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page, 'jordan')
  await expect(page.locator('main h1').first()).toBeVisible()
  const t = await recordTransitions(page)
  await launcher(page).click()
  await expect(widget(page)).toBeVisible()
  await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
  // Hidden in the same render as the click: no close is kept running.
  expect(await page.evaluate(() => (document.querySelector('[role="dialog"][aria-labelledby="ask-widget-title"]') as HTMLElement).hidden)).toBe(true)
  expect(await t.runs()).toEqual([])
})
