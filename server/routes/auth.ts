// Sign-in, sign-out, the current user and the data-use notice (FR-17). No sign-up: accounts are invitation-only.
import { Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import passport from 'passport'
import { sessionUser, type AuthUser } from '../auth'
import type { Services } from '../services'

export function authRoutes(s: Services) {
  const r = Router()
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${String(req.body?.email ?? '').toLowerCase()}`,
    message: { error: 'Too many sign-in attempts. Wait 15 minutes and try again.' },
  })

  r.post('/login', limiter, (req, res, next) => {
    const { email, password } = req.body ?? {}
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return void res.status(400).json({ error: 'Enter your email and password.' })
    }
    passport.authenticate('local', (err: unknown, user: AuthUser | false) => {
      if (err) return next(err)
      if (!user) return void res.status(401).json({ error: 'The email or password is incorrect.' })
      req.login(user, async (e) => {
        if (e) return next(e)
        await s.db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
        await s.audit(user.id, 'sign-in')
        res.json({ user: sessionUser(user, (await s.scope(user)).label) })
      })
    })(req, res, next)
  })

  r.post('/logout', (req, res, next) => {
    const id = req.user?.id ?? null
    req.logout((e) => {
      if (e) return next(e)
      req.session.destroy(() => {
        res.clearCookie('impactloop.sid')
        if (id) void s.audit(id, 'sign-out')
        res.status(204).end()
      })
    })
  })

  r.get('/me', async (req, res) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in.' })
    res.json({ user: sessionUser(req.user, (await s.scope(req.user)).label) })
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
