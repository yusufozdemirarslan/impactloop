// Administration (PRD Section 4): accounts and links, quarterly loads and reset (FR-16), library upkeep (FR-20).
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { ROLE_LABELS, type Role } from '../../shared/domain'
import { MeteredLlm } from '../agent/metered'
import { requireRole } from '../auth'
import { BCRYPT_COST } from '../services/accounts'
import type { Services } from '../services'
import { userOf } from '../services'
import { plainError } from '../validation'
import { addNextQuarter, nextPreparedQuarter, resetData } from '../services/quarters'

const ROLES = Object.keys(ROLE_LABELS) as [Role, ...Role[]]

export function adminRoutes(s: Services) {
  const r = Router()
  const admin = requireRole('admin')

  r.get('/admin/users', admin, async (_req, res) => {
    const users = await s.db.user.findMany({ include: { units: true, teams: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }] })
    const units = await s.db.unit.findMany({ orderBy: { name: 'asc' } })
    const teams = await s.db.team.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } })
    res.json({
      users: users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLE_LABELS[u.role as Role], active: u.active, unitIds: u.units.map((x) => x.unitId), teamIds: u.teams.map((x) => x.teamId), lastLoginAt: u.lastLoginAt })),
      units,
      teams,
    })
  })

  r.post('/admin/users', admin, async (req, res) => {
    const parsed = z
      .object({ name: z.string().trim().min(2).max(80).regex(/^\p{L}[\p{L}\p{M} '’.-]*$/u, 'Use letters, spaces, hyphens and apostrophes for the name.'), email: z.string().trim().toLowerCase().email().max(120), role: z.enum(ROLES), unitIds: z.array(z.string()).default([]), teamIds: z.array(z.string()).default([]) })
      .safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: plainError(parsed.error, 'Check the account details.') })
    const b = parsed.data
    if (await s.db.user.findUnique({ where: { email: b.email } })) return void res.status(409).json({ error: 'An account with that email exists.' })
    if (b.role === 'manager' && !b.teamIds.length) return void res.status(400).json({ error: 'Give a manager at least one team.' })
    if (b.role === 'hrbp' && !b.unitIds.length) return void res.status(400).json({ error: 'Give an HR business partner at least one unit.' })
    const knownUnits = new Set((await s.db.unit.findMany({ select: { id: true } })).map((u) => u.id))
    const knownTeams = new Set((await s.db.team.findMany({ select: { id: true } })).map((t) => t.id))
    if (b.unitIds.some((u) => !knownUnits.has(u)) || b.teamIds.some((t) => !knownTeams.has(t))) return void res.status(400).json({ error: 'Choose units and teams from the lists.' })
    // Invitation: a one-time temporary password shown once to the administrator, never stored in plain text.
    const temporaryPassword = `Il-${randomBytes(9).toString('base64url')}`
    const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_COST)
    const u = await s.db.$transaction(async (tx) => {
      const created = await tx.user.create({ data: { name: b.name, email: b.email, role: b.role, passwordHash } })
      if (b.role === 'hrbp') for (const unitId of b.unitIds) await tx.userUnit.create({ data: { userId: created.id, unitId } })
      if (b.role === 'manager') for (const teamId of b.teamIds) await tx.managerTeam.create({ data: { userId: created.id, teamId } })
      return created
    })
    await s.audit(userOf(req).id, 'invite account', b.email, { role: b.role })
    res.status(201).json({ id: u.id, email: u.email, temporaryPassword })
  })

  r.patch('/admin/users/:id', admin, async (req, res) => {
    const id = Number(req.params.id)
    const target = Number.isInteger(id) ? await s.db.user.findUnique({ where: { id } }) : null
    if (!target) return void res.status(404).json({ error: 'No account with that id.' })
    const parsed = z.object({ active: z.boolean().optional(), unitIds: z.array(z.string()).optional(), teamIds: z.array(z.string()).optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Check the changes.' })
    if (target.id === userOf(req).id && parsed.data.active === false) return void res.status(400).json({ error: 'You cannot deactivate your own account.' })
    const { active, unitIds, teamIds } = parsed.data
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
    await s.audit(userOf(req).id, 'update account', target.email, parsed.data)
    res.json({ ok: true })
  })

  r.get('/admin/data', admin, async (_req, res) => {
    const st = await s.data.state()
    const loads = await s.db.dataLoad.findMany({ orderBy: { createdAt: 'desc' }, take: 10 })
    const loaded = await s.db.quarter.findMany({ where: { loaded: true }, orderBy: { id: 'asc' } })
    res.json({
      currentDate: st.currentDate,
      loadedThrough: st.loadedThrough,
      quarters: loaded.map((q) => ({ id: q.id, label: q.label })),
      next: await nextPreparedQuarter(s),
      loads: loads.map((l) => ({ ...l, checks: JSON.parse(l.checks) })),
      counts: { teams: await s.db.team.count(), weeks: await s.db.teamWeek.count(), interventions: await s.db.intervention.count(), users: await s.db.user.count() },
      ai: s.llm instanceof MeteredLlm ? await s.llm.status() : null,
    })
  })

  r.post('/admin/quarters/next', admin, async (req, res) => {
    const result = await addNextQuarter(s, userOf(req).id)
    if (!result.ok) return void res.status(result.status).json(result)
    res.json(result)
  })

  r.post('/admin/reset', admin, async (req, res) => {
    await resetData(s, userOf(req).id)
    res.json({ ok: true, message: 'Original data restored. Accounts, the risk register, test reports and audit logs were kept.' })
  })

  r.patch('/library/:id', admin, async (req, res) => {
    const entry = await s.db.libraryEntry.findUnique({ where: { id: String(req.params.id) } })
    if (!entry) return void res.status(404).json({ error: 'No library entry with that id.' })
    const parsed = z.object({ title: z.string().trim().min(3).max(80).optional(), body: z.string().trim().min(10).max(800).optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Check the entry.' })
    const updated = await s.db.libraryEntry.update({ where: { id: entry.id }, data: { ...parsed.data, updatedById: userOf(req).id } })
    await s.audit(userOf(req).id, 'edit library entry', entry.id)
    res.json(updated)
  })

  return r
}
