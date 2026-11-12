// Shared end-to-end fixtures: any browser console error or failed network request fails the test.
import { test as base, expect, type Page } from '@playwright/test'
import { DEMO_ACCOUNTS, TEST_ACCOUNTS } from '../../server/services/accounts'

/** The demo account (jordan) and the one-role accounts the e2e database also seeds (APP_ENV=test), by first name. */
export const ACCOUNT = Object.fromEntries([...DEMO_ACCOUNTS, ...TEST_ACCOUNTS].map((a) => [a.email.split('.')[0], a])) as Record<string, (typeof DEMO_ACCOUNTS)[number]>

/** Responses a test expects (for example a deliberate wrong password or a 403 probe). */
export const allowed = { statuses: new Set<string>() }

/** The bell's name: "Notices", or how many notices are unread, "1 unread notice" or "3 unread notices" (A11Y-12). */
export const BELL = /^(notices|\d+ unread notices?)$/i

/** The notices in the open bell panel that open a screen: links in the list under its "Notices" title (A11Y-10). */
export const noticeLinks = (page: Page) => page.getByText('Notices', { exact: true }).locator('xpath=following-sibling::ul[1]').getByRole('link')

/**
 * A click is a press (mousedown) and a release (mouseup), and the browser sends it only to the element under both. A
 * response that redraws the page between the two, such as Loopy's agenda arriving above Your conversations or the Log
 * form's preview above Save, moves the target away: the click goes to a parent and Playwright, which checks the target
 * at the press only, reports it done. Firefox takes 5 to 25 ms between the two events (over 100 ms on a busy machine),
 * Chromium 0 to 3 ms, so a full Firefox run lost one to three clicks. Runs in the page: what the network delivers while a
 * button is down reaches the page just after the release and its click, as on a slightly slower network.
 */
function holdResponsesWhilePressed() {
  let pressed = false
  const held: (() => void)[] = []
  const press = () => (pressed = true)
  const release = () => {
    pressed = false
    // The click comes in the same task as the release, so the page sees it before the responses.
    setTimeout(() => {
      if (!pressed) for (const go of held.splice(0)) go()
    })
  }
  for (const type of ['pointerdown', 'mousedown', 'touchstart']) addEventListener(type, press, true)
  for (const type of ['pointerup', 'pointercancel', 'mouseup', 'touchend', 'touchcancel', 'dragend']) addEventListener(type, release, true)
  const later = <T>(p: Promise<T>) =>
    p.then(
      (value) => (pressed ? new Promise<T>((go) => held.push(() => go(value))) : value),
      (error: unknown) => (pressed ? new Promise<T>((_, fail) => held.push(() => fail(error))) : Promise.reject(error)),
    )
  const { fetch } = window
  window.fetch = (...args) => later(fetch(...args))
  const { json } = Response.prototype
  Response.prototype.json = function (this: Response) {
    return later(json.call(this))
  }
  const { read } = ReadableStreamDefaultReader.prototype
  ReadableStreamDefaultReader.prototype.read = function (this: ReadableStreamDefaultReader) {
    return later(read.call(this))
  }
}

export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use, info) => {
      const problems: string[] = []
      await page.context().addInitScript(holdResponsesWhilePressed)
      const expected = (key: string) => allowed.statuses.has(key) || info.annotations.some((a) => a.type === 'expect-4xx' && !key.startsWith('5'))
      page.on('console', (m) => {
        if (m.type() !== 'error') return
        // Browsers log every 4xx/5xx response as a console error; a response the test expects is not a problem.
        const status = /Failed to load resource: the server responded with a status of (\d{3})/.exec(m.text())?.[1]
        const url = m.location().url
        if (status && url && expected(`${status} ${new URL(url).pathname}`)) return
        // Firefox also reports a font download that a navigation cut off (NS_BINDING_ABORTED, 2152398850): the request
        // the rule below already lets go (D176).
        if (/downloadable font: download failed \(.*\): status=2152398850 source: /.test(m.text())) return
        problems.push(`console error: ${m.text()}`)
      })
      page.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
      page.on('requestfailed', (r) => {
        const why = r.failure()?.errorText ?? ''
        // Navigations away from a page abort in-flight requests; that is not a failure. Nor is a route a test aborts
        // ('aborted'): ERR_ABORTED in Chromium, NS_ERROR_ABORT in Firefox (D176).
        if (!/ERR_ABORTED|NS_BINDING_ABORTED|NS_ERROR_ABORT\b|cancelled/i.test(why)) problems.push(`request failed: ${r.method()} ${r.url()} ${why}`)
      })
      page.on('response', (r) => {
        const key = `${r.status()} ${new URL(r.url()).pathname}`
        if (expected(key)) return
        if (r.status() >= 500 || (r.status() >= 400 && r.url().includes('/api/'))) problems.push(`HTTP ${key}`)
      })
      await use()
      allowed.statuses.clear()
      expect(problems, problems.join('\n')).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/** Signs in through the login page and accepts the data-use notice on first sign-in. */
export async function signIn(page: Page, key: keyof typeof ACCOUNT | string) {
  const a = ACCOUNT[key]
  // Keep "?next=" when a protected page already redirected here.
  if (!new URL(page.url()).pathname.startsWith('/login')) await page.goto('/login')
  await page.getByLabel('Email').fill(a.email)
  await page.getByLabel('Password').fill(a.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  if (new URL(page.url()).pathname.startsWith('/welcome')) {
    await page.getByRole('button', { name: 'I understand and agree' }).click()
    await page.waitForURL((u) => !u.pathname.startsWith('/welcome'))
  }
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: /,\s/ }).first().click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL(/\/login/)
}
