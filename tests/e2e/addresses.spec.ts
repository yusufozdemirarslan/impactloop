// Addresses (UX-07): filters, tabs and searches live in the address, so Back, a reload and a shared link keep them, and
// a default leaves the address plain. Ask's address names the open conversation: Back steps between conversations, a
// new tab or another browser opens the one its link names, and someone else following that link sees nothing of it. Back returns to where the reader was on a page, a link opens the next page at its top, and a filter or
// tab keeps the reader's place. Nothing here asks the model: Ask shows stored answers.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'
import { storeAnswer } from './helpers'

const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Team C?'
const DECLINED = 'Tell me a joke about bankers.'

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true })
const conversation = (page: Page) => page.getByRole('region', { name: 'Conversation', exact: true })
const yours = (page: Page) => page.getByRole('region', { name: 'Your conversations' })
/** The address's query, as an object. */
const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)
const scrollY = (page: Page) => page.evaluate(() => window.scrollY)
/** Two frames, so whatever a page scrolls once it has drawn (Ask's reopened conversation) has happened. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

/** Chooses a tab, checks the address it gives and that a reload keeps it, then chooses the first tab, which leaves the address plain. */
async function tabKeeps(page: Page, path: string, list: string, tab: string | RegExp, param: Record<string, string>) {
  await page.goto(path)
  const tabs = page.getByRole('tablist', { name: list })
  await tabs.getByRole('tab', { name: tab }).click()
  await expect.poll(() => query(page), path).toEqual(param)
  await page.reload()
  await expect(tabs.getByRole('tab', { name: tab }), path).toHaveAttribute('aria-selected', 'true')
  await tabs.getByRole('tab').first().click()
  await expect.poll(() => query(page), path).toEqual({})
}

test('Team results keeps its function filter and team search through opening a team, Back and a reload', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/teams')
  const fn = page.getByLabel('Function')
  const search = page.getByLabel('Team', { exact: true })
  await fn.selectOption('Card disputes and fraud')
  await search.fill('Team D')
  await expect.poll(() => query(page)).toEqual({ fn: 'Card disputes and fraud', team: 'Team D' })
  const cards = page.locator('main a[href^="/teams/"]')
  await expect(cards).toHaveCount(1)
  await cards.click()
  await expect(page).toHaveURL(/\/teams\/D$/)
  await page.goBack()
  await expect(fn).toHaveValue('Card disputes and fraud')
  await expect(search).toHaveValue('Team D')
  await expect(cards).toHaveCount(1)
  await page.reload()
  await expect(fn).toHaveValue('Card disputes and fraud')
  await expect(search).toHaveValue('Team D')
  // Show all teams clears every filter, and the defaults leave the address plain.
  await search.fill('Team XYZ')
  await page.getByRole('button', { name: 'Show all teams' }).click()
  await expect(page).toHaveURL(/\/teams$/)
  await expect(fn).toHaveValue('all')
  await expect(search).toHaveValue('')
})

test('Playbook keeps its function and intended outcome through a type’s interventions and Back', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/playbook')
  const disputes = page.getByRole('tab', { name: 'Card disputes and fraud' })
  await disputes.click()
  const outcome = page.getByLabel('Intended outcome')
  // The value the option holds, as the choice returns it.
  const [chosen] = await outcome.selectOption({ index: 1 })
  await expect.poll(() => query(page)).toEqual({ fn: 'Card disputes and fraud', outcome: chosen })
  await page.getByRole('link', { name: /^View interventions: / }).first().click()
  await expect(page).toHaveURL(/\/interventions\?type=/)
  await page.goBack()
  await expect(disputes).toHaveAttribute('aria-selected', 'true')
  await expect(outcome).toHaveValue(chosen)
  await page.getByRole('tab', { name: 'Customer service' }).click()
  await outcome.selectOption('all')
  await expect(page).toHaveURL(/\/playbook$/)
})

test('a chosen tab survives a reload on the Library, Team results’ trends and an intervention’s chart', async ({ page }) => {
  await signIn(page, 'jordan')
  await tabKeeps(page, '/library', 'Library sections', 'Measures and methods', { tab: 'measures' })
  await tabKeeps(page, '/teams/C', 'Trend period', 'Weekly operations', { period: 'week' })
  await page.goto('/interventions/IL-1042')
  const measures = page.getByRole('tablist', { name: 'Headline measure' }).getByRole('tab')
  await expect(measures).toHaveCount(2)
  const second = (await measures.nth(1).innerText()).trim()
  await measures.nth(1).click()
  await expect.poll(() => Object.keys(query(page))).toEqual(['measure'])
  const measure = query(page).measure
  await page.reload()
  await expect(page.getByRole('tablist', { name: 'Headline measure' }).getByRole('tab', { name: second, exact: true })).toHaveAttribute('aria-selected', 'true')
  expect(query(page)).toEqual({ measure })
})

test('a value a screen does not offer reads as its default and leaves the address, so a filter chosen later joins nothing stale (B24)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions?view=bogus&result=Nope&type=Nothing&unit=Mars&team=')
  await expect(page.getByRole('tab', { name: /^All/ })).toHaveAttribute('aria-selected', 'true')
  const select = (name: string) => page.getByRole('combobox', { name, exact: true })
  await expect(select('Result')).toHaveValue('all')
  await expect(select('Intervention type')).toHaveValue('all')
  await expect(select('Unit')).toHaveValue('all')
  await expect.poll(() => query(page)).toEqual({})
  // A filter chosen next is all the address names.
  await select('Result').selectOption('Meaningful improvement')
  await expect.poll(() => query(page)).toEqual({ result: 'Meaningful improvement' })
  // A value the screen offers stays beside one it does not.
  await page.goto('/interventions?view=attention&result=Nope')
  await expect.poll(() => query(page)).toEqual({ view: 'attention' })
  // Tabs and selects kept by the other screens' choices follow the same rule.
  for (const [path, kept] of [
    ['/library?tab=bogus', {}],
    ['/teams?unit=Mars&fn=Nope&team=Team+C', { team: 'Team C' }],
    ['/playbook?fn=Nope&outcome=nothing', {}],
    ['/teams/C?period=year', {}],
  ] as const) {
    await page.goto(path)
    await expect.poll(() => query(page), path).toEqual(kept)
  }
})

/**
 * Chooses `option` in the select named `name` as a reader does, and reads in the same turn of the browser what the select
 * shows, the address, and whether the page still holds as many of `listed` as before: the router draws the address the
 * choice wrote a moment later, in a transition, so until then the screen lists what it did before the choice.
 */
const chooseNow = (page: Page, name: string, option: string, listed: string) =>
  page.getByRole('combobox', { name, exact: true }).evaluate(
    (select: HTMLSelectElement, { option, listed }) => {
      const before = document.querySelectorAll(listed).length
      select.value = option
      select.dispatchEvent(new Event('change', { bubbles: true }))
      return { shown: select.value, query: Object.fromEntries(new URLSearchParams(location.search)), undrawn: document.querySelectorAll(listed).length === before }
    },
    { option, listed },
  )

test('a select kept in the address shows the value chosen at once, before the router draws the address, and a link or Back still wins (N2)', async ({ page }) => {
  await signIn(page, 'jordan')
  // The Playbook's results for the chosen outcome wait until the test lets them through.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === '/api/playbook' && url.searchParams.get('outcome') === 'turnover',
    async (route) => {
      await held
      await route.continue()
    },
  )
  // Interventions reads its own address; Team results and the Playbook read theirs through useUrlChoice.
  for (const [path, name, option, key, listed] of [
    ['/interventions', 'Intervention type', 'Coaching', 'type', 'main tbody tr'],
    ['/teams', 'Function', 'Card disputes and fraud', 'fn', 'main a[href^="/teams/"]'],
    ['/playbook', 'Intended outcome', 'turnover', 'outcome', 'main [aria-busy="true"]'],
  ] as const) {
    await page.goto(path)
    const select = page.getByRole('combobox', { name, exact: true })
    await expect(select, path).toHaveValue('all')
    // The address holds the choice and the screen has not drawn it yet, but the select already shows it.
    expect(await chooseNow(page, name, option, listed), path).toEqual({ shown: option, query: { [key]: option }, undrawn: true })
    await expect(select, path).toHaveValue(option)
  }
  // Drawn, the Playbook loads the chosen outcome's results, and the select keeps the choice meanwhile.
  const results = page.getByRole('tabpanel', { name: 'Customer service' })
  await expect(results).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('combobox', { name: 'Intended outcome', exact: true })).toHaveValue('turnover')
  release()
  await expect(results).not.toHaveAttribute('aria-busy')

  const type = page.getByRole('combobox', { name: 'Intervention type', exact: true })
  // A link that changes the address while a choice waits to be drawn wins: the main navigation's Interventions, followed in
  // the same turn as the choice.
  await page.goto('/interventions?type=Coaching')
  await expect(type).toHaveValue('Coaching')
  await type.evaluate((select: HTMLSelectElement) => {
    select.value = 'Weekly one-on-ones'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    document.querySelector<HTMLAnchorElement>('nav[aria-label="Main"] a[href="/interventions"]')!.click()
  })
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(type).toHaveValue('all')
  // So does Back, pressed in the same turn as a choice, to an address whose type reads as the one shown before it.
  await page.goto('/interventions?result=Meaningful%20improvement')
  await nav(page, 'Interventions').click()
  await expect(page).toHaveURL(/\/interventions$/)
  await type.evaluate((select: HTMLSelectElement) => {
    select.value = 'Coaching'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    history.back()
  })
  await expect(page).toHaveURL(/\/interventions\?result=Meaningful(\+|%20)improvement$/)
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
  await expect(type).toHaveValue('all')
})

test('a chosen tab survives a reload on the review queue and the Data guide', async ({ page }) => {
  await signIn(page, 'morgan')
  await tabKeeps(page, '/review', 'Review sections', /^Risk register/, { tab: 'risks' })
  await tabKeeps(page, '/data-guide', 'Data guide sections', 'Planted stories', { section: 'stories' })
})

test('Ask’s address names the open conversation: Back returns to the one before, and a new tab or another browser opens the one a link names', async ({ page, browser }) => {
  const first = await storeAnswer('jordan', QUESTION)
  const second = await storeAnswer('jordan', DECLINED)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${first}`)
  const newest = conversation(page).locator('article').last()
  await expect(newest.getByText(QUESTION, { exact: true })).toBeVisible()
  // The address keeps the conversation it opened.
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${first}$`))
  // Each listed conversation is a link to its own address; the open one is the current page.
  const firstLink = yours(page).getByRole('link', { name: `${QUESTION} 1 question`, exact: true }).first()
  const secondLink = yours(page).getByRole('link', { name: `${DECLINED} 1 question`, exact: true }).first()
  await expect(firstLink).toHaveAttribute('href', `/ask?c=${first}`)
  await expect(firstLink).toHaveAttribute('aria-current', 'page')
  await expect(secondLink).toHaveAttribute('href', `/ask?c=${second}`)
  await expect(secondLink).not.toHaveAttribute('aria-current')

  await secondLink.click()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${second}$`))
  await expect(newest.getByText(DECLINED, { exact: true })).toBeVisible()
  await expect(secondLink).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${first}$`))
  await expect(newest.getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(conversation(page).getByText(DECLINED, { exact: true })).toHaveCount(0)
  await page.goForward()
  await expect(newest.getByText(DECLINED, { exact: true })).toBeVisible()

  // A new tab opens the conversation its link names, not the one this browser remembers (the second, open here).
  const tab = await page.context().newPage()
  await tab.goto(`/ask?c=${first}`)
  await expect(conversation(tab).locator('article').last().getByText(QUESTION, { exact: true })).toBeVisible()
  await tab.close()

  // New conversation is an address of its own: Back returns to the conversation before it, Forward and a reload keep it empty.
  await page.getByRole('button', { name: 'New conversation' }).click()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await expect(page).toHaveURL(/\/ask$/)
  await page.goBack()
  await expect(newest.getByText(DECLINED, { exact: true })).toBeVisible()
  await page.goForward()
  await expect(page).toHaveURL(/\/ask$/)
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Ask about your interventions' })).toBeVisible()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await expect(page).toHaveURL(/\/ask$/)

  // Another browser, signed in afresh with nothing remembered, opens the same conversation from its address.
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  try {
    const fresh = await other.newPage()
    await signIn(fresh, 'jordan')
    await fresh.goto(`/ask?c=${second}`)
    await expect(conversation(fresh).locator('article').last().getByText(DECLINED, { exact: true })).toBeVisible()
    await expect(fresh).toHaveURL(new RegExp(`/ask\\?c=${second}$`))

    // Someone else following the same link sees nothing of it: the server's history holds only the viewer's own turns.
    // No suggestion holds this question, so any sign of it could only come from the conversation.
    await fresh.getByRole('button', { name: /,\s/ }).first().click()
    await fresh.getByRole('button', { name: 'Sign out' }).click()
    await fresh.waitForURL(/\/login/)
    await signIn(fresh, 'sam')
    const history = fresh.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/history')
    await fresh.goto(`/ask?c=${second}`)
    expect(await (await history).json()).toMatchObject({ conversationId: second, turns: [], hidden: 0 })
    await expect(fresh.getByRole('heading', { level: 1, name: 'Ask about your interventions' })).toBeVisible()
    await expect(conversation(fresh).locator('article')).toHaveCount(0)
    await expect(fresh.getByText(DECLINED, { exact: true })).toHaveCount(0)
    await expect(fresh.getByText('Answers your current role cannot see are not shown here.')).toHaveCount(0)
  } finally {
    await other.close()
  }
})

test('a page change to Ask keeps the view at its focused title, even with a conversation to reopen', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  // A full page load reopens the conversation at its newest turn, next to the question box.
  await page.goto(`/ask?c=${id}`)
  await expect(conversation(page).locator('article').last().getByText(QUESTION, { exact: true })).toBeVisible()
  await frames(page)
  await expect(page.getByLabel('Your question')).toBeInViewport()
  expect(await scrollY(page)).toBeGreaterThan(0)

  await nav(page, 'Home').click()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await nav(page, 'Ask').click()
  const title = page.getByRole('heading', { level: 1, name: 'Ask about your interventions' })
  await expect(title).toBeFocused()
  // Ask names the conversation it reopened, and the view stays at the title that holds focus (A11Y-01).
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${id}$`))
  await expect(conversation(page).locator('article').last().getByText(QUESTION, { exact: true })).toBeVisible()
  await frames(page)
  await expect(title).toBeFocused()
  await expect(title).toBeInViewport()
  expect(await scrollY(page)).toBe(0)
})

test('an answer that arrives once Ask has closed leaves the open page’s address alone, and Ask reopens its conversation next time', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  const other = await storeAnswer('jordan', DECLINED)
  await signIn(page, 'jordan')
  // The stored turn comes back as the answer to the same question once the test lets it go, so nothing asks the model.
  const reply = (await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()).turns[0]
  const held: (() => void)[] = []
  await page.route('**/api/ask', async (route) => {
    await new Promise<void>((resolve) => held.push(resolve))
    await route.fulfill({ json: reply })
  })
  /** Asks the question and, while the answer is on its way, leaves Ask for Home. */
  const askThenLeave = async () => {
    await page.getByLabel('Your question').fill(QUESTION)
    await page.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Checking the data…' })).toBeVisible()
    await nav(page, 'Home').click()
    await expect(page).toHaveURL(/\/app$/)
  }
  /** Lets the answer held back reach the browser. */
  const arrives = async () => {
    await expect.poll(() => held.length).toBe(1)
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask')
    held.shift()!()
    await answered
    await frames(page)
  }

  // A new conversation's first answer: Home keeps its address, and Ask reopens that conversation.
  await page.goto('/ask')
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await askThenLeave()
  await arrives()
  await expect(page).toHaveURL(/\/app$/)
  await nav(page, 'Ask').click()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${id}$`))
  await expect(conversation(page).locator('article').last().getByText(QUESTION, { exact: true })).toBeVisible()

  // A conversation opened on Ask meanwhile stays the one Ask reopens.
  await page.getByRole('button', { name: 'New conversation' }).click()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await askThenLeave()
  await nav(page, 'Ask').click()
  await yours(page).getByRole('link', { name: `${DECLINED} 1 question`, exact: true }).first().click()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${other}$`))
  await arrives()
  await nav(page, 'Home').click()
  await nav(page, 'Ask').click()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${other}$`))
  await expect(conversation(page).locator('article').last().getByText(DECLINED, { exact: true })).toBeVisible()
})

test('a team search typed just before following a link reaches the address, so Back returns to the list with it', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  const search = page.getByLabel('Team', { exact: true })
  await search.fill('Team C')
  // Followed at once, well inside the 300 ms the address waits for typing to pause (UX-16).
  await page.locator('main tbody a[href^="/interventions/IL-"]').first().click()
  await expect(page).toHaveURL(/\/interventions\/IL-\d+$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/interventions\?team=Team(\+|%20)C$/)
  await expect(search).toHaveValue('Team C')
})

test('Back returns to where the reader was on a page, a link opens the next page at its top, and a tab keeps the place', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  const link = page.locator('main tbody a[href^="/interventions/IL-"]').nth(40)
  await link.scrollIntoViewIfNeeded()
  const was = await scrollY(page)
  expect(was).toBeGreaterThan(500)
  await link.click()
  await expect(page).toHaveURL(/\/interventions\/IL-\d+$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  expect(await scrollY(page)).toBe(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Logged interventions' })).toBeFocused()
  // Within a pixel: Firefox reads fractional scroll positions.
  await expect.poll(async () => Math.abs((await scrollY(page)) - was)).toBeLessThanOrEqual(1)

  // A page's own address change (here a tab) keeps the reader where they are.
  await page.goto('/teams/C')
  const trends = page.getByRole('tablist', { name: 'Trend period' })
  await trends.scrollIntoViewIfNeeded()
  const at = await scrollY(page)
  expect(at).toBeGreaterThan(0)
  await trends.getByRole('tab', { name: 'Weekly operations' }).click()
  await expect.poll(() => query(page)).toEqual({ period: 'week' })
  expect(await scrollY(page)).toBe(at)
})
