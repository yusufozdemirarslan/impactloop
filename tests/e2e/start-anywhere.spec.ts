// S10 in the browser: a request dictated on a phone (J1), links from another site that open Loopy's logging mode or the
// Log form (J2), the follow-ups under the newest answer (N3 b) and the one-time "New in Loopy" note (N3 c). On the server
// with an invalid AI key, and Ask's route answered here, so nothing can reach a working model: every card comes from the
// fixed rules (N1). Every new state passes axe at a computer's and a phone's width, with no exceptions.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { MetaDto } from '../../shared/api'
import { checkInStarter } from '../../shared/briefing'
import { addDays, formatLongDate } from '../../shared/dates'
import { allowed, expect, signIn, test } from './fixtures'
import { askQuestion, storeAnswer } from './helpers'

test.use({ baseURL: 'http://localhost:3101' })

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const PHONE = SIZES[1]
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const box = (page: Page) => widget(page).getByLabel('Your description', { exact: true })
const cardOf = (page: Page) => widget(page).getByRole('group', { name: 'Log this intervention?', exact: true })
const DICTATE = 'Your keyboard’s microphone can type this for you. Check the words and leave out names before you send.'
const NEW_IN_LOOPY =
  'New in Loopy. What you describe for logging is never stored, and each change you confirm goes in the audit log, as a Save on a page does. I cannot see names or individual answers, and I never rank teams or evaluate managers.'
/** "November 20, 2026": a full date, as a link should carry, since "next Monday" moves by the time it is opened. */
const fullDate = (date: string) => formatLongDate(date).replace(/^\w+, /, '')

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

async function axeAt(page: Page, size: { width: number; height: number }) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(size)
  await openLoopy(page)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const found = (await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
  expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `Loopy at ${size.width} px`).toEqual([])
}
async function axeAtBothSizes(page: Page) {
  for (const size of SIZES) await axeAt(page, size)
  await page.setViewportSize(SIZES[0])
}

/** Requests that would reach the model, and the no-store fill's. */
function countRequests(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && ['/api/ask', '/api/interventions/parse', '/api/ask/log-request'].includes(path)) sent.push(path)
  })
  return sent
}

const MAIL = 'http://mail.example.test/'
/** Follows a link in an email on another site: the session cookie (SameSite=Strict) does not come with that visit. */
async function fromEmail(page: Page, href: string) {
  await page.unroute(`${MAIL}**`)
  await page.route(`${MAIL}**`, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><title>Mail</title><a href="${href}">Log it in ImpactLoop</a></html>` }))
  await page.goto(MAIL)
  await page.getByRole('link', { name: 'Log it in ImpactLoop' }).click()
}

test('a link in an email opens Loopy in logging mode with its request typed in and not sent, past Sign in; Send gets the rules’ card, a team outside the scope none (J2)', async ({ page, baseURL }) => {
  allowed.statuses.add('403 /api/ask/log-request')
  await signIn(page, 'sam')
  const { currentDate } = (await (await page.request.get('/api/meta')).json()) as MetaDto
  const text = `Log weekly one-on-ones for Team G from ${fullDate(addDays(currentDate, 25))}.`
  const pages: string[] = []
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) pages.push(new URL(f.url()).pathname)
  })
  const sent = countRequests(page)
  await fromEmail(page, new URL(`/ask?mode=log&q=${encodeURIComponent(text)}`, baseURL).href)
  await expect(box(page)).toHaveValue(text)
  await expect(widget(page).getByText('Logging an intervention.', { exact: false })).toBeVisible()
  // A signed-in visitor never saw Sign in, nothing was sent, and the words are in neither the address nor the browser's storage.
  await expect(page).toHaveURL(/\/app$/)
  expect(pages).not.toContain('/login')
  expect(sent).toEqual([])
  expect(await page.evaluate(() => JSON.stringify({ ...window.localStorage }))).not.toContain('one-on-ones')
  await axeAtBothSizes(page)

  const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
  await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
  expect(((await (await replied).json()) as { readBy?: string }).readBy).toBe('rules')
  await cardOf(page).getByRole('button', { name: 'Cancel: Weekly one-on-ones for Team G', exact: true }).click()
  await expect(cardOf(page).getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()

  // A team outside the scope: the server refuses it at Send, so no card is made.
  await fromEmail(page, new URL(`/ask?mode=log&q=${encodeURIComponent(text.replace('Team G', 'Team D'))}`, baseURL).href)
  await expect(box(page)).toHaveValue(text.replace('Team G', 'Team D'))
  const refused = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
  await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
  expect((await refused).status()).toBe(403)
  await expect(widget(page).getByText('Team D is outside your scope.', { exact: false })).toBeVisible()
  await expect(cardOf(page)).toHaveCount(0)
})

test('a Log link from another site keeps only the values valid for this user: teams in the scope, an active option, a real focus item and outcome (J2)', async ({ page, baseURL }) => {
  await signIn(page, 'sam')
  const meta = (await (await page.request.get('/api/meta')).json()) as MetaDto
  const coaching = meta.menu.find((m) => m.type === 'Coaching')!
  await fromEmail(page, new URL('/log?team=D&team=G&type=Coaching&focus=Q99&outcome=nonsense', baseURL).href)
  await expect(page).toHaveURL(/\/log\?/)
  await expect(page.getByRole('radio', { name: /^Coaching/ })).toBeChecked()
  const teams = page.getByRole('group', { name: 'Team', exact: true })
  await expect(teams.getByRole('button', { name: 'Team G', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(teams.getByRole('button', { name: 'Team D', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Focus item')).toHaveValue(coaching.focusItem)
  await expect(page.getByLabel('Intended outcome')).toHaveValue(coaching.outcome)
})

test('on a phone, the logging box says the keyboard’s microphone works, takes the fill’s 600 characters, and a dictated sentence gets the same card (J1)', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signIn(page, 'sam')
  const sent = countRequests(page)
  await openLoopy(page)
  await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  await expect(widget(page).getByText(DICTATE, { exact: true })).toBeVisible()
  await expect(box(page)).toHaveAccessibleDescription(new RegExp(DICTATE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await expect(box(page)).toHaveAttribute('maxlength', '600')
  await axeAt(page, PHONE)
  // As a keyboard's dictation types it: no capital, no punctuation, numbers in words.
  await box(page).fill('team G starts weekly one-on-ones November 20 check in every four weeks')
  const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
  await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
  expect(((await (await replied).json()) as { readBy?: string }).readBy).toBe('rules')
  await expect(cardOf(page).getByRole('button', { name: 'Save: Weekly one-on-ones for Team G', exact: true })).toBeVisible()
  expect(sent).toEqual(['/api/ask/log-request'])
  await axeAtBothSizes(page)
  // Questions are not descriptions: no hint, and the box keeps a question's limit.
  await page.setViewportSize(PHONE)
  await openLoopy(page)
  await cardOf(page).getByRole('button', { name: 'Cancel: Weekly one-on-ones for Team G', exact: true }).click()
  await expect(widget(page).getByText(DICTATE, { exact: true })).toHaveCount(0)
  await expect(widget(page).getByLabel('Your question', { exact: true })).toHaveAttribute('maxlength', '500')
  // A computer has no such hint, not even in the description a screen reader reads with the box.
  await page.setViewportSize(SIZES[0])
  await openLoopy(page)
  await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  await expect(box(page)).toHaveAccessibleDescription(/Enter to send/)
  await expect(box(page)).not.toHaveAccessibleDescription(/microphone/)
})

test('under the newest answer only, a starter for a team it shows, sent to the rules; none for another team, the card’s own entry or after a decline (N3 b)', async ({ page }) => {
  await signIn(page, 'sam')
  const VERDICT = 'Did adding weekly one-on-ones reduce turnover on Team C?'
  const DECLINE = 'Tell me a joke about bankers.'
  const own = checkInStarter('Weekly one-on-ones', 'Team C')
  const sameTeam = checkInStarter('Coaching', 'Team C')
  const otherTeam = checkInStarter('Recognition routine', 'Team G')
  // The live list as the server would give it (its rules are in tests/unit/briefing.test.ts): three overdue check-ins.
  await page.route(
    (u) => u.pathname === '/api/ask/capabilities',
    async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, json: { ...(await res.json()), starters: [own, sameTeam, otherTeam] } })
    },
  )
  const stored: Record<string, unknown> = {}
  const ids: string[] = []
  for (const q of [VERDICT, DECLINE]) {
    const id = await storeAnswer('sam', q)
    ids.push(id)
    stored[q] = ((await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()) as { turns: unknown[] }).turns.at(-1)
  }
  await page.route(
    (u) => u.pathname === '/api/ask',
    (route) => route.fulfill({ json: stored[(route.request().postDataJSON() as { question: string }).question] }),
  )
  try {
    const { answer } = await askQuestion(page, VERDICT)
    const next = answer.getByRole('list', { name: 'Next', exact: true })
    await expect(next.getByRole('button')).toHaveText([sameTeam])
    await axeAtBothSizes(page)

    const sent = countRequests(page)
    const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
    await next.getByRole('button', { name: sameTeam, exact: true }).click()
    const reply = await replied
    expect(reply.request().postDataJSON()).toEqual({ text: sameTeam })
    expect(((await reply.json()) as { readBy?: string }).readBy).toBe('rules')
    expect(sent).toEqual(['/api/ask/log-request'])

    // A newer answer, a decline: no follow-ups under it, and none left under the older one.
    await askQuestion(page, DECLINE)
    await expect(widget(page).getByRole('list', { name: 'Next', exact: true })).toHaveCount(0)
  } finally {
    // The database is shared by the specs: Sam's copies leave his list (ask-widget.spec.ts expects none of these there).
    for (const id of ids) await page.request.delete(`/api/ask/conversations/${id}`)
  }
})

test('a follow-up tapped while Loopy is docked beside the Log form still goes to the rules’ reader, never to the form’s AI fill (N3 b)', async ({ page }) => {
  await signIn(page, 'sam')
  const { currentDate } = (await (await page.request.get('/api/meta')).json()) as MetaDto
  const VERDICT = 'Did adding weekly one-on-ones reduce turnover on Team C?'
  const sameTeam = checkInStarter('Coaching', 'Team C')
  await page.route(
    (u) => u.pathname === '/api/ask/capabilities',
    async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, json: { ...(await res.json()), starters: [sameTeam] } })
    },
  )
  const id = await storeAnswer('sam', VERDICT)
  const stored = ((await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()) as { turns: unknown[] }).turns.at(-1)
  await page.route(
    (u) => u.pathname === '/api/ask',
    (route) => route.fulfill({ json: stored }),
  )
  try {
    await page.goto('/log')
    const { answer } = await askQuestion(page, VERDICT)
    await expect(answer.getByRole('list', { name: 'Next', exact: true }).getByRole('button')).toHaveText([sameTeam])
    // A card the rules make, put in the Log form beside Loopy: the box now takes changes to that form.
    await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
    await box(page).fill(`Log weekly one-on-ones for Team G from ${fullDate(addDays(currentDate, 25))}.`)
    await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
    await cardOf(page).getByRole('button', { name: 'Put these in the form: Weekly one-on-ones for Team G', exact: true }).click()
    await expect(box(page)).toHaveAttribute('placeholder', 'What to change in the Log form')

    const sent = countRequests(page)
    const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
    // The answer's own list: the conversation's last article is now the logging turn.
    await widget(page).getByRole('list', { name: 'Next', exact: true }).getByRole('button', { name: sameTeam, exact: true }).click()
    expect((await replied).request().postDataJSON()).toEqual({ text: sameTeam })
    expect(sent).toEqual(['/api/ask/log-request'])
    await cardOf(page).getByRole('button', { name: 'Cancel: Weekly one-on-ones for Team G', exact: true }).click()
  } finally {
    await page.request.delete(`/api/ask/conversations/${id}`)
  }
})

test('“New in Loopy” says once in this browser what changed and what Loopy cannot do, after the suggestions; the next page load has none (N3 c)', async ({ page }) => {
  await signIn(page, 'sam')
  await openLoopy(page)
  // Each layout keeps a copy of the starters (D168); one shows.
  const note = widget(page).locator('p:visible', { hasText: 'New in Loopy.' })
  await expect(note).toHaveText(NEW_IN_LOOPY)
  const suggestions = await widget(page).getByRole('region', { name: 'Suggested questions' }).boundingBox()
  expect((await note.boundingBox())!.y).toBeGreaterThan(suggestions!.y + suggestions!.height - 1)
  await axeAt(page, SIZES[0])
  // Opened again before the page loads anew, it stays where it was, so nothing moves under the reader.
  await page.keyboard.press('Escape')
  await expect(widget(page)).toBeHidden()
  await openLoopy(page)
  await expect(note).toHaveText(NEW_IN_LOOPY)
  await page.reload()
  await openLoopy(page)
  await expect(note).toHaveCount(0)
  // A phone, in a browser that has not shown it.
  await page.evaluate(() => window.localStorage.clear())
  await page.setViewportSize(PHONE)
  await page.reload()
  await openLoopy(page)
  await expect(note).toHaveText(NEW_IN_LOOPY)
  await axeAt(page, PHONE)
})
