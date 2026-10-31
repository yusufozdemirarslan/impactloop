// Leadership summaries (FR-12): facts from the rules, connecting wording drafted by the AI (or a
// rule-based template), editable and rechecked, frozen on approval, viewable and downloadable.
import { Router } from 'express'
import { z } from 'zod'
import { quarterById } from '../../shared/calendar'
import { formatDate } from '../../shared/dates'
import { BANNED_PHRASES, SYNTHETIC_NOTICE } from '../../shared/domain'
import { requireRole } from '../auth'
import { summaryFacts, type SummaryFacts } from '../analysis/reports'
import { collectNumbers, overstates, teamsNamed } from '../agent/check'
import type { Services } from '../services'
import { userOf } from '../services'

export const WORDING_KEYS = ['intro', 'results', 'caveats', 'closing'] as const
export type Wording = Record<(typeof WORDING_KEYS)[number], string>

/** Rule-based connecting wording: the fallback when the AI is unavailable or fails the check, and the seeded example's wording (R-08). */
export function templateWording(f: SummaryFacts): Wording {
  const improved = f.verdictCounts.find((v) => v.label === 'Meaningful improvement')?.teams
  const expand = f.byType.filter((t) => t.recommendation === 'Consider expanding').map((t) => t.type.toLowerCase())
  return {
    intro: `This summary covers interventions started by the end of ${f.quarterLabel} in ${f.units.join(' and ')}. Each figure covers at least 4 teams and names no team or person.`,
    results: improved ? `Meaningful improvements coincided with interventions on ${improved} teams, alongside results that showed no meaningful change.` : 'Verdicts so far are spread across too few teams per result to show each one.',
    caveats: 'These results describe what coincided with each intervention. They are not proof, and teams that chose an intervention may differ from teams that did not.',
    closing: expand.length ? `The rules point to considering wider use of ${expand.join(' and ')}; teams and managers decide what to do next.` : 'Teams and managers decide what to do next, using these results in their team reviews.',
  }
}

/** Rechecks connecting wording (FR-12): no team or person names, no money, no numbers outside the facts, no causal words. */
export async function checkWording(s: Pick<Services, 'db'>, w: Wording, facts: SummaryFacts): Promise<string[]> {
  const problems: string[] = []
  const numbers = [...collectNumbers(facts)]
  const people = (await s.db.user.findMany({ select: { name: true } })).flatMap((u) => u.name.split(/\s+/)).filter((n) => n.length > 2)
  for (const key of WORDING_KEYS) {
    const text = typeof w[key] === 'string' ? w[key] : ''
    const where = key.charAt(0).toUpperCase() + key.slice(1)
    if (text.trim().split(/\s+/).filter(Boolean).length < 3) problems.push(`${where}: write at least one short sentence.`)
    if (text.split(/\s+/).filter(Boolean).length > 90) problems.push(`${where}: keep it under 90 words.`)
    if (teamsNamed(text).length) problems.push(`${where}: summaries never name a team.`)
    for (const p of people) if (new RegExp(`\\b${p}\\b`).test(text)) problems.push(`${where}: summaries never name a person.`)
    if (/[$€£]|\b(dollars?|usd|eur|cost|budget|roi|return on investment|savings?)\b/i.test(text)) problems.push(`${where}: summaries show no money figures.`)
    for (const b of BANNED_PHRASES) if (new RegExp(`\\b${b}\\b`, 'i').test(text)) problems.push(`${where}: avoid causal wording ("${b}").`)
    if (overstates(text)) problems.push(`${where}: results are not proof.`)
    for (const m of text.replace(/\bQ[1-4]\s+\d{4}\b/g, ' ').replace(/\b(19|20)\d{2}\b/g, ' ').matchAll(/\d+(?:\.\d+)?/g)) {
      const n = Number(m[0])
      if (n > 12 && !numbers.some((a) => Math.abs(a - n) < 0.051 || Math.abs(a * 100 - n) < 0.6)) problems.push(`${where}: ${m[0]} is not one of the summary's figures.`)
    }
  }
  return [...new Set(problems)]
}

async function draftWording(s: Services, facts: SummaryFacts): Promise<Wording> {
  const fallback = templateWording(facts)
  if (!s.llm.available()) return fallback
  try {
    const res = await s.llm.chat({
      messages: [
        {
          role: 'system',
          content:
            'You write the connecting sentences of a one-page leadership summary of engagement intervention results. Use only the facts given. Never name a team or person, never mention money, never use causal words (caused, proved, because of, due to, led to, drove, resulted in); say "coincided with". Each part is one or two plain sentences.',
        },
        { role: 'user', content: JSON.stringify({ quarter: facts.quarterLabel, units: facts.units, verdictCounts: facts.verdictCounts, byType: facts.byType.map((t) => ({ type: t.type, recommendation: t.recommendation, verdictTeams: t.verdictTeams })), followThrough: facts.followThrough }) },
      ],
      jsonSchema: { name: 'wording', schema: { type: 'object', properties: { intro: { type: 'string' }, results: { type: 'string' }, caveats: { type: 'string' }, closing: { type: 'string' } }, required: [...WORDING_KEYS], additionalProperties: false } },
      maxTokens: 1200,
      reasoningEffort: 'low',
    })
    const w = JSON.parse(res.content ?? '{}') as Wording
    return (await checkWording(s, w, facts)).length ? fallback : w
  } catch {
    return fallback
  }
}

export function summaryRoutes(s: Services) {
  const r = Router()
  const hrbp = requireRole('hrbp')

  const view = (x: { id: number; quarterId: string; unitIds: string; status: string; facts: string; wording: string; approvedAt: Date | null; approvedById: number | null; createdAt: Date; updatedAt: Date }, approver?: string | null) => ({
    id: x.id,
    quarterId: x.quarterId,
    quarterLabel: quarterById(x.quarterId)!.label,
    units: JSON.parse(x.unitIds),
    status: x.status,
    facts: JSON.parse(x.facts) as SummaryFacts,
    wording: JSON.parse(x.wording) as Wording,
    approvedAt: x.approvedAt,
    approvedBy: approver ?? null,
    createdAt: x.createdAt,
    updatedAt: x.updatedAt,
  })

  async function loadVisible(id: number, user: ReturnType<typeof userOf>) {
    const x = Number.isInteger(id) ? await s.db.leadershipSummary.findUnique({ where: { id } }) : null
    if (!x) return { status: 404 as const }
    if (user.role === 'hrbp' && x.requestedById !== user.id) return { status: 403 as const }
    if (user.role === 'leader' && x.status !== 'Approved') return { status: 403 as const }
    const approver = x.approvedById ? (await s.db.user.findUnique({ where: { id: x.approvedById } }))?.name : null
    return { status: 200 as const, x, approver }
  }

  r.get('/summaries', requireRole('hrbp', 'leader'), async (req, res) => {
    const user = userOf(req)
    const list = await s.db.leadershipSummary.findMany({ where: user.role === 'hrbp' ? { requestedById: user.id } : { status: 'Approved' }, orderBy: { createdAt: 'desc' } })
    const loaded = await s.db.quarter.findMany({ where: { loaded: true }, orderBy: { id: 'desc' } })
    const names = new Map((await s.db.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]))
    res.json({ summaries: list.map((x) => view(x, x.approvedById ? names.get(x.approvedById) : null)), quarters: loaded.map((q) => ({ id: q.id, label: q.label })) })
  })

  r.post('/summaries', hrbp, async (req, res) => {
    const user = userOf(req)
    const st = await s.data.state()
    if (st.pauseVerdicts) return void res.status(409).json({ error: 'Reviewers have paused verdicts, so new leadership summaries wait until they resume.' })
    const quarterId = typeof req.body?.quarterId === 'string' ? req.body.quarterId : st.loadedThrough
    const q = await s.db.quarter.findUnique({ where: { id: quarterId } })
    if (!q?.loaded) return void res.status(400).json({ error: 'Choose a quarter whose data has arrived.' })
    const scope = await s.scope(user)
    const engine = await s.data.engineAsOf(quarterId)
    const facts = summaryFacts(engine, scope.unitIds, quarterId, await s.menuTypes())
    const wording = await draftWording(s, facts)
    const x = await s.db.leadershipSummary.create({ data: { quarterId, unitIds: JSON.stringify(facts.units), status: 'Draft', facts: JSON.stringify(facts), wording: JSON.stringify(wording), requestedById: user.id } })
    await s.audit(user.id, 'request leadership summary', String(x.id), { quarterId })
    res.status(201).json(view(x))
  })

  r.get('/summaries/:id', requireRole('hrbp', 'leader'), async (req, res) => {
    const v = await loadVisible(Number(req.params.id), userOf(req))
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot open this summary.' })
    res.json(view(v.x, v.approver))
  })

  r.patch('/summaries/:id', hrbp, async (req, res) => {
    const v = await loadVisible(Number(req.params.id), userOf(req))
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot edit this summary.' })
    if (v.x.status === 'Approved') return void res.status(409).json({ error: 'Approved summaries are frozen.' })
    const parsed = z.object({ wording: z.object(Object.fromEntries(WORDING_KEYS.map((k) => [k, z.string().max(900)])) as Record<(typeof WORDING_KEYS)[number], z.ZodString>) }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Only the connecting wording can be edited.' })
    const problems = await checkWording(s, parsed.data.wording, JSON.parse(v.x.facts))
    if (problems.length) return void res.status(422).json({ error: 'The wording did not pass the check.', problems })
    const x = await s.db.leadershipSummary.update({ where: { id: v.x.id }, data: { wording: JSON.stringify(parsed.data.wording) } })
    await s.audit(userOf(req).id, 'edit leadership summary', String(x.id))
    res.json(view(x))
  })

  r.post('/summaries/:id/approve', hrbp, async (req, res) => {
    const user = userOf(req)
    const v = await loadVisible(Number(req.params.id), user)
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot approve this summary.' })
    if (v.x.status === 'Approved') return void res.status(409).json({ error: 'Already approved.' })
    const problems = await checkWording(s, JSON.parse(v.x.wording), JSON.parse(v.x.facts))
    if (problems.length) return void res.status(422).json({ error: 'Fix the wording before approving.', problems })
    const x = await s.db.leadershipSummary.update({ where: { id: v.x.id }, data: { status: 'Approved', approvedById: user.id, approvedAt: new Date() } })
    const leaders = await s.db.user.findMany({ where: { role: 'leader', active: true }, select: { id: true } })
    await s.notify(leaders.map((l) => l.id), 'summary', `The ${quarterById(x.quarterId)!.label} leadership summary is approved and ready to read.`, '/summary')
    await s.audit(user.id, 'approve leadership summary', String(x.id))
    res.json(view(x, user.name))
  })

  r.get('/summaries/:id/download', requireRole('hrbp', 'leader'), async (req, res) => {
    const v = await loadVisible(Number(req.params.id), userOf(req))
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot open this summary.' })
    const doc = view(v.x, v.approver)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="impactloop-summary-${doc.quarterId}.html"`)
    res.send(renderSummaryHtml(doc))
  })

  return r
}

const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const pct = (v: number | null) => (v === null ? 'Not shown (fewer than 4 teams)' : `${Math.round(v * 100)}%`)

/** A self-contained, one-page HTML copy of a summary, labeled synthetic. */
export function renderSummaryHtml(doc: { quarterLabel: string; units: string[]; status: string; facts: SummaryFacts; wording: Wording; approvedAt: Date | null; approvedBy: string | null }) {
  const f = doc.facts
  const rows = (cells: string[][]) => cells.map((c) => `<tr>${c.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ImpactLoop leadership summary, ${esc(doc.quarterLabel)}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;max-width:760px;margin:24px auto;padding:0 16px;line-height:1.5}h1{font-family:Georgia,serif;font-weight:400}table{border-collapse:collapse;width:100%;margin:8px 0 16px}td{border-bottom:1px solid #e0e0e0;padding:4px 6px;font-size:14px}.tag{display:inline-block;border:1px solid #bbb;padding:1px 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase}.muted{color:#666;font-size:13px}</style></head><body>
<p class="tag">Synthetic data</p>
<h1>Intervention results, ${esc(doc.quarterLabel)}</h1>
<p class="muted">${esc(doc.units.join(' and '))} · ${doc.status === 'Approved' ? `Approved by ${esc(doc.approvedBy)} on ${doc.approvedAt ? esc(formatDate(new Date(doc.approvedAt).toISOString().slice(0, 10))) : ''}` : 'Draft, not approved'}</p>
<p>${esc(doc.wording.intro)}</p>
<h2>Verdicts</h2><table>${rows(f.verdictCounts.map((v) => [v.label, v.teams === null ? 'Fewer than 4 teams (not shown)' : `${v.teams} teams`]))}</table>
<p>${esc(doc.wording.results)}</p>
<h2>By intervention type</h2><table>${rows(f.byType.map((t) => [t.type, t.verdictTeams === null ? 'Fewer than 4 teams with a verdict' : `${t.verdictTeams} teams with a verdict`, t.recommendation ?? 'No recommendation yet']))}</table>
<h2>Follow-through by unit</h2><table>${rows(f.followThrough.map((u) => [u.unit, `On-time check-ins: ${pct(u.onTimeShare)}`, `Carried out: ${pct(u.carriedOutShare)}`]))}</table>
<h2>Caveats</h2><p>${esc(doc.wording.caveats)}</p><ul>${f.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
<p>${esc(doc.wording.closing)}</p>
<p class="muted">${esc(SYNTHETIC_NOTICE)} ImpactLoop never names teams or people in summaries, shows no money figures, and does not prove causation.</p>
</body></html>`
}
