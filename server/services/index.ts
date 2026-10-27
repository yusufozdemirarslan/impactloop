// Shared server services handed to every route: data, scope, notifications and audit.
import type { Request } from 'express'
import type { AuthUser } from '../auth'
import type { Db } from '../db'
import type { Config } from '../env'
import type { LlmClient } from '../agent/llm'
import { scopeFor, type Scope } from '../scope'
import { DataService } from './data'

export class Services {
  readonly data: DataService
  constructor(
    readonly db: Db,
    readonly cfg: Config,
    readonly llm: LlmClient,
  ) {
    this.data = new DataService(db)
  }

  scope(user: AuthUser): Promise<Scope> {
    return scopeFor(this.db, user)
  }

  async notify(userIds: number[], kind: string, text: string, link?: string) {
    if (!userIds.length) return
    await this.db.notification.createMany({ data: userIds.map((userId) => ({ userId, kind, text, link: link ?? null })) })
  }

  /** Users who should hear about a team: its managers and the HR business partners of its unit. */
  async teamAudience(teamId: string) {
    const team = await this.db.team.findUnique({ where: { id: teamId } })
    if (!team) return []
    const managers = await this.db.managerTeam.findMany({ where: { teamId } })
    const hrbps = await this.db.userUnit.findMany({ where: { unitId: team.unitId } })
    return [...new Set([...managers.map((m) => m.userId), ...hrbps.map((h) => h.userId)])]
  }

  /** Menu types in menu order, retired ones included, for the playbook and summaries (FR-01). */
  async menuTypes() {
    return (await this.db.menuOption.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { type: true } })).map((m) => m.type)
  }

  async audit(userId: number | null, action: string, target?: string, detail?: unknown) {
    await this.db.auditLog.create({ data: { userId, action, target: target ?? null, detail: detail === undefined ? null : JSON.stringify(detail) } })
  }
}

export const userOf = (req: Request) => req.user as AuthUser
