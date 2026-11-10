// Authentication: Passport local strategy with bcrypt hashes, sessions in the database through
// express-session (httpOnly, SameSite=Strict, 8-hour expiry), so every server instance shares them, and server-side role guards.
import bcrypt from 'bcryptjs'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import session from 'express-session'
import { Passport } from 'passport'
import { Strategy as LocalStrategy } from 'passport-local'
import { CAN_ASK, ROLE_HOME, ROLE_SCREENS } from '../shared/access'
import { ROLE_LABELS, type Role } from '../shared/domain'
import type { Device } from '../shared/metrics'
import type { SessionUser } from '../shared/types'
import type { Db } from './db'

export const SESSION_HOURS = 8
// A real hash of a random value, so unknown emails take as long to reject as wrong passwords.
const DUMMY_HASH = bcrypt.hashSync(Math.random().toString(36), 10)
const ROLES = Object.keys(ROLE_LABELS) as Role[]

/** The signed-in user with everything the server needs to scope data. */
export interface AuthUser {
  id: number
  email: string
  name: string
  /** The role this request acts in. */
  role: Role
  /** The roles the account may switch between: all five for the single demo account (D35), otherwise its one role. */
  roles: Role[]
  unitIds: string[]
  teamIds: string[]
  noticeAccepted: boolean
}

declare global {
  namespace Express {
    interface User extends AuthUser {}
  }
}

declare module 'express-session' {
  interface SessionData {
    /** The role an all-roles account switched to; signing in again starts from its own role. */
    activeRole?: Role
    /** A random key for this visit's success-metric events and when the visit began, set at sign-in (R-11); never the session id. */
    visit?: string
    signedInAt?: number
    /** The Log form this session last opened (R-11): when, on what device, and whether the AI fill was used since. */
    logForm?: { openedAt: number; device: Device; aiFill: boolean }
    /** A logging request's start-date pick (B1, F15): each intervention's checked fields and the readings offered, never the sentence. */
    logPick?: { id: string; expiresAt: number; epoch: number; items: { input: Record<string, unknown>; gate: Record<string, string> }[]; choices: string[]; readBy: 'rules' | 'fill' }
  }
}

/** express-session store backed by the Session table. */
export class PrismaSessionStore extends session.Store {
  private lastSweep = 0
  /** When this instance last wrote each session's expiry: a rolling session's is moved at most every 5 minutes (audit 15). */
  private touched = new Map<string, number>()
  constructor(private db: Db) {
    super()
  }
  get(sid: string, cb: (err: unknown, session?: session.SessionData | null) => void) {
    this.db.session
      .findUnique({ where: { sid } })
      .then(async (row) => {
        if (!row) return cb(null, null)
        if (row.expiresAt.getTime() <= Date.now()) {
          await this.db.session.deleteMany({ where: { sid } })
          return cb(null, null)
        }
        cb(null, JSON.parse(row.data))
      })
      .catch((e) => cb(e))
  }
  set(sid: string, sess: session.SessionData, cb?: (err?: unknown) => void) {
    const expiresAt = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + SESSION_HOURS * 3600_000)
    const data = JSON.stringify(sess)
    this.db.session
      .upsert({ where: { sid }, update: { data, expiresAt }, create: { sid, data, expiresAt } })
      .then(() => this.touched.set(sid, Date.now()))
      // The sweep is housekeeping: its failure never fails the request whose session was just saved (audit 16).
      .then(() => this.sweep().catch(() => undefined))
      .then(() => cb?.())
      .catch((e) => cb?.(e))
  }
  destroy(sid: string, cb?: (err?: unknown) => void) {
    this.touched.delete(sid)
    this.db.session
      .deleteMany({ where: { sid } })
      .then(() => cb?.())
      .catch((e) => cb?.(e))
  }
  touch(sid: string, sess: session.SessionData, cb?: (err?: unknown) => void) {
    // Sessions last hours, so an expiry up to 5 minutes behind the cookie's costs nothing and saves a write per request.
    if (Date.now() - (this.touched.get(sid) ?? 0) < 5 * 60_000) return void cb?.()
    // shortcut: forgets every touch time past 10,000 sessions at once, harmless (one extra write each); a demo has a handful.
    if (this.touched.size > 10_000) this.touched.clear()
    this.touched.set(sid, Date.now())
    const expiresAt = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + SESSION_HOURS * 3600_000)
    this.db.session
      .updateMany({ where: { sid }, data: { expiresAt } })
      .then(() => cb?.())
      .catch((e) => cb?.(e))
  }
  private async sweep() {
    if (Date.now() - this.lastSweep < 10 * 60_000) return
    this.lastSweep = Date.now()
    await this.db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } })
  }
}

export async function loadAuthUser(db: Db, id: number, activeRole?: Role): Promise<AuthUser | null> {
  const u = await db.user.findUnique({ where: { id }, include: { units: true, teams: true } })
  if (!u || !u.active) return null
  const roles = u.allRoles ? ROLES : [u.role as Role]
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: activeRole && roles.includes(activeRole) ? activeRole : (u.role as Role),
    roles,
    unitIds: u.units.map((x) => x.unitId).sort(),
    teamIds: u.teams.map((x) => x.teamId).sort(),
    noticeAccepted: !!u.noticeAcceptedAt,
  }
}

/** A Passport instance for one app and its database (no process-wide state, so apps never share a strategy). */
export function configurePassport(db: Db) {
  const passport = new Passport()
  passport.use(
    new LocalStrategy({ usernameField: 'email', passwordField: 'password' }, async (email, password, done) => {
      try {
        const u = await db.user.findUnique({ where: { email: String(email).trim().toLowerCase() } })
        // Compare against a dummy hash when the user is unknown so timing does not reveal accounts.
        const ok = await bcrypt.compare(String(password), u?.passwordHash ?? DUMMY_HASH)
        if (!u || !u.active || !ok) return done(null, false)
        done(null, (await loadAuthUser(db, u.id)) ?? false)
      } catch (e) {
        done(e)
      }
    }),
  )
  passport.serializeUser((user, done) => done(null, (user as AuthUser).id))
  passport.deserializeUser((req: Request, id: number, done: (err: unknown, user?: Express.User | false) => void) => {
    loadAuthUser(db, id, req.session?.activeRole)
      .then((u) => done(null, u ?? false))
      .catch((e) => done(e))
  })
  return passport
}

export type AppPassport = ReturnType<typeof configurePassport>

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

export function sessionUser(u: AuthUser, scope: string): SessionUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    initials: initials(u.name),
    role: u.role,
    roleLabel: ROLE_LABELS[u.role],
    roles: u.roles,
    scope,
    canAsk: CAN_ASK[u.role],
    noticeAccepted: u.noticeAccepted,
    screens: ROLE_SCREENS[u.role],
    home: ROLE_HOME[u.role],
  }
}

/** API guard: signed in (401), data-use notice accepted (428), and one of the roles (403). */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in.' })
    if (!req.user.noticeAccepted) return void res.status(428).json({ error: 'Please read and accept the data-use notice first.', code: 'NOTICE_REQUIRED' })
    if (roles.length && !roles.includes(req.user.role)) return void res.status(403).json({ error: 'Your role cannot use this.' })
    next()
  }
}
