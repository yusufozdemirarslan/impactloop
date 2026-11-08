// Sign-in, sign-out, the current user, role switching and the data-use notice (FR-17). No sign-up: the one
// demo account is seeded and no account can be added (D35).
import { Router, type Request } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { ROLE_LABELS, type Role } from '../../shared/domain'
import { loadAuthUser, sessionUser, type AppPassport, type AuthUser } from '../auth'
import type { Services } from '../services'
import { appNow } from '../services/clock'
import { startVisit } from '../services/metrics'

/**
 * One of the five role names, as ROLE_LABELS' own key: `in` also finds the names every object inherits ("constructor",
 * "toString") and reads ["admin"] as "admin", which then got 403 instead of 400 (auth-5).
 */
const isRole = (value: unknown): value is Role => typeof value === 'string' && Object.hasOwn(ROLE_LABELS, value)

export function authRoutes(s: Services, passport: AppPassport) {
  const r = Router()
  // Failed sign-ins only: 10 per address and email (guessing one password), 50 per address across emails (spraying).
  const limited = (limit: number, key: (req: Request) => string) =>
    rateLimit({ windowMs: 15 * 60_000, limit, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: key, message: { error: 'Too many sign-in attempts. Wait 15 minutes and try again.' } })
  const perAccount = limited(10, (req) => `${ipKeyGenerator(req.ip ?? '')}|${String(req.body?.email ?? '').trim().toLowerCase()}`)
  const perAddress = limited(50, (req) => ipKeyGenerator(req.ip ?? ''))

  r.post('/login', perAddress, perAccount, (req, res, next) => {
    const { email, password } = req.body ?? {}
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return void res.status(400).json({ error: 'Enter your email and password.' })
    }
    passport.authenticate('local', (err: unknown, user: AuthUser | false) => {
      if (err) return next(err)
      if (!user) return void res.status(401).json({ error: 'The email or password is incorrect.' })
      req.login(user, async (e) => {
        if (e) return next(e)
        // Passport ignores this callback's promise, so a failed await must reach the error handler here, not crash.
        try {
          // Administration shows it beside the app's date, so it is stamped on the app's clock (UX-04).
          await s.db.user.update({ where: { id: user.id }, data: { lastLoginAt: await appNow(s.db) } })
          // R-11: a random key groups this visit's success-metric events; the session id itself is never stored.
          await s.audit(user.id, 'sign-in', undefined, { visit: startVisit(req), role: user.role })
          res.json({ user: sessionUser(user, (await s.scope(user)).label) })
        } catch (err) {
          next(err)
        }
      })
    })(req, res, next)
  })

  r.post('/logout', (req, res, next) => {
    const id = req.user?.id ?? null
    req.logout((e) => {
      if (e) return next(e)
      req.session.destroy(async () => {
        res.clearCookie('impactloop.sid')
        // Written before the reply: a serverless instance can be frozen as soon as the response is sent.
        if (id) await s.audit(id, 'sign-out').catch(() => undefined)
        res.status(204).end()
      })
    })
  })

  r.get('/me', async (req, res) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in.' })
    res.json({ user: sessionUser(req.user, (await s.scope(req.user)).label) })
  })

  // The all-roles account switches the role it acts in (D35); every request then gets that role's limits.
  r.post('/role', async (req, res) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in.' })
    const role: unknown = req.body?.role
    if (!isRole(role)) return void res.status(400).json({ error: 'Choose one of the five roles.' })
    if (!req.user.roles.includes(role)) return void res.status(403).json({ error: 'This account cannot switch to that role.' })
    req.session.activeRole = role
    const user = await loadAuthUser(s.db, req.user.id, role)
    if (!user) return void res.status(401).json({ error: 'Please sign in.' })
    await s.audit(user.id, 'switch role', role)
    res.json({ user: sessionUser(user, (await s.scope(user)).label) })
  })

  r.post('/accept-notice', async (req, res) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in.' })
    await s.db.user.update({ where: { id: req.user.id }, data: { noticeAcceptedAt: new Date() } })
    await s.audit(req.user.id, 'accept data-use notice')
    req.user.noticeAccepted = true
    res.json({ user: sessionUser(req.user, (await s.scope(req.user)).label) })
  })

  return r
}
