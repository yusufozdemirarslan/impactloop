// Starts the real Express app in-process against a private copy of the seeded test database.
import bcrypt from 'bcryptjs'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { createApp } from '../../server/app'
import type { LlmClient } from '../../server/agent/llm'
import { createDb, type Db } from '../../server/db'
import { config, type Config } from '../../server/env'
import { DEMO_ACCOUNTS, TEST_ACCOUNTS } from '../../server/services/accounts'
import type { Role } from '../../shared/domain'
import { dropDatabase } from '../../scripts/db-admin'
import { copyTemplate, TEMPLATE_URL, testCopyName } from '../../scripts/test-databases'
import { FakeLlm } from './fake-llm'

/** The seeded template database on the local cluster, which the integration global setup builds and each test copies. */
export const TEMPLATE_DB = TEMPLATE_URL

/**
 * A private copy of the seeded template, for a test that works on a database of its own: its URL, and drop() to remove
 * it once every client on it has disconnected.
 */
export async function templateCopy(name = testCopyName()) {
  const url = await copyTemplate(name)
  return { url, drop: () => dropDatabase(url) }
}

/**
 * `wrapDb` lets a test wrap the database client the app uses, for example with a query hook that holds two requests at
 * a barrier so they overlap (tests/integration/menu.test.ts). `cfg` overrides settings, for example low AI request
 * limits; by default the app runs as tests do (APP_ENV and SEED_PROFILE test), with the default AI request limits and no
 * request deadline, whatever the shell sets. `copyName` names the database copy (scripts/eval-loopy.ts).
 */
export async function startApp(opts: { llm?: LlmClient; wrapDb?: (db: Db) => Db; cfg?: Partial<Config>; copyName?: string } = {}) {
  const copy = await templateCopy(opts.copyName)
  const raw = createDb(copy.url)
  const db = opts.wrapDb ? opts.wrapDb(raw) : raw
  let started
  try {
    // The copy is the app's database, so a live test's spending is logged against it (server/agent/metered.ts).
    const cfg: Config = {
      ...config(),
      appEnv: 'test',
      seedProfile: 'test',
      databaseUrl: copy.url,
      sessionSecret: 'integration-test-secret-0123456789',
      aiRateLimitPerMinute: 20,
      aiRateLimitPerDay: 300,
      aiRequestDeadlineMs: 0,
      ...opts.cfg,
    }
    started = await createApp({ db, cfg, mode: 'test', llm: opts.llm ?? new FakeLlm() })
  } catch (e) {
    // An app that never started leaves no copy behind.
    await raw.$disconnect()
    await copy.drop()
    throw e
  }
  const { app, services } = started
  const server = app.listen(0)
  await new Promise((r) => server.once('listening', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    url,
    /** The copy's database URL. */
    databaseUrl: copy.url,
    db,
    services,
    client: () => new Client(url),
    as: async (email: string) => {
      const c = new Client(url)
      await c.login(email)
      return c
    },
    close: async () => {
      await new Promise((r) => server.close(r))
      // The client the test wrapped shares the base client's connections, which $disconnect() closes; then the copy goes.
      await raw.$disconnect()
      await copy.drop()
    },
  }
}

export const password = (email: string) => [...DEMO_ACCOUNTS, ...TEST_ACCOUNTS].find((a) => a.email === email)!.password
export const EMAIL = {
  /** The only demo account: every role, signing in as the HR business partner of all four sites. */
  hrbp: 'jordan.ellery@example.com',
  // Test-only accounts with one role each (seeded when APP_ENV=test).
  /** Carrow and Dunmore. */
  hrbp2: 'priya.raman@example.com',
  /** Mortgage Servicing and Deposit Account Services. */
  manager: 'sam.whitlock@example.com',
  /** Card Fraud Detection. */
  managerD: 'dana.okafor@example.com',
  /** Digital Wallet Support. */
  managerQQ: 'luis.ortega@example.com',
  leader: 'avery.lindqvist@example.com',
  reviewer: 'morgan.adeyemi@example.com',
  admin: 'riley.tanaka@example.com',
}

/** Adds a one-role account straight to a test database (the app itself adds none, D35); returns its id and password. */
export async function addAccount(db: Db, a: { name: string; email: string; role: Role; unitIds?: string[]; teamIds?: string[] }) {
  const pw = `Test-${randomUUID()}`
  const u = await db.user.create({ data: { name: a.name, email: a.email, role: a.role, passwordHash: await bcrypt.hash(pw, 4) } })
  for (const unitId of a.unitIds ?? []) await db.userUnit.create({ data: { userId: u.id, unitId } })
  for (const teamId of a.teamIds ?? []) await db.managerTeam.create({ data: { userId: u.id, teamId } })
  return { id: u.id, email: u.email, password: pw }
}

export interface Res<T = any> {
  status: number
  json: T
  headers: Headers
  text: string
}

/** Minimal HTTP client with a cookie jar. */
export class Client {
  cookie = ''
  constructor(readonly base: string) {}
  async req<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res<T>> {
    const res = await fetch(this.base + path, {
      method,
      redirect: 'manual',
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.getSetCookie?.() ?? []
    for (const c of set) {
      const pair = c.split(';')[0]
      if (pair.startsWith('impactloop.sid=')) this.cookie = pair.endsWith('=') ? '' : pair
    }
    const text = await res.text()
    let json: any = null
    try {
      json = JSON.parse(text)
    } catch {
      /* not JSON */
    }
    return { status: res.status, json, headers: res.headers, text }
  }
  get<T = any>(path: string) {
    return this.req<T>('GET', path)
  }
  post<T = any>(path: string, body?: unknown) {
    return this.req<T>('POST', path, body ?? {})
  }
  patch<T = any>(path: string, body: unknown) {
    return this.req<T>('PATCH', path, body)
  }
  delete<T = any>(path: string) {
    return this.req<T>('DELETE', path)
  }
  async login(email: string, pw = password(email), accept = true) {
    const r = await this.post('/api/auth/login', { email, password: pw })
    if (r.status !== 200) throw new Error(`login ${email} failed: ${r.status}`)
    if (accept) await this.post('/api/auth/accept-notice')
    return r
  }
}
