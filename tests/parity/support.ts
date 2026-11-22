// Shared setup for the parity suite (playwright.config.ts): the screens it checks, sign-in, waiting for a screen to
// settle, and the three records each screen is compared against: its ARIA snapshot, its interactive-element
// inventory and its axe violations. The records were taken on the untouched app before the Gallup UI redesign
// (tag pre-gallup-ui). A difference means a change in what a screen contains or how it is used: a looks-only change
// that makes one is reverted. A change the owner approved (D62) re-records only the screens it touches, with
// npm run parity:rerecord -- <screen keys>, in its own commit (D63).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import axe from 'axe-core'
import { expect, type Page } from '@playwright/test'
import { DEMO_ACCOUNTS } from '../../server/services/accounts'
import type { CheckInsDto, InterventionDetailDto, PendingActionDto } from '../../shared/api'
import type { Role } from '../../shared/domain'
import { BELL } from '../e2e/fixtures'
import { axeUpdate, fixedViolations, literalSignInDates, newViolations, recording, type Violation } from './records'

/** Records instead of comparing, only in the runs npm run parity:rerecord starts for the screens it names (records.ts). */
export const UPDATE = recording(process.env)
export const DEMO = DEMO_ACCOUNTS[0]
/** Conversations stored in fixtures/ask-conversations.json: a Mortgage Servicing verdict and a declined question. */
export const CONVERSATION = { verdict: 'a87dfcae-74b8-4342-a043-05c64e7f2743', decline: '5019a4c9-dcb8-46c0-b706-3e18fc4f8f00' }

export const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
}

export interface Screen {
  key: string
  role: Role
  path: string
  /** Puts the screen in a state worth recording once it has loaded (a menu open, problems shown). */
  act?: (page: Page) => Promise<void>
  /** Responses the screen is expected to give, such as the not-found page's 404. */
  allow?: string[]
}

const openNotices = async (page: Page) => {
  await page.getByRole('button', { name: BELL }).click()
  await expect(page.getByText('Notices', { exact: true })).toBeVisible()
}
const openUserMenu = async (page: Page) => {
  // The name starts with the initials the button shows ("JE, Jordan Ellery, …", A11Y-03).
  await page.getByRole('button', { name: new RegExp(`${DEMO.name},`) }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}
const showLogProblems = async (page: Page) => {
  await page.getByRole('button', { name: 'Save intervention' }).click()
  await expect(page.getByRole('alert').first()).toBeVisible()
}
/**
 * Opens the Ask widget from its launcher (the compact window on a computer, full screen on a phone, D165) and the verdict
 * conversation from Your conversations, so the record holds an answer and its chart at that size.
 */
const openAsk = async (page: Page) => {
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  const ask = page.getByRole('dialog', { name: 'Loopy', exact: true })
  await ask.locator(`a[href="/ask?c=${CONVERSATION.verdict}"]`).first().click()
  await expect(ask.getByRole('region', { name: 'Conversation', exact: true }).locator('article').first()).toBeVisible()
}

// Loopy's check-in rows and cards (A1, F18), on the manager's first open check-in. The answer is built, as no stored turn
// shows them; the rows and the card come from the server, except a Confirm, which is answered here so no data changes.
const loopy = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const loopyCard = (page: Page) => loopy(page).getByRole('group', { name: 'Record this check-in?', exact: true })
const CARD_CONVERSATION = '00000000-0000-4000-8000-000000000a01'

const askAboutCheckIn = async (page: Page) => {
  const { due } = (await (await page.request.get('/api/check-ins')).json()) as CheckInsDto
  const row = due.find((r) => r.intervention.status !== 'Stopped')!
  const { intervention } = (await (await page.request.get(`/api/interventions/${row.intervention.id}`)).json()) as InterventionDetailDto
  const { id: interventionId, teamId, teamName, typeLabel, status } = row.intervention
  const verdict = { interventionId, teamId, teamName, typeLabel, status, assessment: { ...intervention.assessment, state: 'completion-unknown', stateLabel: 'Completion unknown', label: undefined, confidence: undefined }, charts: [], discussion: null }
  const answer = { id: 900_001, conversationId: CARD_CONVERSATION, question: 'Was this carried out?', answerType: 'completion', verdicts: [verdict], explanation: 'Completion is unknown.', explanationSource: 'rules', restatement: null, clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  const box = loopy(page).getByLabel('Your question')
  await box.fill(answer.question)
  await box.press('Enter')
  await expect(loopy(page).getByRole('group', { name: /^Record the check-in due / }).first()).toBeVisible()
}
/** The group's name comes from useId and its number from the mounts before it, so the record is taken with focus off it. */
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
const tapAnswer = async (page: Page) => {
  await askAboutCheckIn(page)
  const made = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/actions' && r.request().method() === 'POST')
  await loopy(page).getByRole('group', { name: /^Record the check-in due / }).first().getByRole('button', { name: 'Done as planned', exact: true }).click()
  const { action } = (await (await made).json()) as { action: PendingActionDto }
  await expect(loopyCard(page)).toBeVisible()
  await blur(page)
  return action
}
const confirmAnswer = async (page: Page) => {
  const action = await tapAnswer(page)
  await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ json: { action: { ...action, status: 'done', canUndo: true }, message: 'Recorded on time: Done as planned.' } }))
  await loopyCard(page).getByRole('button', { name: /^Confirm: / }).click()
  await expect(loopyCard(page).getByText('Recorded on time: Done as planned.')).toBeVisible()
  await blur(page)
}
const openInertCard = async (page: Page) => {
  const preview = { title: 'Check-in 1 for IL-1050 on Deposit Account Services', question: 'Record this check-in?', form: null, rows: [{ label: 'Answer', before: 'Not recorded', after: 'Done as planned' }], notes: [] }
  const turn = { id: 900_002, conversationId: CARD_CONVERSATION, question: 'Record the check-in', answerType: 'general', explanation: 'Here is a card.', notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: '00000000-0000-4000-8000-000000000a02', kind: 'check-in.record', targetTeams: ['G'], preview, outcome: { status: 'done', message: 'Recorded on time: Done as planned.' } } }
  await page.route((url) => url.pathname === '/api/ask/history', (route) => route.fulfill({ json: { conversationId: CARD_CONVERSATION, turns: [turn], hidden: 0 } }))
  await page.goto(`/ask?c=${CARD_CONVERSATION}`)
  await expect(loopyCard(page)).toBeVisible()
}

/**
 * B3, F17: a log card that fixed rules read (N1, no model) beside the Log form. On a computer, Put these in the form fills
 * the form and the window docks beside it; on a phone the card hands off to Edit in the form. Nothing is saved.
 */
const fillLogBeside = async (page: Page) => {
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  await loopy(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  const box = loopy(page).getByLabel('Your description', { exact: true })
  await box.fill('Deposit Account Services starts workload rebalancing from today, check-ins every four weeks.')
  await box.press('Enter')
  const card = loopy(page).getByRole('group', { name: 'Log this intervention?', exact: true })
  await expect(card).toBeVisible()
  const put = card.getByRole('button', { name: /^Put these in the form: / })
  if (await put.isVisible()) {
    await put.click()
    await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).toBeChecked()
  }
  await blur(page)
}

/** Every screen of every role the demo account holds, as the design review photographs them. */
export const SCREENS: Screen[] = [
  { key: 'hrbp-home', role: 'hrbp', path: '/app' },
  { key: 'hrbp-notices-open', role: 'hrbp', path: '/app', act: openNotices },
  { key: 'hrbp-user-menu-open', role: 'hrbp', path: '/app', act: openUserMenu },
  // Ask is the Ask widget (D165): /ask and its links open it over Home, expanded (full screen on a phone); the launcher
  // opens it compact.
  { key: 'hrbp-ask', role: 'hrbp', path: '/ask' },
  { key: 'hrbp-ask-verdict', role: 'hrbp', path: `/ask?c=${CONVERSATION.verdict}` },
  { key: 'hrbp-ask-decline', role: 'hrbp', path: `/ask?c=${CONVERSATION.decline}` },
  { key: 'hrbp-ask-compact', role: 'hrbp', path: '/app', act: openAsk },
  { key: 'hrbp-interventions', role: 'hrbp', path: '/interventions' },
  { key: 'hrbp-interventions-improvements', role: 'hrbp', path: '/interventions?result=Meaningful%20improvement' },
  { key: 'hrbp-intervention-IL-1042', role: 'hrbp', path: '/interventions/IL-1042' },
  { key: 'hrbp-intervention-IL-1051', role: 'hrbp', path: '/interventions/IL-1051' },
  { key: 'hrbp-intervention-IL-1077', role: 'hrbp', path: '/interventions/IL-1077' },
  { key: 'hrbp-log', role: 'hrbp', path: '/log' },
  { key: 'hrbp-log-problems', role: 'hrbp', path: '/log', act: showLogProblems },
  { key: 'hrbp-check-ins', role: 'hrbp', path: '/check-ins' },
  { key: 'hrbp-teams', role: 'hrbp', path: '/teams' },
  { key: 'hrbp-team-C', role: 'hrbp', path: '/teams/C' },
  { key: 'hrbp-team-K', role: 'hrbp', path: '/teams/K' },
  { key: 'hrbp-playbook', role: 'hrbp', path: '/playbook' },
  { key: 'hrbp-summary', role: 'hrbp', path: '/summary' },
  { key: 'hrbp-library', role: 'hrbp', path: '/library' },
  { key: 'hrbp-menu', role: 'hrbp', path: '/menu' },
  { key: 'hrbp-not-found', role: 'hrbp', path: '/nope', allow: ['404 /nope'] },
  { key: 'hrbp-not-available', role: 'hrbp', path: '/review', allow: ['403 /review'] },
  { key: 'manager-home', role: 'manager', path: '/app' },
  { key: 'manager-ask', role: 'manager', path: '/ask' },
  { key: 'manager-ask-rows', role: 'manager', path: '/app', act: askAboutCheckIn },
  { key: 'manager-ask-card', role: 'manager', path: '/app', act: async (page) => void (await tapAnswer(page)) },
  { key: 'manager-ask-receipt', role: 'manager', path: '/app', act: confirmAnswer },
  { key: 'manager-ask-inert', role: 'manager', path: '/app', act: openInertCard },
  { key: 'manager-interventions', role: 'manager', path: '/interventions' },
  { key: 'manager-intervention-IL-1050', role: 'manager', path: '/interventions/IL-1050' },
  { key: 'manager-log', role: 'manager', path: '/log' },
  { key: 'manager-log-beside', role: 'manager', path: '/log', act: fillLogBeside },
  { key: 'manager-check-ins', role: 'manager', path: '/check-ins' },
  { key: 'manager-teams', role: 'manager', path: '/teams' },
  { key: 'manager-team-G', role: 'manager', path: '/teams/G' },
  { key: 'manager-playbook', role: 'manager', path: '/playbook' },
  { key: 'manager-library', role: 'manager', path: '/library' },
  { key: 'leader-home', role: 'leader', path: '/app' },
  { key: 'leader-summary', role: 'leader', path: '/summary' },
  { key: 'leader-library', role: 'leader', path: '/library' },
  { key: 'reviewer-review', role: 'reviewer', path: '/review' },
  { key: 'reviewer-data-guide', role: 'reviewer', path: '/data-guide' },
  { key: 'reviewer-playbook', role: 'reviewer', path: '/playbook' },
  { key: 'reviewer-library', role: 'reviewer', path: '/library' },
  { key: 'admin-admin', role: 'admin', path: '/admin' },
  { key: 'admin-library', role: 'admin', path: '/library' },
  { key: 'admin-menu', role: 'admin', path: '/menu' },
]

/**
 * Signs in as the demo account through the API. notice.spec.ts accepts the data-use notice first; a run of a single
 * project accepts it here instead (only while it is pending, since each acceptance is written to the audit trail).
 */
export async function signIn(page: Page, role?: Role) {
  const res = await page.request.post('/api/auth/login', { data: { email: DEMO.email, password: DEMO.password } })
  expect(res.status(), 'sign-in').toBe(200)
  const { user } = (await res.json()) as { user: { noticeAccepted: boolean } }
  if (!user.noticeAccepted) expect((await page.request.post('/api/auth/accept-notice')).status(), 'accept notice').toBe(200)
  if (role) await useRole(page, role)
}

export async function useRole(page: Page, role: Role) {
  const res = await page.request.post('/api/auth/role', { data: { role } })
  expect(res.status(), `switch to ${role}`).toBe(200)
}

/** Waits for the network, the fonts and every visible loading state to finish. */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await expect(page.locator('[role="status"]').filter({ hasText: /^Loading/, visible: true })).toHaveCount(0)
}

/**
 * Stops motion, and sets text in the case it is written in: the records describe content and controls, so letter
 * case set by CSS (a looks-only choice) is not part of them.
 */
export async function freeze(page: Page) {
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; text-transform: none !important; }' })
}

const BASELINE = new URL('./baseline/', import.meta.url)
const file = (kind: string, name: string) => new URL(`${kind}/${name}`, BASELINE)
const write = (url: URL, text: string) => {
  mkdirSync(dirname(fileURLToPath(url)), { recursive: true })
  writeFileSync(url, text)
}
export const baseline = {
  exists: (kind: string, name: string) => existsSync(file(kind, name)),
  read: (kind: string, name: string) => readFileSync(file(kind, name), 'utf8'),
  write: (kind: string, name: string, text: string) => write(file(kind, name), text),
}

/** Interactive elements, in document order, that are rendered at this size (screen-reader-only ones included). */
const INTERACTIVE = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary', 'iframe', '[tabindex]', '[contenteditable="true"]',
  ...['button', 'link', 'tab', 'checkbox', 'radio', 'switch', 'menuitem', 'option', 'combobox', 'slider', 'spinbutton', 'textbox', 'searchbox', 'treeitem'].map((r) => `[role="${r}"]`),
].join(', ')

export interface Control {
  tag: string
  role: string
  name: string
  attributes: Record<string, string>
  value?: string
  checked?: boolean
  options?: string[]
}

/** The inventory: role, accessible name (computed by axe-core), state and identifying attributes of each control. */
export async function inventory(page: Page): Promise<Control[]> {
  await page.evaluate(axe.source)
  return page.evaluate((selector) => {
    // The two axe-core functions used here; its type definitions leave out aria.getRole.
    const ax = (window as unknown as { axe: { setup(root: Node): void; teardown(): void; commons: { aria: { getRole(el: Element): string | null }; text: { accessibleText(el: Element): string } } } }).axe
    ax.setup(document)
    try {
      const kept = ['id', 'href', 'type', 'name', 'required', 'disabled', 'tabindex', 'role', 'for', 'download', 'target', 'title', 'aria-label', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-expanded', 'aria-selected', 'aria-current', 'aria-pressed', 'aria-checked', 'aria-disabled', 'aria-required', 'aria-invalid', 'aria-haspopup', 'aria-hidden']
      return [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((el) => el.checkVisibility({ checkVisibilityCSS: true }))
        .map((el) => {
          const attributes: Record<string, string> = {}
          for (const a of el.attributes) if (kept.includes(a.name) || a.name.startsWith('data-')) attributes[a.name] = a.value
          if (el.closest('[aria-hidden="true"]')) attributes['(inside aria-hidden)'] = 'true'
          // Under a view that covers the page (the expanded Ask widget, D165), the page's controls are inert: out of reach.
          if (el.closest('[inert]')) attributes['(inside inert)'] = 'true'
          const control: Control = { tag: el.tagName.toLowerCase(), role: ax.commons.aria.getRole(el) ?? '', name: ax.commons.text.accessibleText(el).trim(), attributes }
          if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) control.value = el.value
          if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) control.checked = el.checked
          if (el instanceof HTMLSelectElement) control.options = [...el.options].map((o) => `${o.value} = ${o.label}`)
          return control
        })
    } finally {
      ax.teardown()
    }
  }, INTERACTIVE)
}

/** axe violations for WCAG 2.0, 2.1 and 2.2 A and AA, one entry per rule. */
export async function axeViolations(page: Page): Promise<Violation[]> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return results.violations
    .map((v) => ({ id: v.id, impact: v.impact ?? '', nodes: v.nodes.length, targets: v.nodes.map((n) => n.target.join(' ')) }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

const SIGN_IN_DATE = `Administration's "Last sign-in" date is literal in this record, so it fails from the next day: restore the pattern the committed record uses (design-review/BASELINE.md)`

/**
 * Records (a re-record run, UPDATE) or checks one screen: its whole-page ARIA snapshot must match exactly (deep-equal:
 * any control or text added, removed, renamed or moved fails), its inventory must be identical, and axe must find as many
 * failing elements per rule as its record: more is a regression, and fewer means the record must come down with the
 * fix (a ratchet, ENG-19). A re-record never raises an axe count: a screen with a rule worse than its record keeps that
 * record and fails (D63). Either way, a record holding a real-clock sign-in date fails.
 */
export async function checkScreen(page: Page, name: string) {
  await freeze(page)
  const controls = await inventory(page)
  const violations = await axeViolations(page)
  if (UPDATE) {
    const recorded = `${await page.locator('body').ariaSnapshot()}\n`
    baseline.write('aria', `${name}.yml`, recorded)
    baseline.write('inventory', `${name}.json`, `${JSON.stringify(controls, null, 1)}\n`)
    const axeRecord = axeUpdate(violations, baseline.exists('axe', `${name}.json`) ? (JSON.parse(baseline.read('axe', `${name}.json`)) as Violation[]) : undefined)
    if (axeRecord.write) baseline.write('axe', `${name}.json`, `${JSON.stringify(axeRecord.write, null, 1)}\n`)
    expect.soft(axeRecord.worse, `${name}: axe violations beyond its record, which a re-record never raises (D63): fix them, then re-record`).toEqual([])
    expect(literalSignInDates(recorded), `${name}: ${SIGN_IN_DATE}`).toEqual([])
    return
  }
  const aria = baseline.read('aria', `${name}.yml`)
  expect.soft(literalSignInDates(aria), `${name}: ${SIGN_IN_DATE}`).toEqual([])
  await expect.soft(page.locator('body'), `${name}: ARIA snapshot`).toMatchAriaSnapshot(`- /children: deep-equal\n${aria}`)
  expect.soft(controls, `${name}: interactive elements`).toEqual(JSON.parse(baseline.read('inventory', `${name}.json`)) as Control[])
  const recorded = JSON.parse(baseline.read('axe', `${name}.json`)) as Violation[]
  expect.soft(newViolations(violations, recorded), `${name}: axe violations beyond the baseline`).toEqual([])
  expect.soft(fixedViolations(violations, recorded), `${name}: fewer axe violations than its record, so lower the record with the fix: npm run parity:rerecord -- ${name}`).toEqual([])
}
