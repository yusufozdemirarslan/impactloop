// Shared server services handed to every route: data, scope, notifications and audit.
import type { Request } from 'express'
import { HOME_PATH, ROLE_HOME } from '../../shared/access'
import { ROLE_LABELS, type Role } from '../../shared/domain'
import type { AuthUser } from '../auth'
import type { Db } from '../db'
import type { Config } from '../env'
import type { LlmClient } from '../agent/llm'
import { scopeFor, type Scope } from '../scope'
import { appNow } from './clock'
import { DataService } from './data'

const EVERY_ROLE = Object.keys(ROLE_LABELS) as Role[]

/**
 * The roles each kind of notice is for. A notice shows only while its reader acts in one of them, so the account
 * that holds every role (D35) sees a reviewer's notice once it switches to Reviewer (R-16). A kind missing here would
 * show in every role, so notices are sent with a NoticeKind only: a new kind does not compile until it is listed.
 */
export const NOTICE_ROLES = {
  quarter: EVERY_ROLE,
  reset: EVERY_ROLE,
  logged: ['hrbp', 'manager'],
  review: ['hrbp', 'manager'],
  summary: ['leader'],
  'ai-spend': ['admin'],
  flag: ['reviewer'],
  // A quarter's briefing in Loopy (C2, F8): Ask is theirs alone (CAN_ASK).
  briefing: ['hrbp', 'manager'],
  // G2: the app's reminder about a team's overdue check-ins, to its managers only.
  reminder: ['manager'],
} as const satisfies Record<string, readonly Role[]>

/** A kind of notice, as listed in NOTICE_ROLES. */
export type NoticeKind = keyof typeof NOTICE_ROLES

/** Notice kinds a role does not see. */
export const hiddenNoticeKinds = (role: Role) => (Object.keys(NOTICE_ROLES) as NoticeKind[]).filter((kind) => !(NOTICE_ROLES[kind] as readonly Role[]).includes(role))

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

  /** Notices are dated on the app's clock, as the bell shows them beside the app's date (UX-04); read times stay real. */
  async notify(userIds: number[], kind: NoticeKind, text: string, link?: string) {
    if (!userIds.length) return
    const createdAt = await appNow(this.db)
    await this.db.notification.createMany({ data: userIds.map((userId) => ({ userId, kind, text, link: link ?? null, createdAt })) })
  }

  /** Users who should hear about a team: its managers and the HR business partners of its unit. */
  async teamAudience(teamId: string) {
    const team = await this.db.team.findUnique({ where: { id: teamId } })
    if (!team) return []
    const managers = await this.db.managerTeam.findMany({ where: { teamId } })
    const hrbps = await this.db.userUnit.findMany({ where: { unitId: team.unitId } })
    return [...new Set([...managers.map((m) => m.userId), ...hrbps.map((h) => h.userId)])]
  }

  /** Active accounts that hold a role: its one-role accounts and the account that holds every role (D35). */
  async roleHolders(role: Role) {
    const users = await this.db.user.findMany({ where: { active: true, OR: [{ role }, { allRoles: true }] }, select: { id: true } })
    return users.map((u) => u.id)
  }

  /** One notice for every active account, each opening that account's own home screen (R-16). */
  async notifyEveryone(kind: NoticeKind, text: string) {
    const users = await this.db.user.findMany({ where: { active: true }, select: { id: true, role: true } })
    if (!users.length) return
    const createdAt = await appNow(this.db)
    await this.db.notification.createMany({ data: users.map((u) => ({ userId: u.id, kind, text, link: ROLE_HOME[u.role as Role] ?? HOME_PATH, createdAt })) })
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
