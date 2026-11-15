// The ImpactLoop web server: API under /api, the React app for every other path. Every page and
// API route is protected on the server; roles and data scope are enforced here, not in the UI.
import { readFileSync, existsSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import session from 'express-session'
import helmet, { type HelmetOptions } from 'helmet'
import { canOpen, ROLE_HOME, screenForPath } from '../shared/access'
import { configurePassport, PrismaSessionStore, SESSION_HOURS } from './auth'
import { AzureLlm, type LlmClient } from './agent/llm'
import { MeteredLlm } from './agent/metered'
import type { Db } from './db'
import type { Config } from './env'
import { fillLanding, landingValues } from './landing'
import { adminRoutes } from './routes/admin'
import { askRoutes } from './routes/ask'
import { authRoutes } from './routes/auth'
import { metricRoutes } from './routes/metrics'
import { readRoutes } from './routes/read'
import { reviewRoutes } from './routes/review'
import { summaryRoutes } from './routes/summaries'
import { writeRoutes } from './routes/write'
import { Services } from './services'

export type Mode = 'dev' | 'prod' | 'test'

export interface AppOptions {
  db: Db
  cfg: Config
  mode: Mode
  llm?: LlmClient
  httpServer?: Server
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** J2: a page that loads its own address again at once (a meta refresh: no script, so the content security policy allows it). */
const RELOAD_HERE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0"><title>Opening ImpactLoop</title></head><body><p>Opening ImpactLoop…</p></body></html>'

/**
 * helmet's headers. The production build starts from helmet's default content security policy, but asks browsers to upgrade
 * requests to HTTPS only when the app is served over HTTPS (`https`, as for secure cookies). Over plain HTTP, a local
 * run or a phone on the local network, that directive makes Safari and other WebKit browsers request every script and
 * style sheet over HTTPS, which the server does not answer, so the page stays blank. The policy allows no <base> and no
 * framing at all, not even by the app's own pages (security guide 1.4, 3.2; D197), with X-Frame-Options: DENY for
 * browsers that lack frame-ancestors.
 */
export function securityHeaders(mode: Mode, https: boolean): HelmetOptions {
  const directives = {
    upgradeInsecureRequests: https ? [] : null,
    baseUri: ["'none'"],
    frameAncestors: ["'none'"],
    // Trusted Types (security guide 3.3): no string may reach innerHTML, eval or a script URL; React renders text.
    // Browsers without Trusted Types ignore the directive.
    requireTrustedTypesFor: ["'script'"],
  }
  return { contentSecurityPolicy: mode === 'prod' ? { directives } : false, crossOriginEmbedderPolicy: false, xFrameOptions: { action: 'deny' } }
}

/**
 * PostgreSQL text cannot hold the NUL character (SQLite stored it), so it is taken out of a JSON body before any route
 * reads it: what people type is stored as it shows, instead of failing with a server error. The walk keeps its own list
 * of what is left to visit rather than calling itself, so no depth of nesting can exhaust the stack, and it defines each
 * key as the body's own property, as JSON.parse does, so a "__proto__" key stays a plain key.
 */
export function withoutNul(value: unknown): unknown {
  const clean = (s: string) => (s.includes('\0') ? s.replaceAll('\0', '') : s)
  if (typeof value === 'string') return clean(value)
  if (!value || typeof value !== 'object') return value
  const copy = (v: object): Record<string, unknown> | unknown[] => (Array.isArray(v) ? [] : {})
  const root = copy(value)
  const pending: [object, Record<string, unknown> | unknown[]][] = [[value, root]]
  while (pending.length) {
    const [from, to] = pending.pop()!
    for (const [k, v] of Object.entries(from)) {
      let out: unknown = v
      if (typeof v === 'string') out = clean(v)
      else if (v && typeof v === 'object') pending.push([v, (out = copy(v)) as Record<string, unknown> | unknown[]])
      Object.defineProperty(to, Array.isArray(to) ? k : clean(k), { value: out, enumerable: true, writable: true, configurable: true })
    }
  }
  return root
}

/** Request bodies whose JSON text holds an escaped NUL (\u0000): only these need withoutNul. */
const bodiesWithNul = new WeakSet<object>()

/** CSRF defence on top of SameSite=Strict cookies: same-origin writes with JSON bodies only. */
function sameOriginJson(req: Request, res: Response, next: NextFunction) {
  if (!WRITE_METHODS.has(req.method)) return next()
  const origin = req.get('origin')
  if (origin) {
    let host = ''
    try {
      host = new URL(origin).host
    } catch {
      /* invalid origin */
    }
    if (host !== req.get('host')) return void res.status(403).json({ error: 'Cross-site requests are not allowed.' })
  }
  const length = Number(req.get('content-length') ?? 0)
  if (length > 0 && !req.is('application/json')) return void res.status(415).json({ error: 'Send JSON.' })
  next()
}

/**
 * The icons and link-preview picture from before the brand package (D163), and the brand files that replaced them.
 * Their old addresses redirect there, so a browser or a link preview that kept one still gets a picture, not the
 * sign-in page that any other unknown address leads to.
 */
export const MOVED_BRAND_FILES: Record<string, string> = {
  '/favicon.svg': '/brand/icons/favicon.svg',
  '/favicon-32.png': '/brand/icons/favicon-32.png',
  '/og-image.png': '/brand/social/impactloop-og-1200x630.png',
}

export async function createApp(opts: AppOptions) {
  const { db, cfg, mode } = opts
  // Every AI call is metered (PRD Section 11); a monthly limit applies only when AI_MONTHLY_LIMIT_USD sets one (D195).
  const llm = new MeteredLlm(opts.llm ?? new AzureLlm(cfg), db, cfg)
  const services = new Services(db, cfg, llm)
  // Production is served over HTTPS unless COOKIE_SECURE=false says otherwise.
  const https = cfg.appEnv === 'production' && process.env.COOKIE_SECURE !== 'false'
  const app = express()
  app.disable('x-powered-by')
  // On Vercel the platform's proxy ends HTTPS and sets X-Forwarded-Proto and X-Forwarded-For, replacing any a client
  // sent: trusting that one hop marks HTTPS requests secure, so the Secure session cookie is set, and makes req.ip the
  // visitor's address for the sign-in limits. Elsewhere nothing is trusted, so a client cannot pick its own address.
  if (process.env.VERCEL) app.set('trust proxy', 1)
  app.use(helmet(securityHeaders(mode, https)))
  // The app uses no camera, microphone or location, so they stay off (Permissions-Policy; security and privacy guides, D197).
  app.use((_req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    next()
  })
  // API responses hold team results, accounts and summaries, so the browser keeps no copy of any, as of pages (D105):
  // errors and the summary download too (api-7).
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  // Healthy only while the database answers: deployments, monitors and the test servers' start-up wait on it. It comes
  // before the session, so a caller's cookie never changes the answer and a probe never reads or renews a session.
  app.get('/api/health', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      await db.$queryRaw`SELECT 1`
      res.json({ ok: true })
    } catch {
      res.status(503).json({ ok: false, error: 'The database is not reachable.' })
    }
  })
  // A NUL character in an API address (%00) cannot reach a PostgreSQL query either.
  app.use('/api', (req, res, next) => (/%00/i.test(req.originalUrl) ? void res.status(400).json({ error: 'The request could not be read.' }) : next()))
  app.use(express.json({ limit: '64kb', verify: (req, _res, buf) => void (buf.includes('\\u0000') && bodiesWithNul.add(req)) }))
  app.use((req, _res, next) => {
    if (bodiesWithNul.has(req) && req.body && typeof req.body === 'object') req.body = withoutNul(req.body)
    next()
  })
  app.use(
    session({
      name: 'impactloop.sid',
      secret: cfg.sessionSecret,
      store: new PrismaSessionStore(db),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: { httpOnly: true, sameSite: 'strict', secure: https, maxAge: SESSION_HOURS * 3600_000 },
    }),
  )
  const passport = configurePassport(db)
  app.use(passport.initialize())
  app.use(passport.session())

  app.use('/api', sameOriginJson)
  app.use('/api/auth', authRoutes(services, passport))
  app.use('/api', readRoutes(services), writeRoutes(services), reviewRoutes(services), adminRoutes(services), summaryRoutes(services), askRoutes(services), metricRoutes(services))
  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found.' }))

  // ---------- The landing page and the React app ----------
  // landing.html is a template (server/landing.ts) served only at /, so its own address leads there.
  app.get('/landing.html', (_req, res) => void res.redirect(301, '/'))
  for (const [from, to] of Object.entries(MOVED_BRAND_FILES)) app.get(from, (_req, res) => void res.redirect(301, to))
  let render: (url: string) => Promise<string>
  let landing: () => Promise<string>
  if (mode === 'dev') {
    const { createServer } = await import('vite')
    // Vite serves files from the project folder. The allow list is the restriction: only what the browser needs, so
    // never the database, data, server code or cache. The deny list (file-name patterns) adds secrets and database files.
    const root = process.cwd()
    const fs = {
      strict: true,
      allow: ['src', 'shared', 'public', 'node_modules'].map((d) => join(root, d)),
      deny: ['.env', '.env.*', '*.{crt,pem,key}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/*.db', '**/*.db-*'],
    }
    const vite = await createServer({ server: { middlewareMode: true, hmr: opts.httpServer ? { server: opts.httpServer } : undefined, fs }, appType: 'custom' })
    app.use(vite.middlewares)
    render = (url) => vite.transformIndexHtml(url, readFileSync('index.html', 'utf8'))
    landing = () => vite.transformIndexHtml('/landing.html', readFileSync('landing.html', 'utf8'))
  } else if (mode === 'prod') {
    const dist = join(process.cwd(), 'dist')
    if (!existsSync(join(dist, 'index.html')) || !existsSync(join(dist, 'landing.html'))) throw new Error('No production build found. Run "npm run build" first, or use "npm start".')
    // The two pages are templates the page guard sends (the app's shell, and the landing page with its values filled in),
    // so the static files never serve an .html file, under any spelling of its name.
    const assets = express.static(dist, { index: false, maxAge: '1h' })
    app.use((req, res, next) => {
      let path = req.path
      try {
        path = decodeURIComponent(path)
      } catch {
        // Not decodable: the static files would not find it either.
      }
      return /\.html?/i.test(path) ? next() : assets(req, res, next)
    })
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
    render = async () => html
    const landingHtml = readFileSync(join(dist, 'landing.html'), 'utf8')
    landing = async () => landingHtml
  } else {
    render = async () => '<!doctype html><html lang="en"><head><title>ImpactLoop</title></head><body><div id="root"></div></body></html>'
    // The source page, unbuilt: the tests read its words and links, not its styles.
    landing = async () => readFileSync('landing.html', 'utf8')
  }

  // Every page is sent for the browser to keep no copy (E2E-03, K12): Back after Sign out or a role switch then asks the
  // server again, which sends a signed-out reader to sign in and draws the role now in use, instead of reopening a stored
  // page or a signed-in screen from the back-forward cache.
  const page = async (res: Response, url: string, status = 200) => {
    res.status(status).set('Cache-Control', 'no-store').type('html').send(await render(url))
  }

  app.get(/.*/, async (req, res, next) => {
    try {
      const path = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path
      if (path.startsWith('/api')) return next()
      const user = req.user
      // The public landing page, for everyone; its header offers Sign in, or Open app to a signed-in visitor.
      // Nothing on it is private, so Back and Forward may restore it (the back-forward cache), while any other visit asks
      // the server again, whose answer follows the session (Sign in or Open app); private keeps shared caches out (D197).
      if (path === '/') return void res.status(200).set('Cache-Control', 'private, no-cache').type('html').send(fillLanding(await landing(), landingValues(req)))
      if (path === '/login') return user?.noticeAccepted ? void res.redirect(302, ROLE_HOME[user.role]) : page(res, req.originalUrl)
      // J2: a link from another site (an email, a calendar) comes without the session cookie, which is SameSite=Strict. The
      // page asks for its own address once more from here, which sends the cookie: a signed-in visitor goes straight on,
      // anyone else is sent to sign in below. Nothing in the address is read or kept.
      if (!user && req.get('sec-fetch-site') === 'cross-site') return void res.status(200).set('Cache-Control', 'no-store').type('html').send(RELOAD_HERE)
      if (!user) return void res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl)}`)
      if (path === '/welcome') return user.noticeAccepted ? void res.redirect(302, ROLE_HOME[user.role]) : page(res, req.originalUrl)
      if (!user.noticeAccepted) return void res.redirect(302, `/welcome?next=${encodeURIComponent(req.originalUrl)}`)
      const screen = screenForPath(path)
      if (!screen) return page(res, req.originalUrl, 404)
      if (!canOpen(user.role, screen)) return page(res, req.originalUrl, 403)
      // Detail pages are checked against the user's data scope too; other pages need no scope read (audit 15).
      const inScope = async (teamId: string) => (await services.scope(user)).teamIds.has(teamId)
      const team = /^\/teams\/([A-Z]{1,2})$/.exec(path)?.[1]
      if (team) {
        if (!(await db.team.findUnique({ where: { id: team } }))) return page(res, req.originalUrl, 404)
        if (!(await inScope(team))) return page(res, req.originalUrl, 403)
      }
      const ivId = /^\/interventions\/(IL-\d+)$/.exec(path)?.[1]
      if (ivId) {
        const iv = await db.intervention.findUnique({ where: { id: ivId } })
        if (!iv) return page(res, req.originalUrl, 404)
        if (!(await inScope(iv.teamId))) return page(res, req.originalUrl, 403)
        // Removed the day it was logged (H3): no page, and the API's 404 says so in one line.
        if (iv.removedDate) return page(res, req.originalUrl, 404)
      }
      return page(res, req.originalUrl)
    } catch (e) {
      next(e)
    }
  })

  // The errors below 500 that reach this handler come from the body parser (unreadable JSON, size, charset, encoding) and
  // from decoding the address. Their messages are technical and can quote the request ("Unexpected token '<', ..."), so
  // each status gets a plain sentence instead, as validation messages do (D31, api-6).
  const plain = (status: number) => (status === 413 ? 'The request is too large.' : 'The request could not be read.')
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status ?? 500
    if (status >= 500) console.error(`[${new Date().toISOString()}] ${req.method} ${req.path}: ${(err as Error).message}`)
    if (res.headersSent) return
    if (req.path.startsWith('/api') || req.accepts(['json', 'html']) === 'json') return void res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server. Try again.' : plain(status) })
    res.status(status).type('text').send('Something went wrong on the server. Try again.')
  })

  return { app, services }
}
