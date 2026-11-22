// QA fixes on the intervention page, Ask's widget, Check-ins, Log and Menu (November 6, 2026): an active intervention
// whose check-ins have ended reads as closed (home-3), says why none is listed when none was recorded (client-a-3,
// cross-2), promises no more check-ins on its privacy panel (client-a-1), and can no longer be stopped (home-4); the chart
// note tells the after quarters that arrived from those the result uses (home-5); Show your work names a final verdict
// only on one (home-2); a measure corrected after the 14-day lock shows as exploratory (home-6); change-history dates
// stay whole on a narrow phone (home-7); the check-in history gives its real total (log-2); a long one-word "Other" name
// wraps (log-4); Ask's playbook block claims no team count (teams-2); Ask's window opens again on the newest answer's
// start (loopy-1) and keeps the reader's place across a change of view (client-a-4), with reduced motion and as a phone
// turns too, and never moves it for focus put in its question box (round 3). Nothing here asks the model or saves
// through the app: changed responses are served to the page, and Ask's stored answers are written to the test database
// as the other Ask specs write them.
import type { Locator, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import type { AnswerDto, AskHistoryDto, InterventionDetailDto, MenuDto, PlaybookDto } from '../../shared/api'
import { expect, signIn, test } from './fixtures'
import { askQuestion, storeAnswer } from './helpers'

const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'
const DECLINED = 'Tell me a joke about bankers.'
/** 60 letters with no space, the longest "Other" name the Log form takes. */
const LONG_NAME = 'Crosstrainingrotationprogramforallsupportspecialistsxyzabcde'

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Waits for an intervention page to draw its result. */
const opened = (page: Page, id: string) => expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(id)
/** A collapsed section of the intervention page, by its short label. */
const section = (page: Page, eyebrow: string) => page.locator('details').filter({ has: page.locator('summary').filter({ hasText: eyebrow }) })
/** Serves an intervention's real response with a change made to it. */
const serveChanged = (page: Page, id: string, change: (d: InterventionDetailDto) => void) =>
  page.route(
    (url) => url.pathname === `/api/interventions/${id}`,
    async (route) => {
      const response = await route.fetch()
      const json = (await response.json()) as InterventionDetailDto
      change(json)
      await route.fulfill({ response, json })
    },
  )

/** Each date in the element's text (as shared/dates.ts writes them) starts and ends on the same line. */
async function datesOnOneLine(scope: Locator, count: number) {
  const lines = await scope.evaluate((el) => {
    const nodes: { node: Text; start: number }[] = []
    let text = ''
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      nodes.push({ node, start: text.length })
      text += node.data
    }
    // The line a character of the text is drawn on.
    const top = (i: number) => {
      const { node, start } = nodes.find((n) => n.start <= i && i < n.start + n.node.data.length)!
      const range = document.createRange()
      range.setStart(node, i - start)
      range.setEnd(node, i - start + 1)
      return Math.round(range.getBoundingClientRect().top)
    }
    const date = /(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}/g
    return [...text.matchAll(date)].map((m) => ({ date: m[0], lines: new Set([top(m.index), top(m.index + m[0].length - 1)]).size }))
  })
  expect(lines.map((l) => l.date)).toHaveLength(count)
  for (const l of lines) expect(l.lines, `${l.date} stays on one line`).toBe(1)
}

test('an active intervention whose check-ins have ended lists only what was recorded, with nothing upcoming or to record (home-3)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Both stay Active with no verdict, and their fourth after quarter has arrived, so their check-ins have ended.
  for (const [id, recorded] of [
    ['IL-0902', 7],
    ['IL-0928', 14],
  ] as const) {
    await page.goto(`/interventions/${id}`)
    await opened(page, id)
    const checkIns = section(page, 'Completion check-ins')
    await expect(checkIns.locator('summary')).toContainText(`${recorded} recorded, check-ins ended`)
    await checkIns.locator('summary').click()
    await expect(checkIns.locator('li')).toHaveCount(recorded)
    await expect(checkIns.getByText('Upcoming', { exact: true })).toHaveCount(0)
    await expect(checkIns.getByText(/more scheduled/)).toHaveCount(0)
    await expect(checkIns.getByRole('link', { name: 'Record check-ins' })).toHaveCount(0)
  }
  // Open check-ins keep their next due date and the way to record them.
  await page.goto('/interventions/IL-1051')
  await opened(page, 'IL-1051')
  const open = section(page, 'Completion check-ins')
  await expect(open.locator('summary')).toContainText('9 recorded, next due Nov 9, 2026')
  await open.locator('summary').click()
  await expect(open.getByText('Upcoming', { exact: true })).toBeVisible()
  await expect(open.getByRole('link', { name: 'Record check-ins' })).toBeVisible()
})

test('closed check-ins with none recorded say none was, and only an intervention with no check-in at all says none was due (client-a-3, cross-2)', async ({ page }) => {
  await signIn(page, 'jordan')
  // IL-0902's check-ins have ended, and each one left on its list came due by then: served first with none of them
  // recorded, then with none at all.
  let change = (d: InterventionDetailDto) => {
    d.checkIns = d.checkIns.map((c) => ({ ...c, recordedDate: null, response: null, late: false, overdue: false }))
  }
  await serveChanged(page, 'IL-0902', (d) => change(d))
  const checkIns = section(page, 'Completion check-ins')
  await page.goto('/interventions/IL-0902')
  await opened(page, 'IL-0902')
  await expect(checkIns.locator('summary')).toContainText('0 recorded, check-ins ended')
  await checkIns.locator('summary').click()
  await expect(checkIns.getByText('No check-ins recorded', { exact: true })).toBeVisible()
  await expect(checkIns.getByText('None was recorded before check-ins ended, and none can be recorded now.', { exact: true })).toBeVisible()
  await expect(checkIns.getByText(/before any was due/)).toHaveCount(0)
  await expect(checkIns.locator('li')).toHaveCount(0)
  change = (d) => {
    d.checkIns = []
  }
  await page.goto('/interventions/IL-0902')
  await opened(page, 'IL-0902')
  await expect(checkIns.locator('summary')).toContainText('None scheduled')
  await checkIns.locator('summary').click()
  await expect(checkIns.getByText('Check-ins ended before any was due, so there is nothing to record.', { exact: true })).toBeVisible()
  await expect(checkIns.getByText(/None was recorded/)).toHaveCount(0)
})

test('the privacy panel says check-ins can still be recorded only while they can be (client-a-1)', async ({ page }) => {
  await signIn(page, 'jordan')
  // The panel's sentence under its title, in the chart's place.
  const reason = page.getByText('Not reportable: below the privacy minimum', { exact: true }).locator('xpath=following-sibling::p[1]')
  // IL-0906 (Account Takeover Response) stays Active and not reportable on its baseline, and its fourth after quarter has arrived.
  await page.goto('/interventions/IL-0906')
  await opened(page, 'IL-0906')
  await expect(section(page, 'Completion check-ins').locator('summary')).toContainText('15 recorded, check-ins ended')
  await expect(reason).toHaveText(/This result shows no numbers or charts\.$/)
  await expect(reason).not.toContainText('Check-ins can still be recorded.')
  // IL-1048's check-ins are open.
  await page.goto('/interventions/IL-1048')
  await opened(page, 'IL-1048')
  await expect(reason).toHaveText(/This result shows no numbers or charts\. Check-ins can still be recorded\.$/)
})

test('Correct and Stop show only while an intervention can still be corrected or stopped (home-4)', async ({ page }) => {
  await signIn(page, 'jordan')
  const correct = page.getByRole('button', { name: 'Correct', exact: true })
  const stop = page.getByRole('button', { name: 'Stop intervention', exact: true })
  // Check-ins open: both.
  await page.goto('/interventions/IL-1042')
  await opened(page, 'IL-1042')
  await expect(correct).toBeVisible()
  await expect(stop).toBeVisible()
  // IL-0922 is still Active, but its check-ins ended when its fourth after quarter arrived, and it was logged long ago:
  // the server refuses a stop, and a correction could no longer change what is assessed. A final verdict: neither either.
  for (const id of ['IL-0922', 'IL-0932']) {
    await page.goto(`/interventions/${id}`)
    await opened(page, id)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(correct).toHaveCount(0)
    await expect(stop).toHaveCount(0)
  }
  // Logged today, after its fourth after quarter had arrived (a start a year back): within 14 days of logging a
  // correction still changes what is assessed, so Correct stays; Stop does not.
  const { currentDate } = await (await page.request.get('/api/check-ins')).json()
  await serveChanged(page, 'IL-0922', (d) => (d.intervention.loggedDate = currentDate))
  await page.goto('/interventions/IL-0922')
  await opened(page, 'IL-0922')
  await expect(correct).toBeVisible()
  await expect(stop).toHaveCount(0)
  await correct.click()
  await expect(page.getByRole('heading', { level: 2, name: 'Correct this intervention' })).toBeVisible()
})

test('the chart note tells the after quarters that arrived from those the result uses, when it uses fewer (home-5)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Four arrived; Merchant Services's first after quarter was not reportable, so the final verdict uses three.
  await page.goto('/interventions/IL-0932')
  await opened(page, 'IL-0932')
  await expect(page.getByText(new RegExp(`^(Baseline: |No baseline quarter).* ${escape('Shaded: after quarters (4 of 4); the result uses 3 of them.')}$`))).toBeVisible()
  // A result using all three that arrived, and a stopped one, which uses none: the chart labels its shaded band After
  // quarters, and the note adds nothing (D193).
  const note = page.getByText(/^(Baseline: |No baseline quarter)/)
  for (const id of ['IL-1042', 'IL-1055']) {
    await page.goto(`/interventions/${id}`)
    await opened(page, id)
    await expect(note).toBeVisible()
    await expect(note).not.toContainText('Shaded')
  }
})

test('Show your work names the final verdict only on one; a result that can get none says nothing would change it (home-2)', async ({ page }) => {
  await signIn(page, 'jordan')
  const whatWouldChange = page.locator('dt').filter({ hasText: /^What would change the result$/ }).locator('xpath=following-sibling::dd[1]')
  const showWork = async (id: string) => {
    await page.goto(`/interventions/${id}`)
    await opened(page, id)
    await section(page, 'Show your work').locator('summary').click()
  }
  // Not reportable, descriptive only with unreliable dates, and stopped.
  for (const id of ['IL-1051', 'IL-1011', 'IL-1055']) {
    await showWork(id)
    await expect(whatWouldChange).toHaveText('Nothing: no verdict is possible for this result.')
  }
  // A final verdict keeps the rules' own sentence, and the final-verdict wording is left for one the rules give none.
  await showWork('IL-0984')
  await expect(whatWouldChange).toHaveText('A likely range that includes zero, or an estimate below the meaningful-change threshold, would change a label.')
  await serveChanged(page, 'IL-0984', (d) => (d.intervention.assessment.showYourWork.whatWouldChange = []))
  await showWork('IL-0984')
  await expect(whatWouldChange).toHaveText('This is the final verdict; it changes only if the underlying data is corrected.')
})

test('a focus item corrected after the 14-day lock shows on the verdict card as exploratory, with its range and no label (home-6)', async ({ page }) => {
  // The rules' own result for IL-1042 once its focus item is corrected to Q04 after the lock: Q05 stays assessed, and
  // Q04 is computed as exploratory.
  const { Engine } = await import('../../server/analysis/engine')
  const { rawFromCsv } = await import('../../server/data/load')
  const raw = rawFromCsv()
  raw.interventions.find((iv) => iv.id === 'IL-1042')!.focusItem = 'Q04'
  const q04 = new Engine(raw).assess('IL-1042').exploratory.find((l) => l.measure === 'Q04')
  expect(q04).toBeDefined()
  await signIn(page, 'jordan')
  await serveChanged(page, 'IL-1042', (d) => {
    d.intervention.focusItem = 'Q04'
    d.intervention.assessment.exploratory = [...d.intervention.assessment.exploratory, q04!]
  })
  await page.goto('/interventions/IL-1042')
  await opened(page, 'IL-1042')
  // The verdict card: its rows, the assessed measures first.
  const card = page.getByRole('heading', { level: 2, name: 'Meaningful improvement', exact: true }).locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " bg-canvas ")][1]')
  const rows = card.locator('div.grid')
  await expect(rows).toHaveCount(3)
  await expect(rows.locator(':scope > div:first-child > p:first-child')).toHaveText(['Focus item', 'Intended outcome', 'Exploratory'])
  await expect(rows.nth(0)).toContainText('Q05 Someone Cares About Me')
  const corrected = rows.nth(2)
  await expect(corrected.getByText('Q04 Recognition or Praise', { exact: true })).toBeVisible()
  await expect(corrected.getByText(/^Change since the baseline · likely range /)).toBeVisible()
  await expect(corrected.getByText(/^(Meaningful improvement|Meaningful decline|No meaningful change)$/)).toHaveCount(0)
  // The engagement score, exploratory for most results, stays on Team results.
  await expect(card.getByText('Engagement score')).toHaveCount(0)
})

test('the check-in history gives how many check-ins are recorded in all, beyond the 40 it holds (log-2)', async ({ page }) => {
  await signIn(page, 'jordan')
  const data = await (await page.request.get('/api/check-ins')).json()
  expect(data.history).toHaveLength(40)
  expect(data.historyTotal).toBeGreaterThan(40)
  await page.goto('/check-ins')
  await expect(page.getByText(`The 6 most recent of ${data.historyTotal}. Each intervention’s page lists all of its check-ins.`, { exact: true })).toBeVisible()
})

test('Ask’s playbook block claims no team count when every type is hidden for the outcome (teams-2)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Customer satisfaction: every cell is hidden, coaching's 5 customer service teams by the subtraction rule (B20, D93).
  const pb = (await (await page.request.get('/api/playbook?outcome=csat')).json()) as PlaybookDto
  expect(pb.cells.length).toBeGreaterThan(0)
  expect(pb.cells.every((c) => c.suppressed)).toBe(true)
  const question = 'What has worked for customer satisfaction?'
  const answer: AnswerDto = {
    id: 2_000_000_000,
    conversationId: randomUUID(),
    question,
    answerType: 'playbook',
    restatement: '',
    explanation: null,
    explanationSource: 'rule-based',
    verdicts: [],
    trend: null,
    playbook: { outcome: 'csat', cells: pb.cells, minimumTeams: 4 },
    summary: null,
    library: [],
    decline: null,
    clarifyingQuestion: null,
    notes: [],
    checkStatus: 'rule-based-only',
    model: 'rules',
    synthetic: true,
    fromCache: false,
    latencyMs: 1,
  }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
  const { answer: shown } = await askQuestion(page, question)
  await expect(shown.getByText('No intervention type can be shown for this outcome yet.', { exact: true })).toBeVisible()
  await expect(shown.getByText(/has verdicts from at least/)).toHaveCount(0)
})

test.describe('a 320 px phone', () => {
  test.use({ viewport: { width: 320, height: 640 } })
  /** How far the page scrolls sideways. */
  const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const rightEdge = async (l: Locator) => {
    const box = (await l.boundingBox())!
    return box.x + box.width
  }

  test('dates in the change history stay on one line (home-7)', async ({ page }) => {
    await signIn(page, 'jordan')
    // A start date corrected from November 2 to December 28, 2026, as the history lists it.
    await serveChanged(page, 'IL-1042', (d) => {
      d.history = [{ at: '2026-10-26T12:00:00.000Z', kind: 'correct', field: 'startDate', from: '2026-11-02', to: '2026-12-28', affectsAssessment: true }, ...d.history]
    })
    await page.goto('/interventions/IL-1042')
    await opened(page, 'IL-1042')
    await section(page, 'Change history').locator('summary').click()
    const item = section(page, 'Change history').locator('li').filter({ hasText: 'Start date: Nov 2, 2026 → Dec 28, 2026' })
    await expect(item).toContainText('Correction · Oct 26, 2026 · The assessment uses the new value')
    await datesOnOneLine(item, 3)
  })

  test('a long one-word “Other” name wraps inside its card after saving (log-4)', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/log')
    await page.getByRole('radio', { name: /^Other/ }).check()
    await page.getByRole('textbox', { name: /^Short name/ }).fill(LONG_NAME)
    await page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Mortgage Servicing', exact: true }).click()
    await page.getByLabel('Focus item').selectOption('Q10')
    await page.getByLabel('Intended outcome').selectOption('turnover')
    // The save is answered here, so nothing is logged.
    await page.route(
      (url) => url.pathname === '/api/interventions',
      (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 201, json: { created: [{ id: 'IL-1101', teamId: 'C', earliestVerdictDate: null }], reason: null } }) : route.continue()),
    )
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
    const link = page.getByRole('link', { name: `Mortgage Servicing · Other: ${LONG_NAME}` })
    await expect(link).toBeVisible()
    expect(await rightEdge(link)).toBeLessThanOrEqual(await rightEdge(link.locator('xpath=ancestor::li[1]')))
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  })

  test('a long one-word “Other” name waiting to be categorized wraps inside its row on Menu (log-4)', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.route(
      (url) => url.pathname === '/api/menu',
      async (route) => {
        const response = await route.fetch()
        const json = (await response.json()) as MenuDto
        json.uncategorized[0] = { ...json.uncategorized[0], otherName: LONG_NAME }
        await route.fulfill({ response, json })
      },
    )
    await page.goto('/menu')
    const link = page.getByRole('link', { name: LONG_NAME, exact: true })
    await expect(link).toBeVisible()
    expect(await rightEdge(link)).toBeLessThanOrEqual(await rightEdge(link.locator('xpath=ancestor::li[1]')))
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  })
})

// Ask's window, closed and opened again, shows the conversation as its first opening did (D165): a newest answer taller
// than the room above the question box from its start, 16 px under the scroll box's top. The starters' change of height
// as the window hides and shows is no load above the conversation (D168), so it never moves the answer.
const launcher = (page: Page) => page.getByRole('button', { name: /^Open Loopy/ })
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const newest = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
/** How far the newest answer's top sits under the top of the widget's scroll box. */
async function newestOffset(page: Page) {
  const [answer, box] = await Promise.all([newest(page).boundingBox(), widget(page).locator('.overflow-y-auto').boundingBox()])
  return answer!.y - box!.y
}
/** The newest answer shows from its start, and stays there. */
async function showsFromStart(page: Page) {
  await expect.poll(async () => Math.abs((await newestOffset(page)) - 16), { message: 'the newest answer’s top, 16 px under the box’s top' }).toBeLessThanOrEqual(2)
  await page.waitForTimeout(500)
  expect(Math.abs((await newestOffset(page)) - 16), 'the newest answer stays in place').toBeLessThanOrEqual(2)
}

async function reopensAtStart(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await widget(page).getByRole('region', { name: 'Your conversations' }).getByRole('link', { name: QUESTION, exact: true }).first().click()
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await showsFromStart(page)
  // Closed with its button, then with Escape, and opened again each time from the launcher.
  await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(widget(page)).toBeHidden()
  await launcher(page).click()
  await showsFromStart(page)
  await page.keyboard.press('Escape')
  await expect(widget(page)).toBeHidden()
  await launcher(page).click()
  await showsFromStart(page)
}

test.describe('Ask opened again (loopy-1)', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('the small window shows a newest answer taller than the room from its start, as its first opening does', async ({ page }) => {
    await reopensAtStart(page)
  })

  test('an answer that arrives while the small window is closed shows from its start once it opens', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const id = await storeAnswer('jordan', QUESTION)
    await signIn(page, 'jordan')
    const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
    // The answer is held until the window has closed.
    const held: (() => void)[] = []
    await page.route(
      (url) => url.pathname === '/api/ask',
      async (route) => {
        await new Promise<void>((resolve) => held.push(resolve))
        await route.fulfill({ json: turns[0] })
      },
    )
    await launcher(page).click()
    await widget(page).getByLabel('Your question').fill(QUESTION)
    await widget(page).getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(widget(page).getByRole('button', { name: 'Loopy is answering', exact: true })).toBeVisible()
    await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect.poll(() => held.length).toBe(1)
    held.shift()!()
    await expect(launcher(page)).toHaveAccessibleName('Open Loopy: new answer')
    await launcher(page).click()
    await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
    await showsFromStart(page)
  })
})

test.describe('Ask opened again on a phone (loopy-1)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the full screen shows a newest answer taller than the room from its start, as its first opening does', async ({ page }) => {
    await reopensAtStart(page)
  })
})

// A window crossing 640 px with Ask open and focus in it switches between the small window and the phone's full screen,
// both chats: the widget puts the turn at the top back where it was, and neither the starters, laid out afresh at the new
// width, nor the docked question box, when it has focus, moves it a second time (client-a-4). So it does with reduced
// motion, whose transitions take no time, and as a phone turns, where the full screen changes between the chat's layout
// and the Ask page's; focus put in the docked box never moves the conversation, while a control focused in the
// conversation, a flag's reason field too, still clears the box (round 3).
test.describe('Ask across a change of view (client-a-4)', () => {
  test.use({ viewport: { width: 1280, height: 900 } })
  /** The chat's starters (suggested questions and earlier conversations, above the turns): their height. */
  const starters = (page: Page) => widget(page).getByRole('region', { name: 'Suggested questions', exact: true }).evaluate((s) => (s.parentElement as HTMLElement).offsetHeight)
  /** The widget's scroll box. */
  const scroller = (page: Page) => widget(page).locator('.overflow-y-auto')
  /** The newest answer's top stays `at` px from the scroll box's top. */
  async function staysAt(page: Page, at: number) {
    await expect.poll(async () => Math.abs((await newestOffset(page)) - at), { message: `the newest answer’s top, ${at} px from the box’s top` }).toBeLessThanOrEqual(2)
    await page.waitForTimeout(500)
    expect(Math.abs((await newestOffset(page)) - at), 'the newest answer stays in place').toBeLessThanOrEqual(2)
  }
  /** Ask opened from its launcher (the small window, or full screen on a phone), on a conversation of two turns shown from
   *  the newest answer's start, with motion as the reader set it. */
  async function openTwoTurns(page: Page, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
    await page.emulateMedia({ reducedMotion })
    const declinedId = await storeAnswer('jordan', DECLINED)
    await storeAnswer('jordan', QUESTION)
    await signIn(page, 'jordan')
    // Two turns: the declined question's reply, plain text that settles as it is laid out, then the long answer.
    const { turns: declined } = (await (await page.request.get(`/api/ask/history?conversationId=${declinedId}`)).json()) as AskHistoryDto
    await page.route(
      (url) => url.pathname === '/api/ask/history',
      async (route) => {
        const response = await route.fetch()
        const json = (await response.json()) as AskHistoryDto
        if (json.turns.length === 1 && json.turns[0].question === QUESTION) json.turns.unshift({ ...declined[0], id: json.turns[0].id - 1, conversationId: json.conversationId })
        await route.fulfill({ response, json })
      },
    )
    await launcher(page).click()
    await widget(page).getByRole('region', { name: 'Your conversations' }).getByRole('link', { name: QUESTION, exact: true }).first().click()
    await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article')).toHaveCount(2)
    await showsFromStart(page)
  }
  /** The newest answer read from 20 px above the box's top: the turn the widget keeps. */
  async function readFromAbove(page: Page) {
    await scroller(page).evaluate((box) => {
      const turns = box.querySelectorAll('section[aria-label="Conversation"] article')
      box.scrollTop += turns[turns.length - 1].getBoundingClientRect().top - box.getBoundingClientRect().top + 20
    })
    await staysAt(page, -20)
  }
  /** With the newest answer read from above, the window crosses 640 px and back. */
  async function crossesAndBack(page: Page) {
    await readFromAbove(page)
    const small = await starters(page)
    await page.setViewportSize({ width: 600, height: 900 })
    await expect.poll(() => widget(page).boundingBox()).toEqual({ x: 0, y: 0, width: 600, height: 900 })
    await staysAt(page, -20)
    // The starters reflow between the two widths, by more than the place may move.
    expect(Math.abs((await starters(page)) - small)).toBeGreaterThan(10)
    await page.setViewportSize({ width: 1280, height: 900 })
    await expect.poll(async () => (await widget(page).boundingBox())?.width).toBe(400)
    await staysAt(page, -20)
  }

  test('a turn read at the top of the small window keeps its place as the window crosses 640 px and back', async ({ page }) => {
    await openTwoTurns(page)
    // Focus in the window itself, where Safari, Firefox on a Mac and touch screens leave it, so it goes full screen below
    // 640 px.
    await widget(page).focus()
    await crossesAndBack(page)
  })

  test('with focus in the question box, where Ask puts it on a computer, the turn read keeps its place too', async ({ page }) => {
    await openTwoTurns(page)
    // The box docked at the window's foot shows in both views, so the switch brings nothing into view.
    const question = widget(page).getByLabel('Your question')
    await question.focus()
    await crossesAndBack(page)
    await expect(question).toBeFocused()
  })

  test('with reduced motion, whose transitions take no time, the turn read keeps its place too (round 3)', async ({ page }) => {
    await openTwoTurns(page, 'reduce')
    await widget(page).focus()
    await crossesAndBack(page)
  })

  test('focus put in the docked question box, by script, Tab or Shift+Tab, never moves the conversation, and a control focused out of it clears the box (round 3)', async ({ page }) => {
    await openTwoTurns(page)
    const question = widget(page).getByLabel('Your question')
    const ask = widget(page).getByRole('button', { name: 'Ask', exact: true })
    const form = widget(page).locator('form:has(#ask-question)')
    // The conversation's last controls, ahead of the box in Tab order: the newest answer's Not helpful and flag buttons.
    const notHelpful = newest(page).getByRole('button', { name: 'Not helpful', exact: true })
    const flag = newest(page).getByRole('button', { name: 'Flag with a reason', exact: true })
    const top = () => scroller(page).evaluate((box) => box.scrollTop)
    /** Scrolls the conversation `up` px short of its end. */
    const short = (up: number) => scroller(page).evaluate((box, up) => (box.scrollTop = box.scrollHeight - box.clientHeight - up), up)
    /** How far the flag button's bottom sits above the docked box: under it when negative. */
    const clearance = async () => {
      const [f, b] = await Promise.all([flag.boundingBox(), form.boundingBox()])
      return b!.y - (f!.y + f!.height)
    }
    /** The conversation stays where it was. */
    const holds = async (at: number, what: string) => {
      await page.waitForTimeout(300)
      expect(Math.abs((await top()) - at), what).toBeLessThanOrEqual(2)
    }
    // A follow-up typed in, so Ask takes focus too; then focus on the window.
    await question.fill('Is Deposit Account Services on track?')
    await widget(page).focus()
    // Reading the newest answer from its start, far from the conversation's end: focus put in the box by script.
    await readFromAbove(page)
    await question.focus()
    await staysAt(page, -20)
    // A little short of the end, the flag button in view clear of the box: Tab into the box and on to Ask, then Shift+Tab
    // back into the box and to the flag button.
    await short(0)
    const room = await clearance()
    expect(room, 'the flag button clears the box at the conversation’s end').toBeGreaterThan(16)
    await short(Math.floor((room - 12) / 2))
    const at = await top()
    await flag.focus()
    await holds(at, 'focus on the flag button, in view')
    await page.keyboard.press('Tab')
    await expect(question).toBeFocused()
    await holds(at, 'Tab into the box')
    await page.keyboard.press('Tab')
    await expect(ask).toBeFocused()
    await holds(at, 'Tab on to Ask')
    await page.keyboard.press('Shift+Tab')
    await expect(question).toBeFocused()
    await holds(at, 'Shift+Tab back into the box')
    await page.keyboard.press('Shift+Tab')
    await expect(flag).toBeFocused()
    await holds(at, 'Shift+Tab back to the flag button')
    // The flag button under the box: focus put in the box leaves the conversation as it is, and Shift+Tab brings the
    // button out from under the box (WCAG 2.4.11).
    await short(room + 40)
    expect(await clearance(), 'the flag button under the box').toBeLessThan(0)
    const under = await top()
    await question.focus()
    await holds(under, 'focus put in the box, the flag button under it')
    await page.keyboard.press('Shift+Tab')
    await expect(flag).toBeFocused()
    expect(await clearance(), 'the flag button, focused by Shift+Tab, clears the box').toBeGreaterThanOrEqual(0)
    // So it does when Tab brings focus to it from Not helpful.
    await short(room + 40)
    expect(await clearance(), 'the flag button under the box').toBeLessThan(0)
    await notHelpful.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press('Tab')
    await expect(flag).toBeFocused()
    expect(await clearance(), 'the flag button, focused by Tab, clears the box').toBeGreaterThanOrEqual(0)
  })

  test('a field in an answer’s own form, focused by Tab under the docked box, comes clear of it: only the docked box’s form drops the scroll padding (round 3)', async ({ page }) => {
    await openTwoTurns(page)
    const form = widget(page).locator('form:has(#ask-question)')
    const flag = newest(page).getByRole('button', { name: 'Flag with a reason', exact: true })
    const reason = newest(page).getByLabel('Reason for the flag')
    /** How far the reason field's bottom sits above the docked box: under it when negative. */
    const clearance = async () => {
      const [r, b] = await Promise.all([reason.boundingBox(), form.boundingBox()])
      return b!.y - (r!.y + r!.height)
    }
    // The flag's form opens under the newest answer, with focus left on its button.
    await flag.focus()
    await page.keyboard.press('Enter')
    await expect(reason).toBeVisible()
    await expect(flag).toBeFocused()
    // The reason field placed under the docked box, 10 px below its top.
    await reason.evaluate((field) => {
      const box = field.closest('.overflow-y-auto')!
      const docked = box.querySelector('#ask-question')!.closest('form')!
      box.scrollTop += field.getBoundingClientRect().top - docked.getBoundingClientRect().top - 10
    })
    expect(await clearance(), 'the reason field under the box').toBeLessThan(0)
    // Focus within a form of the conversation's own, not the docked one: the scroll padding stays and brings the field
    // clear of the box (WCAG 2.4.11).
    await page.keyboard.press('Tab')
    await expect(reason).toBeFocused()
    expect(await clearance(), 'the reason field, focused by Tab, clears the box').toBeGreaterThanOrEqual(0)
  })

  test.describe('a phone turned sideways and back with Ask full screen', () => {
    test.use({ viewport: { width: 390, height: 844 } })
    /** The full screen shows the Ask page's layout, where the suggested questions follow the question box; in the chat's
     *  they lead to it. */
    const pageLayout = async (page: Page) => {
      const [form, suggestions] = await Promise.all([widget(page).locator('form:has(#ask-question)').boundingBox(), widget(page).getByRole('region', { name: 'Suggested questions', exact: true }).boundingBox()])
      return suggestions!.y > form!.y
    }
    /** The window turns to `width` x `height`, and the full screen follows it, in the layout for its width. */
    async function turns(page: Page, width: number, height: number) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => widget(page).boundingBox()).toEqual({ x: 0, y: 0, width, height })
      await expect.poll(() => pageLayout(page)).toBe(width >= 640)
    }

    test('the turn read at the top keeps its place as the layout changes between the chat’s and the Ask page’s (round 3)', async ({ page }) => {
      await openTwoTurns(page)
      // Focus on the window itself, as a touch screen leaves it.
      await widget(page).focus()
      await readFromAbove(page)
      await turns(page, 844, 390)
      await staysAt(page, -20)
      await turns(page, 390, 844)
      await staysAt(page, -20)
    })

    test('focus on a suggested question stays on it, in the layout that shows it (round 3)', async ({ page }) => {
      await signIn(page, 'jordan')
      await launcher(page).click()
      const suggestions = widget(page).getByRole('region', { name: 'Suggested questions', exact: true })
      const name = ((await suggestions.getByRole('button').first().textContent()) ?? '').trim()
      expect(name).not.toBe('')
      const suggestion = suggestions.getByRole('button', { name, exact: true })
      await suggestion.focus()
      for (const [width, height] of [
        [844, 390],
        [390, 844],
      ]) {
        await turns(page, width, height)
        await expect(suggestion, `${width} x ${height}`).toBeFocused()
        await expect(suggestion, `${width} x ${height}`).toBeInViewport()
      }
    })
  })
})
