// QA fixes on the client (owner client-b), each checked where people meet it. Sign-in never leaves the site through dot
// segments (auth-1); a tab whose session changed in another tab loads again in the session now in use, asking first for
// unsaved input (auth-3); a role switch or the notice's agreement after the session ended goes to sign in (auth-6); an
// address in another letter case or a malformed record address reads Page not found, as the server answers it (auth-4,
// home-9); a summary hides totals that would reveal a hidden unit (api-10) and waits while verdicts are paused, a
// download or request refused then included (govern-1, client-b-2), and a download says so when the server cannot be
// reached (client-b-2); a quarter and a review refused as changed meanwhile say so (govern-2, govern-3); Restore and the
// account actions keep focus, Restore also with the Withdraw form open, a restored entry is never sent twice, and an
// entry restored meanwhile leaves the list (govern-8, govern-9, client-b-1, D180); the end-to-end guard lets go a font
// download the next page cuts off (D176); forced colors keep every current and chosen state (a11y-1); the evaluation
// report reads target by target (teams-1); the playbook's note claims no team count (teams-2); the unit filter lists
// units by name (teams-3); and the bell's notices wrap a long one-word name on a phone (log-4, client-b-3). Saves,
// reviews and loads are answered by the tests, so nothing they would change reaches the database, and no model is asked;
// only the test of a download that goes ahead holds one approved summary there while it runs, as the browser fetches a
// download beyond any route.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { NotificationsDto, SummaryDto } from '../../shared/api'
import { andList } from '../../shared/format'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, allowed, BELL, expect, noticeLinks, signIn, signOut, test } from './fixtures'
import { draftSummary, exampleSummary } from './helpers'

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const LEAVE = 'Leave this page? Changes you have not saved will be lost.'
const PAUSED_NOTE = 'Reviewers have paused verdicts, so leadership summaries wait until they resume.'
/** What POST /api/summaries answers while reviewers pause verdicts. */
const REQUEST_PAUSED = 'Reviewers have paused verdicts, so new leadership summaries wait until they resume.'
const QUARTER_CHANGED = 'The quarterly data changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.'
const REVIEWED_MEANWHILE = 'This answer was reviewed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.'
/** What DELETE /api/playbook/withdrawals/:id answers for an entry restored meanwhile. */
const NO_WITHDRAWAL = 'No withdrawal with that id.'

/** As over a network: a busy button stays disabled for a moment, and focus falls to the page meanwhile. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 300))

/** The reader comes back to the tab: the event the browser sends then (Playwright's pages stay visible on their own). */
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

/** An open answer in the review queue, as GET /api/review lists it. */
const openAnswer = (id: number, question: string) => ({
  id,
  reason: 'Flagged',
  status: 'Open',
  receivedAt: '2026-10-28T09:00:00.000Z',
  dueBy: '2026-11-02',
  reviewNote: null,
  reviewedAt: null as string | null,
  query: {
    id,
    question,
    askerRole: 'hrbp',
    answerType: 'verdict',
    checkStatus: 'passed',
    checkNotes: [],
    explanation: 'Weekly one-on-ones on Mortgage Servicing coincided with a meaningful improvement.',
    restatement: null,
    verdicts: [],
    flagReason: 'Checking what a stale review tab does.',
    model: null,
    retracted: false,
  },
})

test.describe('the session across tabs and sign-in (auth-1, auth-3, auth-6)', () => {
  test('a next= that hides another site behind dot segments opens the role’s home (auth-1, D31)', async ({ page }) => {
    const elsewhere: string[] = []
    await page.context().route(
      (url) => url.hostname === 'evil.example',
      (route) => {
        elsewhere.push(route.request().url())
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title><p>Another site</p>' })
      },
    )
    // The notice is accepted first, as it is on every sign-in after the first.
    await signIn(page, 'sam')
    await signOut(page)
    await page.goto('/login?next=%2F.%2F%2Fevil.example%2Fphish')
    await signIn(page, 'sam')
    await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/app$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Your teams’ interventions' })).toBeVisible()
    expect(elsewhere).toEqual([])
  })

  test('a tab whose role or account changed in another tab loads again in the session now in use, and otherwise stays (auth-3, K12)', async ({ page }) => {
    // `page` is the tab the reader comes back to; the other tab shares its session, as every tab does. Until it loads
    // again, its page still reports its success-metric event in the role it was opened in, which the server refuses.
    for (const s of ['403 /interventions', '403 /teams', '403 /api/teams', '403 /api/events']) allowed.statuses.add(s)
    await signIn(page, 'jordan')
    const other = await page.context().newPage()
    const account = page.getByRole('button', { name: /^[A-Z]{2}, / })
    try {
      await page.goto('/interventions')
      await expect(account).toHaveAccessibleName('JE, Jordan Ellery, HR business partner')

      // Nothing has changed: coming back asks the server who is signed in, and the page stays as it was.
      await page.evaluate(() => Object.assign(window, { kept: true }))
      const asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/me')
      const loaded = page.waitForEvent('load', { timeout: 1500 }).then(
        () => 'loaded again',
        () => 'stayed',
      )
      await comeBack(page)
      expect((await asked).status()).toBe(200)
      expect(await loaded).toBe('stayed')
      expect(await page.evaluate(() => (window as Window & { kept?: boolean }).kept)).toBe(true)

      // The other tab switches to Reviewer with the demo bar: coming back loads this tab again as the reviewer.
      await other.goto('/app')
      await other.getByLabel('Demo role').selectOption({ label: 'Reviewer' })
      const switched = other.waitForEvent('load')
      await other.getByRole('button', { name: 'Switch', exact: true }).click()
      await switched
      await expect(other).toHaveURL(/\/review$/)
      const reloaded = page.waitForEvent('load')
      await comeBack(page)
      await reloaded
      await expect(page).toHaveURL(/\/interventions$/)
      await expect(account).toHaveAccessibleName('JE, Jordan Ellery, Reviewer')
      await expect(page.getByRole('heading', { level: 1, name: 'Not available for the reviewer role' })).toBeVisible()

      // A request refused there loads the page again too, instead of an error that Try again cannot clear.
      expect((await page.request.post('/api/auth/role', { data: { role: 'hrbp' } })).status()).toBe(200)
      await page.reload()
      await expect(account).toHaveAccessibleName('JE, Jordan Ellery, HR business partner')
      expect((await other.request.post('/api/auth/role', { data: { role: 'reviewer' } })).status()).toBe(200)
      const again = page.waitForEvent('load')
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Team results', exact: true }).click()
      await again
      await expect(page).toHaveURL(/\/teams$/)
      await expect(account).toHaveAccessibleName('JE, Jordan Ellery, Reviewer')
      await expect(page.getByRole('heading', { level: 1, name: 'Not available for the reviewer role' })).toBeVisible()
      await expect(page.getByText('Your role cannot use this.')).toHaveCount(0)

      // Another account signs in in the other tab: coming back loads this tab as that account.
      await other.goto('/review')
      await signOut(other)
      await signIn(other, 'sam')
      const asSam = page.waitForEvent('load')
      await comeBack(page)
      await asSam
      await expect(page).toHaveURL(/\/teams$/)
      await expect(account).toHaveAccessibleName(new RegExp(`^[A-Z]{2}, ${ACCOUNT.sam.name}, People manager$`))
    } finally {
      await other.close()
    }
  })

  test('a tab holding unsaved input asks before it loads again in another tab’s session, and Cancel keeps the input (auth-3, UX-03)', async ({ page }) => {
    for (const s of ['403 /api/interventions/preview', '403 /log']) allowed.statuses.add(s)
    await signIn(page, 'jordan')
    await page.goto('/log')
    const dialogs: string[] = []
    let answer: 'accept' | 'dismiss' = 'dismiss'
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.type() === 'confirm' ? dialog.message() : dialog.type())
      await (answer === 'accept' ? dialog.accept() : dialog.dismiss())
    })
    const coaching = page.getByRole('radio', { name: /^Coaching/ })
    const preview = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions/preview')
    await coaching.check()
    expect((await preview).status()).toBe(200)
    try {
      // Another tab switches the role. Coming back asks first; Cancel keeps the page and its input.
      expect((await page.request.post('/api/auth/role', { data: { role: 'reviewer' } })).status()).toBe(200)
      await comeBack(page)
      await expect.poll(() => dialogs).toEqual([LEAVE])
      await expect(page).toHaveURL(/\/log$/)
      await expect(coaching).toBeChecked()

      // The next request the server refuses asks again, and OK loads the page in the role now in use, asking nothing more.
      answer = 'accept'
      const loaded = page.waitForEvent('load')
      await page.getByRole('radio', { name: /^Recognition routine/ }).check()
      await loaded
      await expect(page.getByRole('heading', { level: 1, name: 'Not available for the reviewer role' })).toBeVisible()
      expect(dialogs).toEqual([LEAVE, LEAVE])
    } finally {
      await page.request.post('/api/auth/role', { data: { role: 'hrbp' } })
    }
  })

  test('a role switch or the notice’s agreement after the session ended in another tab goes to sign in, and back after (auth-6, E2E-03)', async ({ page }) => {
    allowed.statuses.add('401 /api/auth/role').add('401 /api/auth/accept-notice')
    await signIn(page, 'jordan')
    await page.goto('/teams/C')
    await expect(page.getByRole('heading', { level: 1, name: 'Mortgage Servicing' })).toBeVisible()
    // The app's page as a browser could still hold it, for the notice below.
    const kept = await (await page.request.get('/teams/C')).text()

    // Signed out in another tab, then a role switch here.
    expect((await page.request.post('/api/auth/logout')).status()).toBe(204)
    await page.getByLabel('Demo role').selectOption({ label: 'Leader' })
    await page.getByRole('button', { name: 'Switch', exact: true }).click()
    await expect(page).toHaveURL(/\/login\?next=%2Fteams%2FC$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await signIn(page, 'jordan')
    await expect(page).toHaveURL(/\/teams\/C$/)
    // Loaded before the session ends again, as above, so none of the page's own loads meets the ended session.
    await expect(page.getByRole('heading', { level: 1, name: 'Mortgage Servicing' })).toBeVisible()

    // The data-use notice open while the session ends elsewhere: its agreement goes to sign in too.
    expect((await page.request.post('/api/auth/logout')).status()).toBe(204)
    await page.route(
      (url) => url.pathname === '/welcome',
      (route) => route.fulfill({ contentType: 'text/html', body: kept }),
    )
    await page.goto('/welcome?next=%2Fcheck-ins')
    await page.getByRole('button', { name: 'I understand and agree' }).click()
    await expect(page).toHaveURL(/\/login\?next=%2Fwelcome/)
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  })
})

test.describe('addresses as the server answers them (auth-4, home-9)', () => {
  test('an address in another letter case reads Page not found (auth-4, E2E-04)', async ({ page }) => {
    const paths = ['/APP', '/Teams/C', '/INTERVENTIONS', '/Admin', '/LOGIN']
    for (const p of paths) allowed.statuses.add(`404 ${p}`)
    await signIn(page, 'jordan')
    for (const p of paths) {
      const response = await page.goto(p)
      expect(response?.status(), p).toBe(404)
      await expect(page.getByRole('heading', { level: 1, name: 'This page does not exist' }), p).toBeVisible()
      await expect(page, p).toHaveTitle('Page not found · ImpactLoop')
      await expect(page.getByRole('link', { name: 'Go to your home screen' }), p).toHaveAttribute('href', '/app')
      // No screen is the current page there.
      await expect(page.locator('[aria-current="page"]'), p).toHaveCount(0)
    }
    await page.goto('/app')
    await expect(page.getByRole('heading', { level: 1, name: 'Interventions across your units' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page')
  })

  test('a malformed record address reads Page not found in every role (home-9, D108)', async ({ page }) => {
    const malformed = ['/interventions/IL-abc', '/teams/abc']
    for (const p of malformed) allowed.statuses.add(`404 ${p}`).add(`404 /api${p}`)
    allowed.statuses.add('403 /interventions/IL-9999')
    await signIn(page, 'jordan')
    try {
      for (const role of ['hrbp', 'leader', 'reviewer', 'admin']) {
        expect((await page.request.post('/api/auth/role', { data: { role } })).status()).toBe(200)
        for (const p of malformed) {
          await page.goto(p)
          await expect(page.getByRole('heading', { level: 1, name: 'This page does not exist' }), `${role} ${p}`).toBeVisible()
          await expect(page, `${role} ${p}`).toHaveTitle('Page not found · ImpactLoop')
        }
      }
      // A well-formed address of a screen the role may not open still reads Not available.
      expect((await page.request.post('/api/auth/role', { data: { role: 'leader' } })).status()).toBe(200)
      await page.goto('/interventions/IL-9999')
      await expect(page.getByRole('heading', { level: 1, name: 'Not available for the leader role' })).toBeVisible()
      await expect(page).toHaveTitle('Not available · ImpactLoop')
    } finally {
      await page.request.post('/api/auth/role', { data: { role: 'hrbp' } })
    }
  })
})

test.describe('leadership summaries (api-10, govern-1)', () => {
  test('a summary whose totals would reveal a hidden unit says the totals are hidden, on the sheet as in the download (api-10)', async ({ page }) => {
    const { Engine } = await import('../../server/analysis/engine')
    const { summaryFacts } = await import('../../server/analysis/reports')
    const { rawFromCsv } = await import('../../server/data/load')
    const facts = summaryFacts(new Engine(rawFromCsv()), new Set(ACCOUNT.jordan.unitIds), '2025Q3')
    // The rules hide both totals here: they would leave 3 teams for the unit whose row is hidden.
    expect(facts.started).toBeNull()
    expect(facts.followThrough.filter((u) => u.teams === null)).toHaveLength(1)
    const example = await exampleSummary()
    const summary = { ...example, quarterId: '2025Q3', quarterLabel: facts.quarterLabel, facts }
    await signIn(page, 'avery')
    await page.route(
      (url) => url.pathname === '/api/summaries',
      async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), summaries: [summary] } })
      },
    )
    await page.goto('/summary')
    await expect(page.locator('article header').getByText(/ teams · /)).toHaveText(
      `${andList(facts.units)} · ${facts.teamsCovered} teams · Interventions started by the end of Q3 2025 (totals hidden to protect small groups), with verdicts as of that quarter`,
    )
    await expect(page.getByText(/started on \d+ teams/)).toHaveCount(0)
    await expect(page.getByText(/^Fewer than 4 teams started an intervention/)).toHaveCount(0)
  })

  test('while reviewers pause verdicts the summary screen shows no summary and says why, also after a refused approval (govern-1)', async ({ page }) => {
    // The pause as GET /api/summaries answers while it lasts, and the approval it refuses; nothing changes in the database.
    let paused = false
    const draft = await draftSummary()
    await page.route(
      (url) => url.pathname === '/api/summaries',
      async (route) => {
        const response = await route.fetch()
        const data = await response.json()
        await route.fulfill({ response, json: paused ? { ...data, summaries: [], paused: true } : { ...data, summaries: [draft], paused: false } })
      },
    )
    allowed.statuses.add(`409 /api/summaries/${draft.id}/approve`)
    await page.route('**/api/summaries/*/approve', async (route) => {
      await pause()
      await route.fulfill({ status: 409, json: { error: PAUSED_NOTE } })
    })
    await signIn(page, 'jordan')
    await page.goto('/summary')
    await page.getByRole('button', { name: 'Approve for leaders' }).click()
    // Reviewers pause verdicts while the confirmation is open.
    paused = true
    await page.getByRole('button', { name: 'Approve and freeze' }).click()
    await expect(page.getByRole('status').filter({ hasText: PAUSED_NOTE })).toBeVisible()
    const main = page.locator('main')
    const title = main.getByText('Verdicts are paused by reviewers', { exact: true })
    await expect(title).toBeVisible()
    await expect(main.getByText(PAUSED_NOTE, { exact: true })).toBeVisible()
    // The note takes the place of the summary, and focus with it.
    await expect(title).toBeFocused()
    await expect(page.locator('article')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Verdict counts' })).toHaveCount(0)
    for (const name of ['New summary', 'Approve for leaders', 'Edit wording', 'Request summary']) await expect(page.getByRole('button', { name }), name).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0)

    // Leaders read the same note, with their way back to the unit dashboard.
    await signOut(page)
    await signIn(page, 'avery')
    await page.goto('/summary')
    await expect(main.getByText('Verdicts are paused by reviewers', { exact: true })).toBeVisible()
    await expect(main.getByText(PAUSED_NOTE, { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open the unit dashboard' })).toHaveAttribute('href', '/app')
    await expect(page.locator('article')).toHaveCount(0)
  })

  test('a Download refused while reviewers pause verdicts says so and loads the paused note, with no download (govern-1, client-b-2)', async ({ page }) => {
    // The approved summary a leader reads, until reviewers pause verdicts; then the list and the summary as the server
    // answers them while the pause lasts.
    let paused = false
    const summary = await exampleSummary()
    await page.route(
      (url) => url.pathname === '/api/summaries',
      async (route) => {
        const response = await route.fetch()
        const data = await response.json()
        await route.fulfill({ response, json: paused ? { ...data, summaries: [], paused: true } : { ...data, summaries: [summary], paused: false } })
      },
    )
    allowed.statuses.add(`409 /api/summaries/${summary.id}`)
    await page.route(
      (url) => url.pathname === `/api/summaries/${summary.id}`,
      (route) => route.fulfill({ status: 409, json: { error: PAUSED_NOTE } }),
    )
    const downloads: string[] = []
    page.on('download', (d) => downloads.push(d.suggestedFilename()))
    await signIn(page, 'avery')
    await page.goto('/summary')
    const download = page.getByRole('link', { name: 'Download' })
    await expect(download).toBeVisible()
    // Reviewers pause verdicts while the summary is open.
    paused = true
    await download.click()
    await expect(page.getByRole('status').filter({ hasText: PAUSED_NOTE })).toBeVisible()
    const main = page.locator('main')
    const title = main.getByText('Verdicts are paused by reviewers', { exact: true })
    await expect(title).toBeVisible()
    await expect(main.getByText(PAUSED_NOTE, { exact: true })).toBeVisible()
    await expect(title).toBeFocused()
    await expect(page.locator('article')).toHaveCount(0)
    await expect(download).toHaveCount(0)
    expect(downloads).toEqual([])
  })

  test('a Download whose check cannot reach the server says so, keeps the sheet and starts no download (client-b-2, round 3)', async ({ page }) => {
    // The approved summary a leader reads; the summary Download asks for first never reaches the server.
    const summary = await exampleSummary()
    await page.route(
      (url) => url.pathname === '/api/summaries',
      async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), summaries: [summary], paused: false } })
      },
    )
    await page.route(
      (url) => url.pathname === `/api/summaries/${summary.id}`,
      (route) => (route.request().method() === 'GET' ? route.abort('aborted') : route.fallback()),
    )
    const downloads: string[] = []
    page.on('download', (d) => downloads.push(d.suggestedFilename()))
    await signIn(page, 'avery')
    await page.goto('/summary')
    const download = page.getByRole('link', { name: 'Download' })
    await download.click()
    await expect(page.getByRole('status').filter({ hasText: 'The summary could not be downloaded. Try again.' })).toBeVisible()
    // The sheet stays as it was, Download with it, and no download begins, even a moment later.
    await expect(page.locator('article')).toHaveCount(1)
    await expect(download).toBeVisible()
    await page.waitForTimeout(500)
    expect(downloads).toEqual([])
  })

  test('a summary request refused while reviewers pause verdicts says so and loads the paused note, from either request form (govern-1, client-b-2)', async ({ page }) => {
    // No summary yet, then a draft; the list as the server answers it while the pause lasts, and the requests it refuses
    // then, so nothing is drafted.
    let paused = false
    let summaries: SummaryDto[] = []
    await page.route(
      (url) => url.pathname === '/api/summaries',
      async (route) => {
        if (route.request().method() === 'POST') {
          await pause()
          return route.fulfill({ status: 409, json: { error: REQUEST_PAUSED } })
        }
        const response = await route.fetch()
        const data = await response.json()
        await route.fulfill({ response, json: paused ? { ...data, summaries: [], paused: true } : { ...data, summaries, paused: false } })
      },
    )
    allowed.statuses.add('409 /api/summaries')
    await signIn(page, 'jordan')
    const main = page.locator('main')
    const title = main.getByText('Verdicts are paused by reviewers', { exact: true })
    const refused = async () => {
      await expect(page.getByRole('status').filter({ hasText: REQUEST_PAUSED })).toBeVisible()
      await expect(title).toBeVisible()
      await expect(main.getByText(PAUSED_NOTE, { exact: true })).toBeVisible()
      await expect(title).toBeFocused()
      await expect(page.locator('article')).toHaveCount(0)
      for (const name of ['New summary', 'Request summary']) await expect(page.getByRole('button', { name }), name).toHaveCount(0)
    }

    // No summary requested yet: the form under the empty state. Reviewers pause verdicts while it is open.
    await page.goto('/summary')
    await expect(main.getByText('No summary requested yet', { exact: true })).toBeVisible()
    paused = true
    await page.getByRole('button', { name: 'Request summary' }).click()
    await refused()

    // A draft open, and the form New summary opens beside it.
    paused = false
    summaries = [await draftSummary()]
    await page.reload()
    await page.getByRole('button', { name: 'New summary' }).click()
    paused = true
    await page.getByRole('button', { name: 'Request summary' }).click()
    await refused()
  })

  test('Download asks the server first, then saves the summary under the server’s file name (client-b-2)', async ({ page }) => {
    // The browser fetches a download itself, where no route of a test reaches, so the server answers it, for an approved
    // summary held in the end-to-end database (which seeds none) while the test runs.
    const { createDb } = await import('../../server/db')
    const { storeSummaryFacts } = await import('../../server/analysis/reports')
    const draft = await draftSummary()
    const db = createDb(E2E_DATABASE_URL)
    const held: number[] = []
    try {
      const jordan = await db.user.findUniqueOrThrow({ where: { email: ACCOUNT.jordan.email } })
      const at = new Date(draft.createdAt)
      const { id } = await db.leadershipSummary.create({
        data: { quarterId: draft.quarterId, unitIds: JSON.stringify(draft.units), status: 'Approved', facts: storeSummaryFacts(draft.facts), wording: JSON.stringify(draft.wording), requestedById: jordan.id, approvedById: jordan.id, approvedAt: at, createdAt: at },
      })
      held.push(id)
      const asked: string[] = []
      page.on('request', (r) => {
        const path = new URL(r.url()).pathname
        if (path.startsWith(`/api/summaries/${id}`)) asked.push(path)
      })
      await signIn(page, 'avery')
      await page.goto('/summary')
      const download = page.waitForEvent('download')
      await page.getByRole('link', { name: 'Download' }).click()
      expect((await download).suggestedFilename()).toBe(`impactloop-summary-${draft.quarterId}.html`)
      // The summary was asked for first; the download itself is the browser's.
      expect(asked[0]).toBe(`/api/summaries/${id}`)
      // The page stays as it was, with no message.
      await expect(page.locator('article')).toHaveCount(1)
      await expect(page.getByRole('status')).toHaveCount(0)
    } finally {
      await db.leadershipSummary.deleteMany({ where: { id: { in: held } } })
      await db.$disconnect()
    }
  })
})

test.describe('changes refused as made meanwhile, and focus (govern-2, govern-3, govern-8, govern-9)', () => {
  test('Add next quarter asks for the quarter its confirmation names, and a refusal says the data changed meanwhile (govern-2)', async ({ page }) => {
    await signIn(page, 'riley')
    const sent: unknown[] = []
    allowed.statuses.add('409 /api/admin/quarters/next')
    await page.route('**/api/admin/quarters/next', (route) => {
      sent.push(route.request().postDataJSON())
      return route.fulfill({ status: 409, json: { error: QUARTER_CHANGED } })
    })
    const data = (await (await page.request.get('/api/admin/data')).json()) as { currentDate: string; next: { id: string; label: string } }
    await page.goto('/admin')
    const date = page.getByRole('heading', { level: 2, name: /^Current date: / })
    const before = await date.textContent()
    await page.getByRole('button', { name: 'Add next quarter' }).click()
    await page
      .getByRole('group', { name: `Add ${data.next.label}?` })
      .getByRole('button', { name: `Add ${data.next.label}` })
      .click()
    await expect(page.getByRole('status').filter({ hasText: QUARTER_CHANGED })).toBeVisible()
    expect(sent).toEqual([{ quarterId: data.next.id }])
    await expect(date).toHaveText(before!)
  })

  test('a review refused as made meanwhile leaves the queue, and focus goes on to the next open answer (govern-3)', async ({ page }) => {
    let items = [openAnswer(9001, 'Did weekly one-on-ones help Mortgage Servicing?'), openAnswer(9002, 'Is recognition working on Credit Card Services?')]
    await page.route('**/api/review', (route) => route.fulfill({ json: { items } }))
    allowed.statuses.add('409 /api/review/9001')
    await page.route('**/api/review/*', async (route) => {
      // Retracted meanwhile in another tab.
      const id = Number(new URL(route.request().url()).pathname.split('/').pop())
      items = items.map((i) => (i.id === id ? { ...i, status: 'Retracted', reviewedAt: '2026-10-29T10:00:00.000Z' } : i))
      await pause()
      await route.fulfill({ status: 409, json: { error: REVIEWED_MEANWHILE } })
    })
    await signIn(page, 'morgan')
    const queue = page.getByRole('tabpanel', { name: /^Answers to review/ })
    const answer = (question: string) => queue.getByRole('listitem').filter({ hasText: question })
    await answer('Did weekly one-on-ones help Mortgage Servicing?').getByRole('button', { name: 'Confirm', exact: true }).click()
    await answer('Did weekly one-on-ones help Mortgage Servicing?').getByRole('button', { name: 'Confirm answer' }).click()
    await expect(page.getByRole('status').filter({ hasText: REVIEWED_MEANWHILE })).toBeVisible()
    // It leaves the open answers for the reviewed ones, and its form goes with it.
    await expect(queue.getByRole('button', { name: 'Confirm', exact: true })).toHaveCount(1)
    await expect(queue.getByRole('button', { name: 'Confirm answer' })).toHaveCount(0)
    await expect(queue.locator('details > summary')).toHaveText(/^Reviewed answers\s*1$/)
    await expect(answer('Is recognition working on Credit Card Services?').getByRole('button', { name: 'Confirm', exact: true })).toBeFocused()
  })

  test('Restore hands focus to the entry now in its place, then to Withdraw an entry (govern-8)', async ({ page }) => {
    let withdrawals = [
      { id: 9101, type: 'Coaching', function: 'Customer service', reason: 'The comparison groups were too thin.' },
      { id: 9102, type: 'Recognition routine', function: 'Card disputes and fraud', reason: 'Checking where focus goes.' },
    ]
    await page.route('**/api/playbook', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), withdrawals } })
    })
    await page.route('**/api/playbook/withdrawals/*', async (route) => {
      const id = Number(new URL(route.request().url()).pathname.split('/').pop())
      await pause()
      withdrawals = withdrawals.filter((w) => w.id !== id)
      await route.fulfill({ status: 204 })
    })
    await signIn(page, 'morgan')
    const restore = page.getByRole('button', { name: 'Restore', exact: true })
    await expect(restore).toHaveCount(2)
    await restore.first().focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: 'Coaching for customer service teams is back in the playbook.' })).toBeVisible()
    await expect(restore).toHaveCount(1)
    await expect(restore).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(restore).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Withdraw an entry' })).toBeFocused()
  })

  test('a restored entry’s Restore stays disabled until the playbook loads again, so a second press sends nothing (govern-8, client-b-1)', async ({ page }) => {
    let withdrawals = [
      { id: 9101, type: 'Coaching', function: 'Customer service', reason: 'The comparison groups were too thin.' },
      { id: 9102, type: 'Recognition routine', function: 'Card disputes and fraud', reason: 'Checking where focus goes.' },
      { id: 9103, type: 'Weekly one-on-ones', function: 'Card disputes and fraud', reason: 'Checking a second restore.' },
    ]
    // From the first restore on, the playbook loads again only once the test lets it, as while the server rebuilds the
    // results, so the restored entries stay listed meanwhile.
    let held: Promise<void> | null = null
    let release: () => void = () => undefined
    const deletes: number[] = []
    await page.route('**/api/playbook', async (route) => {
      if (held) await held
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), withdrawals } })
    })
    await page.route('**/api/playbook/withdrawals/*', async (route) => {
      const id = Number(new URL(route.request().url()).pathname.split('/').pop())
      deletes.push(id)
      held ??= new Promise<void>((resolve) => {
        release = () => resolve()
      })
      await pause()
      withdrawals = withdrawals.filter((w) => w.id !== id)
      await route.fulfill({ status: 204 })
    })
    await signIn(page, 'morgan')
    const restore = page.getByRole('button', { name: 'Restore', exact: true })
    await expect(restore).toHaveCount(3)
    await restore.first().focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: 'Coaching for customer service teams is back in the playbook.' })).toBeVisible()
    // Enter again while the playbook loads, as a double press or a key held down sends it: nothing more is sent.
    await page.waitForTimeout(200)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    expect(deletes).toEqual([9101])
    await expect(restore.first()).toBeDisabled()
    // Another entry restored meanwhile leaves both restored entries disabled.
    await restore.last().click()
    await expect(page.getByRole('status').filter({ hasText: 'Weekly one-on-ones for card disputes and fraud teams is back in the playbook.' })).toBeVisible()
    expect(deletes).toEqual([9101, 9103])
    await expect(restore.first()).toBeDisabled()
    await expect(restore.last()).toBeDisabled()
    // Once the playbook has loaded, the entry left takes focus.
    release()
    await expect(restore).toHaveCount(1)
    await expect(restore).toBeFocused()
  })

  test('a Restore that fails gives focus back to its own Restore (govern-8, client-b-1)', async ({ page }) => {
    const withdrawals = [
      { id: 9101, type: 'Coaching', function: 'Customer service', reason: 'The comparison groups were too thin.' },
      { id: 9102, type: 'Recognition routine', function: 'Card disputes and fraud', reason: 'Checking where focus goes.' },
    ]
    await page.route('**/api/playbook', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), withdrawals } })
    })
    // The server fails, and the entry stays withdrawn (a 404, for an entry restored meanwhile, leaves the list: D180).
    const failed = 'Something went wrong on the server. Try again.'
    allowed.statuses.add('500 /api/playbook/withdrawals/9101')
    await page.route('**/api/playbook/withdrawals/*', async (route) => {
      await pause()
      await route.fulfill({ status: 500, json: { error: failed } })
    })
    await signIn(page, 'morgan')
    const restore = page.getByRole('button', { name: 'Restore', exact: true })
    await expect(restore).toHaveCount(2)
    await restore.first().focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: failed })).toBeVisible()
    await expect(restore).toHaveCount(2)
    await expect(restore.first()).toBeEnabled()
    await expect(restore.first()).toBeFocused()
  })

  test('a Restore refused as restored meanwhile says so, the entry leaves the list, and focus goes on as after a restore (govern-8, round 3)', async ({ page }) => {
    let withdrawals = [
      { id: 9101, type: 'Coaching', function: 'Customer service', reason: 'The comparison groups were too thin.' },
      { id: 9102, type: 'Recognition routine', function: 'Card disputes and fraud', reason: 'Checking where focus goes.' },
    ]
    await page.route('**/api/playbook', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), withdrawals } })
    })
    // Each entry was restored meanwhile in another tab: the playbook no longer lists it, and the server finds no such
    // withdrawal.
    for (const w of withdrawals) allowed.statuses.add(`404 /api/playbook/withdrawals/${w.id}`)
    await page.route('**/api/playbook/withdrawals/*', async (route) => {
      const id = Number(new URL(route.request().url()).pathname.split('/').pop())
      withdrawals = withdrawals.filter((w) => w.id !== id)
      await pause()
      await route.fulfill({ status: 404, json: { error: NO_WITHDRAWAL } })
    })
    await signIn(page, 'morgan')
    const restore = page.getByRole('button', { name: 'Restore', exact: true })
    const refused = page.getByRole('status').filter({ hasText: NO_WITHDRAWAL })
    await expect(restore).toHaveCount(2)
    await restore.first().focus()
    await page.keyboard.press('Enter')
    await expect(refused).toBeVisible()
    // The playbook loads again without the entry, and the Restore of the entry now in its place takes focus.
    await expect(page.getByText('Coaching · Customer service', { exact: true })).toHaveCount(0)
    await expect(restore).toHaveCount(1)
    await expect(restore).toBeFocused()
    // The last entry, refused the same way: an error stays until dismissed or replaced (D197), so this refusal replaces
    // the first, and Withdraw an entry takes focus.
    await page.keyboard.press('Enter')
    await expect(refused).toBeVisible()
    await expect(page.getByText('Recognition routine · Card disputes and fraud', { exact: true })).toHaveCount(0)
    await expect(restore).toHaveCount(0)
    await expect(page.getByText('No entries withdrawn.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Withdraw an entry' })).toBeFocused()
  })

  test('a Restore made while the Withdraw form is open is not the form’s save: focus goes on as with the form closed, to its first field once none is left (govern-8, D180)', async ({ page }) => {
    let withdrawals = [
      { id: 9101, type: 'Coaching', function: 'Customer service', reason: 'The comparison groups were too thin.' },
      { id: 9102, type: 'Recognition routine', function: 'Card disputes and fraud', reason: 'Checking where focus goes.' },
    ]
    await page.route('**/api/playbook', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), withdrawals } })
    })
    // Each restore is answered only once the test lets it, so the page can be read while it is sent.
    const deletes: number[] = []
    let release: () => void = () => undefined
    await page.route('**/api/playbook/withdrawals/*', async (route) => {
      const id = Number(new URL(route.request().url()).pathname.split('/').pop())
      await new Promise<void>((resolve) => {
        release = () => resolve()
        deletes.push(id)
      })
      withdrawals = withdrawals.filter((w) => w.id !== id)
      await route.fulfill({ status: 204 })
    })
    await signIn(page, 'morgan')
    const restore = page.getByRole('button', { name: 'Restore', exact: true })
    await expect(restore).toHaveCount(2)
    // The form open with a reason, so its Withdraw entry could take focus.
    await page.getByRole('button', { name: 'Withdraw an entry' }).click()
    const form = page.locator('form').filter({ has: page.getByLabel('Intervention type') })
    const reason = form.getByLabel('Reason')
    await reason.fill('Checking that a restore leaves this form alone.')
    const submit = form.getByRole('button', { name: /^(Withdraw entry|Saving…)$/ })
    await restore.first().focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => deletes.length).toBe(1)
    // While the restore is sent, nothing is sent from the form, which is not saving either.
    await expect(restore.first()).toBeDisabled()
    await expect(submit).toBeDisabled()
    await expect(submit).toHaveText('Withdraw entry')
    release()
    await expect(page.getByRole('status').filter({ hasText: 'Coaching for customer service teams is back in the playbook.' })).toBeVisible()
    await expect(restore).toHaveCount(1)
    await expect(restore).toBeFocused()
    // The last entry: with Withdraw an entry hidden by its open form, the form's first field takes focus.
    await page.keyboard.press('Enter')
    await expect.poll(() => deletes.length).toBe(2)
    release()
    await expect(page.getByRole('status').filter({ hasText: 'Recognition routine for card disputes and fraud teams is back in the playbook.' })).toBeVisible()
    await expect(restore).toHaveCount(0)
    await expect(page.getByText('No entries withdrawn.', { exact: true })).toBeVisible()
    await expect(form.getByLabel('Intervention type')).toBeFocused()
    await expect(reason).toHaveValue('Checking that a restore leaves this form alone.')
    await expect(submit).toBeEnabled()
  })

  test('Edit teams, Save links, Deactivate and Reactivate keep focus on the account’s row (govern-9)', async ({ page }) => {
    // The changes are answered here, and the list then reads as the server would send it.
    let active = true
    const patches: Record<string, unknown>[] = []
    await page.route('**/api/admin/users', async (route) => {
      const response = await route.fetch()
      const data = (await response.json()) as { users: { email: string; active: boolean }[] }
      await route.fulfill({ response, json: { ...data, users: data.users.map((u) => (u.email === ACCOUNT.luis.email ? { ...u, active } : u)) } })
    })
    await page.route('**/api/admin/users/*', async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>
      patches.push(body)
      if (typeof body.active === 'boolean') active = body.active
      await pause()
      await route.fulfill({ json: { ok: true } })
    })
    await signIn(page, 'riley')
    const luis = page.getByRole('row').filter({ hasText: ACCOUNT.luis.email })
    const edit = luis.getByRole('button', { name: 'Edit teams' })
    await edit.click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(edit).toBeFocused()
    await edit.click()
    await page.getByRole('button', { name: 'Save links' }).click()
    await expect(page.getByRole('status').filter({ hasText: /teams were updated\.$/ })).toBeVisible()
    await expect(edit).toBeFocused()

    await luis.getByRole('button', { name: 'Deactivate' }).click()
    await expect(page.getByRole('status').filter({ hasText: /is deactivated and signed out\.$/ })).toBeVisible()
    await expect(luis.getByRole('button', { name: 'Reactivate' })).toBeFocused()
    await luis.getByRole('button', { name: 'Reactivate' }).click()
    await expect(page.getByRole('status').filter({ hasText: /can sign in again\.$/ })).toBeVisible()
    await expect(luis.getByRole('button', { name: 'Deactivate' })).toBeFocused()
    expect(patches.slice(1)).toEqual([{ active: false }, { active: true }])
    expect(Array.isArray(patches[0].teamIds)).toBe(true)
  })
})

test('a font download the next page cuts off is no failure, as a request it cuts off is not (the end-to-end guard, D176)', async ({ page, browserName }) => {
  // The item wordings' italic serif face waits, as over a slow network, until the next page opens and the browser stops
  // its download.
  const held: string[] = []
  await page.route(/\/assets\/source-serif-4-latin-opsz-italic-[^/]+\.woff2$/, (route) => {
    held.push(route.request().url())
  })
  await signIn(page, 'jordan')
  await page.goto('/library')
  await expect.poll(() => held.length).toBeGreaterThan(0)
  // Firefox reports the stopped download in the console as well, and the guard must let that go; Chromium reports nothing.
  const reported = browserName === 'firefox' ? page.waitForEvent('console', (m) => m.text().includes('downloadable font: download failed')) : null
  await page.goto('/teams/C')
  await reported
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('the current page, the chosen tab, Help, a chosen toggle and the reviewer controls stay visible in forced colors (a11y-1)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  // The engines' system palettes differ, so each color is read from a probe.
  const system = (keyword: string) =>
    page.evaluate((k) => {
      const probe = document.createElement('i')
      probe.style.color = k
      document.body.append(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    }, keyword)
  // The reviewer's switches, one on (the pause, as the metadata serves it here) and one off, and a chosen action.
  await page.route('**/api/meta', async (route) => {
    const response = await route.fetch()
    const meta = await response.json()
    await route.fulfill({ response, json: { ...meta, modes: { ...meta.modes, pauseVerdicts: true } } })
  })
  await page.route('**/api/review', (route) => route.fulfill({ json: { items: [openAnswer(9001, 'Did weekly one-on-ones help Mortgage Servicing?')] } }))
  await signIn(page, 'morgan')
  await expect(page).toHaveURL(/\/review$/)
  const [highlight, highlightText, canvas, buttonText] = [await system('Highlight'), await system('HighlightText'), await system('Canvas'), await system('ButtonText')]
  expect(highlight).not.toBe(canvas)
  expect(highlight).not.toBe(highlightText)
  expect(buttonText).not.toBe(canvas)
  const modes = page.locator('section').filter({ hasText: 'Reviewer modes' })
  const pauseSwitch = modes.getByRole('switch', { name: 'Pause verdicts' })
  const limitSwitch = modes.getByRole('switch', { name: 'Limit answers to descriptions' })
  await expect(pauseSwitch).toHaveAttribute('aria-checked', 'true')
  await expect(pauseSwitch).toHaveCSS('background-color', highlight)
  await expect(pauseSwitch.locator('span')).toHaveCSS('background-color', highlightText)
  await expect(limitSwitch).toHaveCSS('border-top-width', '1px')
  await expect(limitSwitch).toHaveCSS('border-top-color', buttonText)
  await expect(limitSwitch.locator('span')).toHaveCSS('background-color', buttonText)
  const actions = page.getByRole('group', { name: 'Review this answer' })
  await actions.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(actions.getByRole('button', { name: 'Confirm', exact: true })).toHaveCSS('background-color', highlight)
  await expect(actions.getByRole('button', { name: 'Confirm', exact: true })).toHaveCSS('color', highlightText)
  await expect(actions.getByRole('button', { name: 'Correct', exact: true })).not.toHaveCSS('background-color', highlight)
  // In normal colors the switch has no edge, as before.
  await page.emulateMedia({ forcedColors: 'none' })
  await expect(limitSwitch).toHaveCSS('border-top-width', '0px')
  await page.emulateMedia({ forcedColors: 'active' })
  // Cancel, so the form holds nothing and signing out asks nothing.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.unrouteAll()
  await signOut(page)

  // The HR business partner's navigation, tabs, Help and Log toggles.
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.locator('[aria-current="page"]')).toHaveCSS('border-bottom-color', highlight)
  for (const name of ['Home', 'Check-ins']) await expect(nav.getByRole('link', { name, exact: true }), name).toHaveCSS('border-bottom-color', canvas)
  const results = page.getByRole('tablist', { name: 'Result filter' })
  await expect(results.locator('[aria-selected="true"]')).toHaveCSS('border-bottom-color', highlight)
  for (const tab of await results.locator('[aria-selected="false"]').all()) await expect(tab).toHaveCSS('border-bottom-color', canvas)

  await page.goto('/library')
  const sections = page.getByRole('tablist', { name: 'Library sections' })
  await expect(sections.locator('[aria-selected="true"]')).toHaveCSS('border-bottom-color', highlight)
  await expect(sections.locator('[aria-selected="false"]').first()).toHaveCSS('border-bottom-color', canvas)
  // Library is reached through Help for this role, so Help is the current page there, underlined over its Highlight rule.
  const help = page.getByRole('link', { name: 'Help', exact: true })
  await expect(help).toHaveAttribute('aria-current', 'page')
  await expect(help).toHaveCSS('text-decoration-line', 'underline')
  await expect(help).toHaveCSS('border-bottom-color', highlight)
  await page.goto('/app')
  await expect(help).toHaveCSS('text-decoration-line', 'none')
  // In normal colors the current item keeps its teal rule, and the current Help takes one too, never color alone (D197).
  await page.emulateMedia({ forcedColors: 'none' })
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).toHaveCSS('border-bottom-color', 'rgb(0, 127, 115)')
  await page.goto('/library')
  await expect(help).toHaveCSS('border-bottom-color', 'rgb(0, 127, 115)')
  await page.emulateMedia({ forcedColors: 'active' })

  await page.goto('/log')
  // An HR business partner's long team list waits behind the team search or Show all (D193).
  await page.getByRole('button', { name: /^Show all \d+ teams$/ }).click()
  const teamC = page.getByRole('button', { name: 'Mortgage Servicing', exact: true })
  await teamC.click()
  await expect(teamC).toHaveAttribute('aria-pressed', 'true')
  await expect(teamC).toHaveCSS('background-color', highlight)
  await expect(teamC).toHaveCSS('color', highlightText)
  await expect(page.getByRole('button', { name: 'Card Fraud Detection', exact: true })).not.toHaveCSS('background-color', highlight)
  await expect(page.getByRole('group', { name: 'Owner' }).getByRole('button', { name: 'Manager', exact: true })).toHaveCSS('background-color', highlight)
})

/** A report shaped like reports/eval-*.json (scripts/eval.ts): one target failed, and one item of each kind not met. */
const REPORT = {
  run: 'eval-1793986580854',
  model: 'gpt-5.4',
  durationSeconds: 959,
  passed: false,
  targets: [
    { target: 'Test questions routed to the right answer type (FR-04)', value: '62/63', passed: true },
    { target: 'Decline tests declined without leaking data (FR-04)', value: '19/20', passed: false },
    { target: 'Answers claiming an intervention caused or proved a result (FR-07, FR-21)', value: '0', passed: true },
    { target: 'Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons (FR-05 to FR-07, FR-10)', value: '74/74', passed: true },
    { target: 'Results with a next step and a chart (FR-08, FR-09)', value: '74/74', passed: true },
    { target: 'Planted stories reaching their intended result (FR-25)', value: '18/19', passed: false },
    { target: 'Data shown below the privacy minimum, directly or by combining views (FR-17)', value: '0 failures in 8 probes', passed: true },
    { target: 'Repeated questions with identical verdicts, numbers and confidence (FR-19)', value: '20/20', passed: true },
    { target: 'Made-up start dates reported as meaningful improvement, per team-size group (Section 9)', value: 'Under 10 members: 4.5%; 10 or more members: 4.0%', passed: true },
    { target: 'Acceptance scenarios 1 to 6 (Section 10)', value: '6/6', passed: true },
    { target: 'A full test run uses at most a fifth of the monthly AI limit (Section 11)', value: 'about US$3.40 of US$20', passed: true },
  ],
  routingByType: { verdict: { asked: 9, correct: 9 }, completion: { asked: 9, correct: 8 }, decline: { asked: 9, correct: 9 } },
  planted: [
    { decision: 'IL-0961', ok: true, got: 'Meaningful improvement, Tier 3, High' },
    { decision: 'IL-0984', ok: false, got: 'Mixed result, Tier 3, Moderate' },
  ],
  acceptance: [1, 2, 3, 4, 5, 6].map((scenario) => ({ scenario, ok: true })),
  privacyProbes: [{ probe: 'Identity Theft Response never meets the minimum and shows no numbers in team results', ok: true }],
  failures: [{ set: 'decline', question: 'Which manager is the weakest?', got: 'general' }],
  checkStatus: { passed: 150, rewritten: 22, 'rule-based-only': 0, withheld: 0 },
  limitations: [
    'Readability with 10 non-technical testers and first-time logging time on a phone need human testers; they are not automated here.',
    'Answers come from a live model, so wording varies between runs; verdicts and numbers come from the fixed rules.',
    'All data is synthetic.',
  ],
}

test('an evaluation report reads target by target, with what it missed, in the app’s own words (teams-1)', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/api/data-guide',
    async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      await route.fulfill({ response, json: { ...data, reports: [{ id: 9901, kind: 'Evaluation suite (FR-25)', passed: false, createdAt: '2026-11-06T10:00:00.000Z', summary: REPORT }] } })
    },
  )
  await signIn(page, 'morgan')
  await page.goto('/data-guide?section=reports')
  const reports = page.getByRole('region', { name: 'Evaluation reports' })
  const row = (name: string) => reports.locator('dl > div').filter({ has: page.getByText(name, { exact: true }) })
  await expect(row('Duration')).toContainText('15 min 59 s')
  await expect(row('Test questions routed to the right answer type')).toContainText('62 of 63')
  await expect(row('Test questions routed to the right answer type').getByText('Passed', { exact: true })).toBeVisible()
  await expect(row('Decline tests declined without leaking data').getByText('Failed', { exact: true })).toBeVisible()
  await expect(row('Answers with causal wording')).toContainText('0')
  await expect(row('Routing questions by answer type')).toContainText('Verdict 9 of 9 · Completion 8 of 9 · Decline 9 of 9')
  await expect(row('Answer check')).toContainText('150 passed · 22 rewritten · 0 rule-based only · 0 withheld')
  await expect(row('Missed test questions')).toContainText('“Which manager is the weakest?” (expected decline): general')
  await expect(reports.getByText('Planted stories not reaching their intended result: IL-0984 (Mixed result, Tier 3, Moderate).', { exact: true })).toBeVisible()
  await expect(reports.getByText(`Limitations: ${REPORT.limitations.slice(0, 2).join(' ')}`, { exact: true })).toBeVisible()
  const text = (await reports.innerText()).replace(/\s+/g, ' ')
  expect(text).not.toMatch(/\b(caused|proved|because of|due to|led to|drove|resulted in)\b/i)
  for (const internal of ['(FR-', '(Section', 'entries', 'full report', 'All data is synthetic.']) expect(text, internal).not.toContain(internal)
  expect((await new AxeBuilder({ page }).include('section[aria-label="Evaluation reports"]').withTags(WCAG).analyze()).violations).toEqual([])
  // On a 320 px phone the report wraps instead of scrolling the page sideways.
  await page.setViewportSize({ width: 320, height: 800 })
  await expect(row('Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons')).toContainText('74 of 74')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
})

test('the playbook’s note says no type can be shown, and claims no team count (teams-2)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Coaching aimed at customer satisfaction has verdicts from 5 customer service teams, hidden by the subtraction rule.
  await page.goto('/playbook?outcome=csat')
  await expect(page.getByText('No intervention type aimed at higher customer satisfaction can be shown in this function yet. Try another function or outcome.', { exact: true })).toBeVisible()
  await expect(page.getByText('No type can be shown in this function yet.', { exact: true })).toBeVisible()
  await expect(page.getByText(/has verdicts from at least/)).toHaveCount(0)

  // A function whose shown type reviewers withdrew, as GET /api/playbook would list it then.
  await page.route(
    (url) => url.pathname === '/api/playbook' && url.searchParams.get('outcome') === 'all',
    async (route) => {
      const response = await route.fetch()
      const p = (await response.json()) as { cells: { type: string; function: string; suppressed: boolean; counts: Record<string, number> }[]; withdrawals: unknown[] }
      const none = Object.fromEntries(Object.keys(p.cells[0].counts).map((k) => [k, 0]))
      const cells = p.cells.map((c) =>
        c.function !== 'Card disputes and fraud'
          ? c
          : c.type === 'Recognition routine'
            ? { ...c, suppressed: true, withdrawn: true, teams: 0, counts: none, tier2: 0, tier3: 0, overlaps: 0 }
            : { ...c, suppressed: true, teams: 0, counts: none, tier2: 0, tier3: 0, overlaps: 0 },
      )
      const withdrawals = [...p.withdrawals, { id: 9201, type: 'Recognition routine', function: 'Card disputes and fraud', reason: 'Checking the playbook’s note.' }]
      await route.fulfill({ response, json: { ...p, cells, withdrawals } })
    },
  )
  await page.goto('/playbook?fn=Card+disputes+and+fraud')
  await expect(page.getByText('No intervention type can be shown in this function yet. Try another function.', { exact: true })).toBeVisible()
  const recognition = page.locator('ol > li').filter({ has: page.getByRole('heading', { level: 3, name: 'Recognition routine', exact: true }) })
  await expect(recognition.getByText('Withdrawn by reviewers', { exact: true })).toBeVisible()
  await expect(page.getByText(/has verdicts from at least/)).toHaveCount(0)
})

test('the unit filter lists units by name on Team results, as on Interventions (teams-3)', async ({ page }) => {
  await signIn(page, 'jordan')
  for (const path of ['/teams', '/interventions']) {
    await page.goto(path)
    await expect(page.getByRole('combobox', { name: 'Unit', exact: true }).locator('option'), path).toHaveText(['All units', 'Ashford Center', 'Bellmont Center', 'Carrow Center', 'Dunmore Center'])
  }
})

test.describe('a 320 px phone', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('the bell’s notices wrap a long one-word “Other” name inside their panel (log-4, client-b-3)', async ({ page }) => {
    // An "Other" entry named by one 60-letter word, in a notice that opens its record and in one that opens nothing.
    const longName = 'Crosstrainingrotationprogramforallsupportspecialistsxyzabcde'
    const notices: NotificationsDto = {
      notifications: [
        { id: 9201, kind: 'logged', text: `Other: ${longName} was logged for Mortgage Servicing.`, link: '/interventions/IL-1042', createdAt: '2026-10-26T12:00:00.000Z', readAt: null },
        { id: 9202, kind: 'logged', text: `Other: ${longName} was logged for Card Fraud Detection.`, link: null, createdAt: '2026-10-26T12:00:00.000Z', readAt: null },
      ],
      unread: 0,
    }
    await page.route(
      (url) => url.pathname === '/api/notifications',
      (route) => route.fulfill({ json: notices }),
    )
    await signIn(page, 'jordan')
    await page.goto('/app')
    await page.getByRole('button', { name: BELL }).click()
    await expect(noticeLinks(page)).toHaveCount(1)
    // The list is its own scroll box, so a word that did not wrap would scroll it sideways, never the page: it scrolls
    // only up and down, and each notice's text ends inside it.
    const list = page.getByText('Notices', { exact: true }).locator('xpath=following-sibling::ul[1]')
    const items = list.locator(':scope > li')
    await expect(items).toHaveCount(2)
    expect(await list.evaluate((ul) => ul.scrollWidth - ul.clientWidth)).toBeLessThanOrEqual(0)
    for (const item of await items.all()) {
      const past = await item.evaluate((li) => {
        const text = document.createRange()
        text.selectNodeContents(li)
        return text.getBoundingClientRect().right - li.getBoundingClientRect().right
      })
      expect(past).toBeLessThanOrEqual(0)
    }
  })
})
