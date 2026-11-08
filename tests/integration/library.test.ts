// Reference library (FR-20, Section 9 "Gallup content"): Gallup's Q00-to-Q12 wording and discussion
// questions unaltered and attributed, the two review questions, ImpactLoop's own labeled entries, menu
// descriptions, reading for every role, and edits by administrators only, never to Gallup text.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EMAIL, startApp, type Client } from '../helpers/app'

interface GallupItem {
  id: string
  name: string
  level: string
  foundation: boolean
  wording: string
  discussion: string[]
}
const gallup = JSON.parse(readFileSync('data/reference/gallup.json', 'utf8')) as { source: string; notice: string; reviewQuestions: string[]; items: GallupItem[] }
const library = JSON.parse(readFileSync('data/reference/library.json', 'utf8')) as { id: string; category: string; title: string; body: string; source: string }[]
const menu = JSON.parse(readFileSync('data/reference/menu.json', 'utf8')) as { type: string; description: string; definitionOfDone: string; focusItem: string; outcome: string }[]

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let admin: Client

beforeAll(async () => {
  app = await startApp()
  hrbp = await app.as(EMAIL.hrbp)
  admin = await app.as(EMAIL.admin)
})
afterAll(async () => app?.close())

const read = async (c: Client = hrbp) => {
  const r = await c.get('/api/library')
  expect(r.status).toBe(200)
  return r.json
}

describe('FR-20 reference library', () => {
  it('holds all 13 Gallup items with wording and discussion questions identical to the published text', async () => {
    const lib = await read()
    expect(lib.items).toHaveLength(13)
    expect(lib.items.map((i: any) => i.id)).toEqual(['Q00', 'Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10', 'Q11', 'Q12'])
    for (const g of gallup.items) {
      const got = lib.items.find((i: any) => i.id === g.id)
      expect(got.wording, g.id).toBe(g.wording)
      expect(got.discussion, g.id).toEqual(g.discussion)
      expect(got.name, g.id).toBe(g.name)
      expect(got.level, g.id).toBe(g.level)
      expect(got.foundation, g.id).toBe(g.foundation)
    }
    // Item wording the PRD appendix fixes.
    const byId = Object.fromEntries(lib.items.map((i: any) => [i.id, i]))
    expect(byId.Q00.wording).toBe('How satisfied are you with your company as a place to work?')
    expect(byId.Q05.wording).toBe('My supervisor, or someone at work, seems to care about me as a person.')
    expect(byId.Q09.wording).toBe('My associates or fellow employees are committed to doing quality work.')
    expect(byId.Q12.wording).toBe('This last year, I have had opportunities at work to learn and grow.')
    // Every Q01 to Q12 item has its discussion paragraphs, at least the three verdicts show.
    for (const i of lib.items.filter((x: any) => x.id !== 'Q00')) expect(i.discussion.length, i.id).toBeGreaterThanOrEqual(3)
  })

  it('attributes Gallup content with its copyright and trademark notice and gives the two review questions', async () => {
    const lib = await read()
    expect(lib.gallupNotice).toBe(gallup.notice)
    expect(lib.gallupNotice).toMatch(/©/)
    expect(lib.gallupNotice).toMatch(/Gallup/)
    expect(lib.gallupNotice).toMatch(/®/)
    expect(lib.gallupNotice).toMatch(/engagement score is an ImpactLoop measure/i)
    expect(lib.gallupSource).toBe(gallup.source)
    expect(lib.reviewQuestions).toEqual(['Did we complete the actions we said we would?', 'Did completing them make a difference?'])
    expect(lib.reviewQuestions).toEqual(gallup.reviewQuestions)
  })

  it('labels ImpactLoop’s own explanations and method notes with their source, and lists the menu descriptions', async () => {
    const lib = await read()
    expect(lib.entries.map((e: any) => e.id)).toEqual(library.map((e) => e.id))
    for (const e of library) expect(lib.entries.find((x: any) => x.id === e.id), e.id).toMatchObject({ category: e.category, title: e.title, body: e.body, source: e.source })
    for (const e of lib.entries) {
      expect(e.source, e.id).toMatch(/^ImpactLoop\b/)
      expect(e.source, e.id).not.toMatch(/Gallup/)
    }
    const categories = new Set(lib.entries.map((e: any) => e.category))
    expect(categories.has('Measure')).toBe(true)
    expect(categories.has('Method')).toBe(true)
    // ImpactLoop's own explanations of the items (FR-20): one entry per item level, covering Q00 to Q12.
    const itemText = lib.entries.filter((e: any) => e.category === 'Item').map((e: any) => `${e.title} ${e.body}`).join(' ')
    for (const level of ['Overall satisfaction', 'Basic needs', 'Individual', 'Teamwork', 'Growth', 'Focus item']) expect(itemText, level).toContain(level)
    for (const id of ['Q00', 'Q01', 'Q02', 'Q03', 'Q06', 'Q07', 'Q10', 'Q11', 'Q12']) expect(itemText, id).toContain(id)
    expect(lib.entries.find((e: any) => e.title === 'Engagement score').body).toMatch(/ImpactLoop/)

    // Menu descriptions with each option's definition of done, focus item and intended outcome (FR-01 table).
    expect(lib.menu.map((m: any) => m.type)).toEqual(menu.map((m) => m.type))
    for (const m of menu) expect(lib.menu.find((x: any) => x.type === m.type), m.type).toMatchObject({ description: m.description, definitionOfDone: m.definitionOfDone, focusItem: m.focusItem, outcome: m.outcome })
    const pairs = Object.fromEntries(lib.menu.map((m: any) => [m.type, `${m.focusItem} ${m.outcome}`]))
    expect(pairs).toEqual({
      'Weekly one-on-ones': 'Q05 turnover',
      'Recognition routine': 'Q04 productivity',
      Coaching: 'Q06 csat',
      'Workload rebalancing': 'Q03 turnover',
      'Work-schedule redesign': 'Q02 absenteeism',
    })
  })

  it('can be read by every role', async () => {
    const reference = await read()
    for (const email of Object.values(EMAIL)) {
      const lib = await read(await app.as(email))
      expect(lib.items, email).toEqual(reference.items)
      expect(lib.gallupNotice, email).toBe(reference.gallupNotice)
      expect(lib.reviewQuestions, email).toEqual(reference.reviewQuestions)
      expect(lib.entries.map((e: any) => e.id), email).toEqual(reference.entries.map((e: any) => e.id))
    }
    expect((await app.client().get('/api/library')).status).toBe(401)
  })

  it('lets the administrator edit an ImpactLoop entry’s title or body, and no other role', async () => {
    const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
    const before = await revision()
    const title = await admin.patch('/api/library/L-01', { title: 'Engagement score (ImpactLoop measure)' })
    expect(title.status).toBe(200)
    // Ask's stored answers quote entries and are keyed by the revision, so an edit moves it (audit 6).
    expect(await revision()).toBeGreaterThan(before)
    expect(title.json).toMatchObject({ id: 'L-01', title: 'Engagement score (ImpactLoop measure)', source: 'ImpactLoop explanation' })
    const body = 'Voluntary leavers per person-year of average headcount, annualized and shown as a percentage.'
    expect((await admin.patch('/api/library/L-02', { body })).status).toBe(200)
    let lib = await read()
    expect(lib.entries.find((e: any) => e.id === 'L-01').title).toBe('Engagement score (ImpactLoop measure)')
    expect(lib.entries.find((e: any) => e.id === 'L-02').body).toBe(body)

    // Other roles get 403, and the entry stays as it was.
    for (const email of [EMAIL.hrbp, EMAIL.hrbp2, EMAIL.manager, EMAIL.managerD, EMAIL.leader, EMAIL.reviewer]) {
      const c = await app.as(email)
      expect((await c.patch('/api/library/L-03', { title: 'Absence, edited' })).status, email).toBe(403)
      expect((await c.patch('/api/library/L-03', { body: 'Someone else rewrote this explanation of absenteeism.' })).status, email).toBe(403)
    }
    expect((await app.client().patch('/api/library/L-03', { title: 'Absence, edited' })).status).toBe(401)
    lib = await read()
    expect(lib.entries.find((e: any) => e.id === 'L-03')).toMatchObject({ title: library[2].title, body: library[2].body })

    // An edit can never relabel an ImpactLoop entry as Gallup's.
    expect([200, 400]).toContain((await admin.patch('/api/library/L-04', { source: 'Gallup, Inc.' })).status)
    expect((await read()).entries.find((e: any) => e.id === 'L-04').source).toBe('ImpactLoop explanation')
  })

  it('has no API that edits Gallup wording', async () => {
    const attempt = { title: 'Someone Cares', body: 'My manager seems to care about me as a person, most of the time.', wording: 'My manager cares about me.' }
    expect((await admin.patch('/api/library/Q05', attempt)).status).toBe(404)
    for (const [method, path] of [
      ['PUT', '/api/library/Q05'],
      ['DELETE', '/api/library/Q05'],
      ['POST', '/api/library'],
      ['PATCH', '/api/items/Q05'],
      ['PUT', '/api/items/Q05'],
      ['PATCH', '/api/gallup/Q05'],
      ['PATCH', '/api/library/items/Q05'],
    ] as const) {
      expect((await admin.req(method, path, method === 'DELETE' ? undefined : attempt)).status, `${method} ${path}`).toBe(404)
    }
    const q05 = (await read()).items.find((i: any) => i.id === 'Q05')
    const original = gallup.items.find((i) => i.id === 'Q05')!
    expect(q05.wording).toBe(original.wording)
    expect(q05.discussion).toEqual(original.discussion)
  })
})
