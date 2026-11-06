// Buttons keep one look on every screen and change only under the pointer (the owner's request of November 5, 2026,
// D166): a solid teal button (the header's Log intervention, Sign in, Save intervention, Switch, Ask) is teal with a
// white label at rest, whatever the page or the Ask widget is doing, and turns white with a teal outline and a teal
// label on hover and on press; a white outline button takes the pale teal tint there instead of gray.
import type { Locator } from '@playwright/test'
import { allowed, expect, signIn, test } from './fixtures'

// The brand package's colors as the browser computes them (src/styles/impactloop.css).
const TEAL = 'rgb(0, 127, 115)' // --il-primary (brand): action fills and outlines
const TEAL_TEXT = 'rgb(0, 121, 110)' // --il-link (brand-strong): teal text on white, 5.3:1
const WHITE = 'rgb(255, 255, 255)'
const TINT = 'rgb(231, 247, 243)' // --il-primary-subtle (brand-tint)
const INK = 'rgb(11, 34, 53)' // --il-text (ink)

const SOLID = { bg: TEAL, text: WHITE, border: TEAL }
const SOLID_UNDER_POINTER = { bg: WHITE, text: TEAL_TEXT, border: TEAL }
const OUTLINE = { bg: WHITE, text: INK, border: TEAL }
const OUTLINE_UNDER_POINTER = { bg: TINT, text: INK, border: TEAL }

async function looks(button: Locator, colors: { bg: string; text: string; border: string }, where: string) {
  await expect(button, where).toHaveCSS('background-color', colors.bg)
  await expect(button, where).toHaveCSS('color', colors.text)
  await expect(button, where).toHaveCSS('border-top-color', colors.border)
}

test('the header Log intervention shortcut is solid teal on every screen and turns white only under the pointer', async ({ page }) => {
  allowed.statuses.add('404 /no-such-page').add('403 /review')
  await signIn(page, 'jordan')
  const shortcut = page.locator('a[title="Log intervention"]')
  // Screens with a primary action of their own (Log, Menu, the leadership summary), the not-found and not-available
  // pages, and /ask, which opens the Ask widget over Home, keep it teal too.
  for (const path of ['/app', '/interventions', '/check-ins', '/teams', '/playbook', '/log', '/menu', '/summary', '/ask', '/no-such-page', '/review']) {
    await page.goto(path)
    await looks(shortcut, SOLID, path)
  }
  // The compact Ask window open beside the page leaves it as it is.
  await page.goto('/app')
  await page.getByRole('button', { name: 'Open Ask ImpactLoop' }).click()
  const ask = page.getByRole('dialog', { name: 'Ask ImpactLoop' })
  await expect(ask).toBeVisible()
  await looks(shortcut, SOLID, 'the compact Ask window open')
  await ask.getByRole('button', { name: 'Close' }).click()
  await expect(ask).toBeHidden()
  // Under the pointer and pressed (touch screens never hover) it turns white with a teal outline and label; released on
  // it, it opens Log intervention, and it is teal again once the pointer leaves. (Moving off a pressed link would start a
  // drag in Firefox.)
  await shortcut.hover()
  await looks(shortcut, SOLID_UNDER_POINTER, 'hovered')
  await page.mouse.down()
  await looks(shortcut, SOLID_UNDER_POINTER, 'pressed')
  await page.mouse.up()
  await expect(page).toHaveURL(/\/log$/)
  await page.mouse.move(700, 600)
  await looks(shortcut, SOLID, 'after the pointer left')
})

test('every solid teal button turns white under the pointer, and white outline buttons take the pale teal tint', async ({ page }) => {
  // Sign in: the sign-in page's <Button>.
  await page.goto('/login')
  const signInButton = page.getByRole('button', { name: 'Sign in' })
  await looks(signInButton, SOLID, 'Sign in')
  await signInButton.hover()
  await looks(signInButton, SOLID_UNDER_POINTER, 'Sign in, hovered')
  await signIn(page, 'jordan')

  // Save intervention, the Log form's primary action.
  await page.goto('/log')
  const save = page.getByRole('button', { name: 'Save intervention' })
  await looks(save, SOLID, 'Save intervention')
  await save.hover()
  await looks(save, SOLID_UNDER_POINTER, 'Save intervention, hovered')

  // Switch, the top bar's own button, once another demo role is chosen.
  const demoRole = page.getByLabel('Demo role')
  await demoRole.selectOption({ label: 'Leader' })
  const switchButton = page.getByRole('button', { name: 'Switch', exact: true })
  await looks(switchButton, SOLID, 'Switch')
  await switchButton.hover()
  await looks(switchButton, SOLID_UNDER_POINTER, 'Switch, hovered')
  await demoRole.selectOption({ label: 'HR business partner' })
  await expect(switchButton).toBeHidden()

  // Manage menu, a white outline link drawn as a button.
  await page.goto('/interventions')
  const manage = page.getByRole('link', { name: 'Manage menu' })
  await looks(manage, OUTLINE, 'Manage menu')
  await manage.hover()
  await looks(manage, OUTLINE_UNDER_POINTER, 'Manage menu, hovered')

  // Ask a question, the white button on Home's navy Ask band.
  await page.goto('/app')
  const band = page.getByRole('region', { name: 'Ask ImpactLoop' }).getByRole('link', { name: 'Ask a question' })
  await looks(band, OUTLINE, 'Ask a question')
  await band.hover()
  await looks(band, OUTLINE_UNDER_POINTER, 'Ask a question, hovered')

  // Ask, the question box's button, with a question typed in (empty, it is disabled and keeps the disabled pair).
  await page.getByRole('button', { name: 'Open Ask ImpactLoop' }).click()
  const ask = page.getByRole('dialog', { name: 'Ask ImpactLoop' })
  const question = ask.getByLabel('Your question')
  await question.fill('How is Team C doing?')
  const send = ask.getByRole('button', { name: 'Ask', exact: true })
  await looks(send, SOLID, 'Ask')
  await send.hover()
  await looks(send, SOLID_UNDER_POINTER, 'Ask, hovered')
  await question.fill('')
  await expect(send).toBeDisabled()
})
