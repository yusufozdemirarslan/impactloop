// A streamed answer in the Ask widget (S3): each step as it arrives, the rules-built card, then the checked answer, and what
// a failed stream leaves behind. A fetch patch plays the server one line at a time, each line split in two chunks; nothing
// reaches the model.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { ASK_PAUSED, ASK_STEPS } from '../../shared/ai'
import type { AnswerDto, CheckInRowDto } from '../../shared/api'
import { allowed, expect, signIn, test } from './fixtures'
import { storeAnswer } from './helpers'

const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Team C?'
const DECLINED = 'Tell me a joke about bankers.'
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

declare global {
  interface Window {
    askStream: { accept: string | null; send(event: unknown): void; end(): void }
  }
}

const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const conversation = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true })
const articles = (page: Page) => conversation(page).locator('article')
const newest = (page: Page) => articles(page).last()
const box = (page: Page) => widget(page).getByLabel('Your question')
const askButton = (page: Page) => widget(page).getByRole('button', { name: 'Ask', exact: true })
const busyButton = (page: Page) => widget(page).getByRole('button', { name: 'Loopy is answering', exact: true })
const live = (page: Page) => conversation(page).locator('p[aria-live="polite"]')
const send = (page: Page, event: unknown) => page.evaluate((e) => window.askStream.send(e), event)
const step = (label: string) => ({ type: 'step', label })
const cardOf = (a: AnswerDto) => ({ type: 'card', answerType: a.answerType, verdicts: a.verdicts, trend: a.trend, playbook: a.playbook, summary: a.summary })
/** The page's own trip to sign in. The session is still good here, so the server sends it straight back: the request is the proof. */
const toSignIn = (page: Page) => page.waitForRequest((r) => r.isNavigationRequest() && /\/login\?next=/.test(r.url()))
const twoFrames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

/** Replaces POST /api/ask in the browser with a stream the test writes to. */
const playServer = (page: Page) =>
  page.addInitScript(() => {
    const real = window.fetch.bind(window)
    const encoder = new TextEncoder()
    let stream: ReadableStreamDefaultController<Uint8Array>
    window.askStream = {
      accept: null,
      send(event) {
        const line = `${JSON.stringify(event)}\n`
        stream.enqueue(encoder.encode(line.slice(0, 20)))
        stream.enqueue(encoder.encode(line.slice(20)))
      },
      end: () => stream.close(),
    }
    window.fetch = (input, init) => {
      if (input !== '/api/ask') return real(input, init)
      window.askStream.accept = new Headers(init?.headers).get('accept')
      return Promise.resolve(new Response(new ReadableStream({ start: (c) => void (stream = c) }), { headers: { 'content-type': 'application/x-ndjson' } }))
    }
  })

/** Signs in with the server played, and returns a real stored answer to stream. */
async function begin(page: Page) {
  const id = await storeAnswer('jordan', QUESTION)
  await playServer(page)
  await signIn(page, 'jordan')
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  return { id, answer: turns.at(-1) as AnswerDto }
}

async function ask(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await box(page).fill(QUESTION)
  await askButton(page).click()
  await expect(busyButton(page)).toBeVisible()
}

test('shows each step as it comes, then the rules-built card, then the checked answer', async ({ page }) => {
  const { answer } = await begin(page)
  const v = answer.verdicts[0]
  await ask(page)
  expect(await page.evaluate(() => window.askStream.accept)).toBe('application/x-ndjson')
  await expect(articles(page)).toHaveCount(0)
  await expect(live(page)).toHaveText('Loopy is answering.')

  await send(page, step(ASK_STEPS.read))
  const pending = newest(page)
  await expect(pending.getByText(ASK_STEPS.read, { exact: true })).toBeVisible()
  await expect(live(page)).toHaveText(ASK_STEPS.read)
  await send(page, step(ASK_STEPS.lookup))
  await expect(pending.getByText(ASK_STEPS.lookup, { exact: true })).toBeVisible()
  await expect(pending.getByText(ASK_STEPS.read, { exact: true })).toHaveCount(0)
  await send(page, step(ASK_STEPS.check))
  await expect(live(page)).toHaveText(ASK_STEPS.check)

  await send(page, cardOf(answer))
  await expect(pending.getByRole('region', { name: `${v.typeLabel} on ${v.teamName}`, exact: true })).toBeVisible()
  await expect(pending.getByText('Rule-based explanation of fixed results', { exact: true })).toBeVisible()
  await expect(pending).not.toContainText(answer.explanation!.slice(0, 40))
  await expect(pending.getByRole('button', { name: 'Helpful', exact: true })).toHaveCount(0)
  // Still waiting: the question stays in the box, read-only, and the live region has said only the phases.
  await expect(busyButton(page)).toBeVisible()
  await expect(box(page)).toHaveValue(QUESTION)
  await expect(box(page)).not.toBeEditable()
  await expect(live(page)).toHaveText(ASK_STEPS.check)

  await send(page, { type: 'done', answer })
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(articles(page)).toHaveCount(1)
  await expect(newest(page)).toContainText(answer.explanation!.slice(0, 40))
  await expect(newest(page).getByText(ASK_STEPS.check, { exact: true })).toHaveCount(0)
  await expect(box(page)).toHaveValue('')
  await expect(live(page)).toHaveText('Answer ready above the question box.')
})

test('the answer on its way comes into view as its stream starts, and a later line never moves a reader who has scrolled up', async ({ page }) => {
  const { id, answer } = await begin(page)
  await page.goto(`/ask?c=${id}`)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await widget(page).getByRole('button', { name: 'Collapse', exact: true }).click()
  await ask(page)
  await send(page, step(ASK_STEPS.read))
  await expect(newest(page).getByText(ASK_STEPS.read, { exact: true })).toBeInViewport()
  const scrollTop = (set?: number) =>
    newest(page).evaluate((el, value) => {
      let box = el.parentElement!
      while (!/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement!
      if (value !== undefined) box.scrollTop = value
      return box.scrollTop
    }, set)
  await scrollTop(120)
  await send(page, step(ASK_STEPS.check))
  await send(page, cardOf(answer))
  await expect(newest(page).locator('section[aria-label]').first()).toBeAttached()
  await twoFrames(page)
  expect(await scrollTop()).toBe(120)
  await send(page, { type: 'done', answer })
  await expect(askButton(page)).toBeVisible()
})

test('an error line gives the paused message, ends the busy state, keeps the question for a retry, and the app keeps working', async ({ page }) => {
  await begin(page)
  await ask(page)
  await send(page, step(ASK_STEPS.read))
  await expect(newest(page).getByText(ASK_STEPS.read, { exact: true })).toBeVisible()
  await send(page, { type: 'error', status: 503, error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' })
  await expect(widget(page).getByText(/the AI service is unavailable right now/i).first()).toBeVisible()
  await expect(articles(page)).toHaveCount(0)
  await expect(askButton(page)).toBeEnabled()
  await expect(box(page)).toHaveValue(QUESTION)
  await expect(box(page)).toBeEditable()
  await expect((await page.request.get('/api/teams')).status()).toBe(200)
})

test('a stream cut off with no last line says the server could not be reached, and the busy state ends', async ({ page }) => {
  await begin(page)
  await ask(page)
  await send(page, step(ASK_STEPS.read))
  await expect(newest(page).getByText(ASK_STEPS.read, { exact: true })).toBeVisible()
  await page.evaluate(() => window.askStream.end())
  await expect(widget(page).getByText('The server could not be reached. Check your connection and try again.', { exact: true })).toBeVisible()
  await expect(articles(page)).toHaveCount(0)
  await expect(askButton(page)).toBeEnabled()
  await expect(box(page)).toHaveValue(QUESTION)
})

test('a line saying the session ended goes to sign in, as any other request does', async ({ page }) => {
  await begin(page)
  await ask(page)
  await send(page, step(ASK_STEPS.read))
  const signingIn = toSignIn(page)
  await send(page, { type: 'error', status: 401, error: 'Sign in again.', code: 'SIGNED_OUT' })
  await signingIn
})

test('a line that arrives after another conversation opened never lands in it', async ({ page }) => {
  const { answer } = await begin(page)
  const other = await storeAnswer('jordan', DECLINED)
  await ask(page)
  await send(page, step(ASK_STEPS.read))
  await expect(newest(page).getByText(ASK_STEPS.read, { exact: true })).toBeVisible()
  // A notice's link outside the window opens the other conversation meanwhile.
  await page.evaluate((id) => {
    const link = document.createElement('a')
    link.href = `/ask?c=${id}`
    document.body.append(link)
    link.click()
    link.remove()
  }, other)
  await expect(newest(page).getByText(DECLINED, { exact: true })).toBeVisible()
  await expect(articles(page).getByText(ASK_STEPS.read, { exact: true })).toHaveCount(0)
  await send(page, step(ASK_STEPS.lookup))
  await send(page, cardOf(answer))
  await twoFrames(page)
  await expect(articles(page).getByText(ASK_STEPS.lookup, { exact: true })).toHaveCount(0)
  await expect(articles(page)).toHaveCount(1)
  await send(page, { type: 'done', answer })
  await expect(askButton(page)).toBeVisible()
  await expect(articles(page)).toHaveCount(1)
  await expect(newest(page).getByText(DECLINED, { exact: true })).toBeVisible()
})

test('a card still on its way offers no check-in answers, only the link, though the live rows have loaded (S4)', async ({ page }) => {
  // A manager answers check-ins in Loopy, so the live rows load as it opens (C1), before any question.
  await playServer(page)
  await signIn(page, 'sam')
  const row = ((await (await page.request.get('/api/check-ins')).json()).due as CheckInRowDto[]).find((r) => r.intervention.status !== 'Stopped')!
  const { intervention } = await (await page.request.get(`/api/interventions/${row.intervention.id}`)).json()
  const verdict = { interventionId: row.intervention.id, teamId: row.intervention.teamId, teamName: row.intervention.teamName, typeLabel: row.intervention.typeLabel, status: row.intervention.status, assessment: { ...intervention.assessment, state: 'completion-unknown', stateLabel: 'Completion unknown', label: undefined, confidence: undefined }, charts: [], discussion: null }
  const rows = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/check-ins')
  await ask(page)
  await rows
  await send(page, step(ASK_STEPS.check))
  await send(page, { type: 'card', answerType: 'completion', verdicts: [verdict], trend: null, playbook: null, summary: null })
  const pending = newest(page)
  await expect(pending.getByRole('region', { name: `${verdict.typeLabel} on ${verdict.teamName}`, exact: true })).toBeVisible()
  await expect(pending.getByRole('link', { name: 'Record check-ins', exact: true })).toBeVisible()
  await expect(pending.getByRole('group', { name: /^Record the check-in due / })).toHaveCount(0)
  await expect(pending.getByRole('button', { name: 'Done as planned', exact: true })).toHaveCount(0)
})

test('a reply that is one JSON body shows as before, with nothing pending', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: turns.at(-1) }))
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await box(page).fill(QUESTION)
  await askButton(page).click()
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(articles(page)).toHaveCount(1)
})

test('a 401 before the stream starts goes to sign in', async ({ page }) => {
  allowed.statuses.add('401 /api/ask')
  await signIn(page, 'jordan')
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ status: 401, json: { error: 'Sign in to continue.' } }))
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await box(page).fill(QUESTION)
  const signingIn = toSignIn(page)
  await askButton(page).click()
  await signingIn
})

for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`axe finds no WCAG problem while an answer is on its way, at ${size} size`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const { answer } = await begin(page)
    const check = async (state: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), state).toEqual([])
    }
    await ask(page)
    await send(page, step(ASK_STEPS.read))
    await expect(newest(page).getByText(ASK_STEPS.read, { exact: true })).toBeVisible()
    await check('step')
    await send(page, cardOf(answer))
    await expect(newest(page).locator('section[aria-label]').first()).toBeVisible()
    await check('card')
    await send(page, { type: 'done', answer })
    await expect(askButton(page)).toBeVisible()
  })
}
