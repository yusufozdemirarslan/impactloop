// Starts the real Express app in-process against a private copy of the seeded test database.
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { createApp } from '../../server/app'
import type { LlmClient } from '../../server/agent/llm'
import { createDb } from '../../server/db'
import { config } from '../../server/env'
import { DEMO_ACCOUNTS, TEST_ACCOUNTS } from '../../server/services/accounts'
import { FakeLlm } from './fake-llm'

export const TEMPLATE_DB = 'db/test-template.db'

export async function startApp(opts: { llm?: LlmClient } = {}) {
  if (!existsSync(TEMPLATE_DB)) throw new Error('Missing db/test-template.db: the integration global setup creates it.')
  const file = `db/test-${randomUUID().slice(0, 8)}.db`
  copyFileSync(TEMPLATE_DB, file)
  const db = createDb(`file:./${file}`)
  const cfg = { ...config(), appEnv: 'test' as const, sessionSecret: 'integration-test-secret-0123456789' }
  const { app, services } = await createApp({ db, cfg, mode: 'test', llm: opts.llm ?? new FakeLlm() })
  const server = app.listen(0)
  await new Promise((r) => server.once('listening', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    url,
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
      await db.$disconnect()
      for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f, { force: true })
    },
  }
}

export const password = (email: string) => [...DEMO_ACCOUNTS, ...TEST_ACCOUNTS].find((a) => a.email === email)!.password
export const EMAIL = {
  /** Demo account: all four sites. */
  hrbp: 'jordan.ellery@example.com',
  /** Test-only: Carrow and Dunmore. */
  hrbp2: 'priya.raman@example.com',
  manager: 'sam.whitlock@example.com',
  /** Test-only: Team D. */
  managerD: 'dana.okafor@example.com',
  /** Test-only: Team QQ. */
  managerQQ: 'luis.ortega@example.com',
  leader: 'avery.lindqvist@example.com',
  reviewer: 'morgan.adeyemi@example.com',
  admin: 'riley.tanaka@example.com',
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
