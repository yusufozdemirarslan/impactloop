// F21: measured journeys. Each key task runs twice, by the screens and through Loopy, at a computer's and a phone's width,
// counting the clicks and keys a person would make, full page loads and seconds, from Home. No model is reached: Loopy
// reads the logging and check-in requests by fixed rules (N1), a correction's reply is the model's reply served in the
// browser (its card made as a model's proposal makes it), and any other question is refused here. The counts go to
// test-results/journeys.json; the run checks only that each journey ends saved, and takes back what it saved. Seconds
// are the browser's own, without a model's wait, not a person's: the ten-tester timing (PRD Section 10) stays a study.
// Run: npm run journeys
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Locator, Page } from '@playwright/test'
import type { CapabilitiesDto, InterventionsDto, MetaDto, PendingActionDto } from '../../shared/api'
import { addDays, formatLongDate } from '../../shared/dates'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, allowed, expect, signIn, test } from '../e2e/fixtures'

const SIZES = { computer: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }
const REPORT = new URL('../../test-results/journeys.json', import.meta.url)
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T

interface Journey {
  task: string
  way: 'screens' | 'Loopy'
  size: string
  clicks: number
  keys: number
  pageLoads: number
  seconds: number
}
// shortcut: a failed journey restarts the worker, so the report then holds only the journeys after it; rerun for all.
const rows: Journey[] = []

/** Counts what a person would do: each click, each key typed, each full page load, and the time from Home to saved. */
function meter(page: Page) {
  const n = { clicks: 0, keys: 0, pageLoads: 0 }
  const load = () => n.pageLoads++
  page.on('load', load)
  const started = Date.now()
  return {
    click: async (target: Locator) => {
      n.clicks++
      await target.click()
    },
    type: async (target: Locator, text: string) => {
      n.keys += text.length
      await target.fill(text)
    },
    /** A drop-down: one click opens it, one picks the option. */
    pick: async (target: Locator, option: string) => {
      n.clicks += 2
      await target.selectOption(option)
    },
    done: (task: string, way: Journey['way'], size: string, over: Partial<Journey> = {}) => {
      page.off('load', load)
      rows.push({ task, way, size, ...n, seconds: Math.round((Date.now() - started) / 100) / 10, ...over })
    },
  }
}

/** Opens Loopy from the launcher, counted, unless it is already open. */
async function openLoopy(page: Page, m: ReturnType<typeof meter>) {
  if (!(await widget(page).isVisible())) await m.click(page.getByRole('button', { name: /^Open Loopy/ }))
  await expect(widget(page)).toBeVisible()
}

/** A correction card as a model's proposal makes it (SM), owned by this browser's session, as Sam (change-back.spec.ts). */
async function modelCard(page: Page, payload: unknown, gate: Record<string, string>) {
  const { createDb } = await import('../../server/db')
  const { Services } = await import('../../server/services')
  const { insertAction } = await import('../../server/agent/pending')
  const { loadAuthUser } = await import('../../server/auth')
  const { config } = await import('../../server/env')
  const { unavailableLlm } = await import('../helpers/fake-llm')
  // express-session's cookie is "s:<id>.<signature>"; a card's owner is the hash of the id (contract section A).
  const cookie = decodeURIComponent((await page.context().cookies()).find((c) => c.name === 'impactloop.sid')!.value)
  const sessionHash = createHash('sha256').update(cookie.slice(2, cookie.lastIndexOf('.'))).digest('hex')
  const db = createDb(E2E_DATABASE_URL)
  try {
    const user = (await loadAuthUser(db, (await db.user.findUniqueOrThrow({ where: { email: ACCOUNT.sam.email } })).id))!
    const made = await insertAction(new Services(db, config(), unavailableLlm()), { user, sessionHash, visit: null }, 'correct', payload, 'model', gate)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return (made.body as { action: PendingActionDto }).action
  } finally {
    await db.$disconnect()
  }
}

/** Serves the model's reply to the next question: the answer that carries the card, as the server sends an action turn. */
async function serveCard(page: Page, words: string, action: PendingActionDto, teamId: string) {
  const answer = { id: 980_000 + rows.length, conversationId: randomUUID(), question: words, answerType: 'general', restatement: null, explanation: 'Check the card: nothing changes until you confirm it.', explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: action.id, kind: action.kind, targetTeams: [teamId], preview: action.preview } }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
}

test.beforeEach(async ({ page }) => {
  // Never a model call: a question no journey serves is refused here.
  allowed.statuses.add('503 /api/ask')
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ status: 503, json: { error: 'No model in this run.', code: 'AI_UNAVAILABLE' } }))
})

test.afterAll(() => {
  mkdirSync(new URL('.', REPORT), { recursive: true })
  writeFileSync(REPORT, JSON.stringify(rows, null, 2))
  for (const r of rows) console.log(`${r.task} · ${r.way} · ${r.size}: ${r.clicks} clicks, ${r.keys} keys, ${r.pageLoads} page loads, ${r.seconds} s`)
})

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`at a ${size}’s width`, () => {
    test.use({ viewport })

    test(`logging an intervention, by the Log form and through Loopy (${size})`, async ({ page }) => {
      await signIn(page, 'sam')
      const { currentDate } = await get<MetaDto>(page, '/api/meta')
      // Each run its own start dates, so no two logs are the same plan (one per team, type, start, focus item and outcome).
      const offset = 20 + (size === 'phone' ? 2 : 0)
      const [byForm, byLoopy] = [addDays(currentDate, offset), addDays(currentDate, offset + 1)]
      const logged: string[] = []
      page.on('response', async (r) => {
        const path = new URL(r.url()).pathname
        if (r.request().method() !== 'POST' || r.status() >= 300 || !(path.endsWith('/confirm') || path === '/api/interventions')) return
        for (const c of ((await r.json().catch(() => ({}))) as { created?: { id: string }[] }).created ?? []) logged.push(c.id)
      })
      try {
        // By the screens: the header's Log intervention, the option, the team, the start date, Save.
        await page.goto('/app')
        let m = meter(page)
        await m.click(page.getByRole('link', { name: 'Log intervention', exact: true }))
        await m.click(page.getByRole('radio', { name: /^Weekly one-on-ones/ }))
        await m.click(page.getByRole('group', { name: 'Team' }).getByRole('button', { name: 'Deposit Account Services' }))
        await page.getByLabel('Start date').fill(byForm)
        await m.click(page.getByRole('button', { name: 'Save intervention' }))
        await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
        // A date typed as its eight digits.
        m.done('Log an intervention', 'screens', size, { keys: 8 })

        // Through Loopy: Log an intervention, one sentence fixed rules read whole, Send, Save.
        await page.goto('/app')
        m = meter(page)
        await openLoopy(page, m)
        await m.click(widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first())
        const spoken = formatLongDate(byLoopy).replace(/^\w+, /, '').replace(/, \d{4}$/, '')
        await m.type(widget(page).getByLabel('Your description', { exact: true }), `Log weekly one-on-ones for Deposit Account Services from ${spoken}.`)
        await m.click(widget(page).getByRole('button', { name: 'Send', exact: true }))
        await m.click(widget(page).getByRole('button', { name: 'Save: Weekly one-on-ones for Deposit Account Services', exact: true }))
        await expect(widget(page).getByText('Intervention logged: Weekly one-on-ones for Deposit Account Services.', { exact: true })).toBeVisible()
        m.done('Log an intervention', 'Loopy', size)
        expect(logged).toHaveLength(2)
      } finally {
        for (const id of logged) await page.request.post('/api/interventions/remove', { data: { ids: [id] } }).catch(() => undefined)
      }
    })

    test(`recording a check-in, on Check-ins and through Loopy (${size})`, async ({ page }) => {
      await signIn(page, 'sam')
      const { starters } = await get<CapabilitiesDto>(page, '/api/ask/capabilities')
      expect(starters.length).toBeGreaterThan(0)

      // By the screens: Check-ins in the main navigation, then the first due check-in's answer.
      await page.goto('/app')
      let m = meter(page)
      await m.click(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Check-ins', exact: true }))
      const group = page.locator('main').getByRole('group', { name: /^Record the check-in due / }).first()
      await m.click(group.getByRole('button', { name: 'Done as planned', exact: true }))
      const undo = page.locator('main').getByRole('button', { name: /^Undo the check-in due / }).first()
      await expect(undo).toBeFocused()
      m.done('Record a check-in', 'screens', size)
      await undo.click()
      await expect(page.getByRole('status').filter({ hasText: /^Undone: Done as planned/ })).toBeVisible()

      // Through Loopy: the starter fixed rules read, the answer, Confirm.
      await page.goto('/app')
      m = meter(page)
      await openLoopy(page, m)
      await m.click(widget(page).getByRole('button', { name: starters[0], exact: true }))
      const answers = widget(page).getByRole('group', { name: /^Record the check-in due / }).last()
      await m.click(answers.getByRole('button', { name: 'Done as planned', exact: true }))
      const card = widget(page).getByRole('group', { name: 'Record this check-in?', exact: true }).last()
      await m.click(card.getByRole('button', { name: /^Confirm: / }))
      await expect(card.getByRole('button', { name: /^Undo: / })).toBeVisible()
      m.done('Record a check-in', 'Loopy', size)
      await card.getByRole('button', { name: /^Undo: / }).click()
      await expect(card.getByRole('button', { name: /^Undo: / })).toHaveCount(0)
    })

    test(`correcting an entry’s owner, on its page and through Loopy (${size})`, async ({ page }) => {
      await signIn(page, 'sam')
      const iv = (await get<InterventionsDto>(page, '/api/interventions')).interventions.find((x) => x.status === 'Active' && x.checkInsOpen && !x.loggedDuringUse && x.type !== 'Other')!
      const other = iv.owner === 'Manager' ? 'Team member' : 'Manager'

      // By the screens: Interventions, the entry, Correct, the owner, Save correction.
      await page.goto('/app')
      let m = meter(page)
      await m.click(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Interventions', exact: true }))
      await m.click(page.locator('main tr', { hasText: iv.id }).getByRole('link', { name: iv.typeLabel, exact: true }))
      await m.click(page.getByRole('button', { name: 'Correct', exact: true }))
      await m.pick(page.getByLabel('Owner'), other)
      await m.click(page.getByRole('button', { name: 'Save correction', exact: true }))
      await expect(page.getByRole('status').filter({ hasText: /^Correction saved\./ })).toBeVisible()
      m.done('Correct an entry', 'screens', size)

      // Through Loopy, which puts it back: one sentence, Ask, Save correction on the model's card.
      const words = `Fix ${iv.id}: it is owned by ${iv.owner === 'Manager' ? 'the manager' : 'a team member'}.`
      const action = await modelCard(page, { interventionIds: [iv.id], changes: { owner: iv.owner }, from: { owner: other } }, { intervention: 'text', team: 'text', owner: 'text' })
      await serveCard(page, words, action, iv.teamId)
      await page.goto('/app')
      m = meter(page)
      await openLoopy(page, m)
      await m.type(widget(page).getByLabel('Your question'), words)
      await m.click(widget(page).getByRole('button', { name: 'Ask', exact: true }))
      const card = widget(page).getByRole('group', { name: 'Save this correction?', exact: true })
      await m.click(card.getByRole('button', { name: /^Save correction: / }))
      await expect(card.locator('p', { hasText: /^Correction saved\./ })).toBeVisible()
      m.done('Correct an entry', 'Loopy', size)
      expect((await get<{ intervention: { owner: string } }>(page, `/api/interventions/${iv.id}`)).intervention.owner).toBe(iv.owner)
    })
  })
}
