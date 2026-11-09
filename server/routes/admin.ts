// Administration (PRD Section 4): the accounts list, quarterly loads and reset (FR-16), library upkeep (FR-20).
import { Router } from 'express'
import { z } from 'zod'
import { ROLE_LABELS, type Role } from '../../shared/domain'
import { MeteredLlm } from '../agent/metered'
import { requireRole } from '../auth'
import type { Services } from '../services'
import { userOf } from '../services'
import { addNextQuarter, nextPreparedQuarter, resetData } from '../services/quarters'
import { isRowId } from '../validation'

export function adminRoutes(s: Services) {
  const r = Router()
  const admin = requireRole('admin')

  r.get('/admin/users', admin, async (_req, res) => {
    const users = await s.db.user.findMany({ include: { units: { orderBy: { unitId: 'asc' } }, teams: { orderBy: { teamId: 'asc' } } }, orderBy: [{ role: 'asc' }, { name: 'asc' }, { id: 'asc' }] })
    const units = await s.db.unit.findMany({ orderBy: { name: 'asc' } })
    const teams = await s.db.team.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } })
    res.json({
      users: users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: u.allRoles ? 'Every role' : ROLE_LABELS[u.role as Role], allRoles: u.allRoles, active: u.active, unitIds: u.units.map((x) => x.unitId), teamIds: u.teams.map((x) => x.teamId), lastLoginAt: u.lastLoginAt })),
      units,
      teams,
    })
  })

  // One account holds every role (D35), so no account is added: it stays the only one.
  r.post('/admin/users', admin, (_req, res) => void res.status(403).json({ error: 'ImpactLoop runs with one account that holds every role, so no account can be added.' }))

  r.patch('/admin/users/:id', admin, async (req, res) => {
    const id = Number(req.params.id)
    const target = isRowId(id) ? await s.db.user.findUnique({ where: { id } }) : null
    if (!target) return void res.status(404).json({ error: 'No account with that id.' })
    if (target.allRoles) return void res.status(403).json({ error: 'The account that holds every role cannot be changed.' })
    const parsed = z.object({ active: z.boolean().optional(), unitIds: z.array(z.string()).optional(), teamIds: z.array(z.string()).optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Check the changes.' })
    if (target.id === userOf(req).id && parsed.data.active === false) return void res.status(400).json({ error: 'You cannot deactivate your own account.' })
    const { active } = parsed.data
    // An id listed twice is linked once, as the Log form's teams are (write.ts), never a server error on the link's key
    // (api-5).
    const unitIds = parsed.data.unitIds && [...new Set(parsed.data.unitIds)]
    const teamIds = parsed.data.teamIds && [...new Set(parsed.data.teamIds)]
    if (unitIds && target.role !== 'hrbp') return void res.status(400).json({ error: 'Only HR business partners are linked to units.' })
    if (teamIds && target.role !== 'manager') return void res.status(400).json({ error: 'Only managers are linked to teams.' })
    if (unitIds && !unitIds.length) return void res.status(400).json({ error: 'Give an HR business partner at least one unit.' })
    if (teamIds && !teamIds.length) return void res.status(400).json({ error: 'Give a manager at least one team.' })
    const knownUnits = new Set((await s.db.unit.findMany({ select: { id: true } })).map((u) => u.id))
    const knownTeams = new Set((await s.db.team.findMany({ select: { id: true } })).map((t) => t.id))
    if ((unitIds ?? []).some((u) => !knownUnits.has(u)) || (teamIds ?? []).some((t) => !knownTeams.has(t))) return void res.status(400).json({ error: 'Choose units and teams from the lists.' })
    await s.db.$transaction(async (tx) => {
      if (active !== undefined) {
        await tx.user.update({ where: { id }, data: { active } })
        if (!active) await tx.session.deleteMany({ where: { data: { contains: `"user":${id}}` } } })
      }
      if (unitIds) {
        await tx.userUnit.deleteMany({ where: { userId: id } })
        for (const unitId of unitIds) await tx.userUnit.create({ data: { userId: id, unitId } })
      }
      if (teamIds) {
        await tx.managerTeam.deleteMany({ where: { userId: id } })
        for (const teamId of teamIds) await tx.managerTeam.create({ data: { userId: id, teamId } })
      }
    })
    // What was stored, each link once.
    await s.audit(userOf(req).id, 'update account', target.email, { active, unitIds, teamIds })
    res.json({ ok: true })
  })

  r.get('/admin/data', admin, async (_req, res) => {
    const st = await s.data.state()
    // Newest first by id: loads are dated on the app's clock (UX-04), and a reset dates its own load back to the original date.
    const loads = await s.db.dataLoad.findMany({ orderBy: { id: 'desc' }, take: 10 })
    const loaded = await s.db.quarter.findMany({ where: { loaded: true }, orderBy: { id: 'asc' } })
    res.json({
      currentDate: st.currentDate,
      loadedThrough: st.loadedThrough,
      quarters: loaded.map((q) => ({ id: q.id, label: q.label })),
      next: await nextPreparedQuarter(s),
      loads: loads.map((l) => ({ ...l, checks: JSON.parse(l.checks) })),
      counts: { teams: await s.db.team.count(), weeks: await s.db.teamWeek.count(), interventions: await s.db.intervention.count({ where: { removedDate: null } }), users: await s.db.user.count() },
      ai: s.llm instanceof MeteredLlm ? await s.llm.status() : null,
    })
  })

  r.post('/admin/quarters/next', admin, async (req, res) => {
    // The quarter the confirmation named (govern-2): a tab opened before another add would otherwise load the one after it.
    // A request that names none loads the next quarter, as before (D97 keeps requests without `from` too).
    const quarterId = typeof req.body?.quarterId === 'string' ? req.body.quarterId : undefined
    const result = await addNextQuarter(s, userOf(req).id, undefined, quarterId)
    if (!result.ok) return void res.status(result.status).json(result)
    res.json(result)
  })

  r.post('/admin/reset', admin, async (req, res) => {
    // Enforced here as well as by the page's confirmation: a stray POST must not wipe the demo.
    if (req.body?.confirm !== 'RESET') return void res.status(400).json({ error: 'Confirm the reset to run it.' })
    await resetData(s, userOf(req).id)
    res.json({ ok: true, message: 'Original data restored, with the risk register, library and playbook, and the reviewer modes are off. Loopy conversations were removed. Accounts, audit logs, test reports and AI spending were kept.' })
  })

  r.patch('/library/:id', admin, async (req, res) => {
    const entry = await s.db.libraryEntry.findUnique({ where: { id: String(req.params.id) } })
    if (!entry) return void res.status(404).json({ error: 'No library entry with that id.' })
    const parsed = z.object({ title: z.string().trim().min(3).max(80).optional(), body: z.string().trim().min(10).max(800).optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Check the entry.' })
    const updated = await s.db.libraryEntry.update({ where: { id: entry.id }, data: { ...parsed.data, updatedById: userOf(req).id } })
    // Ask's stored answers quote library entries and are keyed by the data revision: an edit must not be answered from them.
    await s.data.bump()
    await s.audit(userOf(req).id, 'edit library entry', entry.id)
    res.json(updated)
  })

  return r
}
