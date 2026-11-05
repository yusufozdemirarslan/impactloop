// Security review: in development the server mounts Vite, which serves files from the project folder.
// It must serve the client's source, never the database, the data folder or the server's code.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../server/app'
import { createDb, type Db } from '../../server/db'
import { config } from '../../server/env'
import { FakeLlm } from '../helpers/fake-llm'
import { templateCopy } from '../helpers/app'

let copy: Awaited<ReturnType<typeof templateCopy>> | undefined
let db: Db | undefined
let server: Server
let url = ''
/** This test's own database folder in the local cluster's data (db/pgdata/base/<oid>). */
let ownFolder = ''

beforeAll(async () => {
  copy = await templateCopy()
  db = createDb(copy.url)
  const [{ oid }] = await db.$queryRawUnsafe<{ oid: string }[]>('SELECT oid::text AS oid FROM pg_database WHERE datname = current_database()')
  ownFolder = `db/pgdata/base/${oid}`
  server = createServer()
  const { app } = await createApp({ db, cfg: { ...config(), appEnv: 'test', seedProfile: 'test', databaseUrl: copy.url, sessionSecret: 'dev-server-test-secret-0123456789' }, mode: 'dev', llm: new FakeLlm(), httpServer: server })
  server.on('request', app)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}, 60_000)
afterAll(async () => {
  await new Promise((r) => server?.close(r))
  await db?.$disconnect()
  await copy?.drop()
})

describe('the landing page in development', () => {
  it('is served at / with every value filled in, its notes left out, and its style sheet and pictures', async () => {
    const r = await fetch(`${url}/`)
    expect(r.status).toBe(200)
    const html = await r.text()
    expect(html).toContain('<h1 id="hero-title"')
    expect(html).not.toMatch(/\{\{\w+\}\}|<!--/)
    // Each answers itself: a missing file would be sent on to sign-in (302), so redirects are not followed.
    const css = await fetch(`${url}/src/landing/landing.css`, { headers: { accept: 'text/css' }, redirect: 'manual' })
    expect(css.status).toBe(200)
    expect(css.headers.get('content-type')).toMatch(/^text\/css/)
    const picture = await fetch(`${url}/src/landing/img/hero-verdict-1x.webp`, { redirect: 'manual' })
    expect(picture.status).toBe(200)
    expect(picture.headers.get('content-type')).toMatch(/^image\/webp/)
  })
})

describe('development server file access', () => {
  it('serves the client source', async () => {
    const r = await fetch(`${url}/src/main.tsx`)
    expect(r.status).toBe(200)
    expect(await r.text()).toMatch(/createRoot|react/i)
  })

  it('never serves the database, the data folder, the server code or the environment file', async () => {
    const root = process.cwd().replace(/\\/g, '/')
    const paths = [
      // The local PostgreSQL cluster's files (scripts/local-db.ts): its settings, its log and this test's own database.
      '/db/pgdata/PG_VERSION',
      '/db/pgdata/postgresql.conf',
      '/db/pgdata/pg_hba.conf',
      `/${ownFolder}/PG_VERSION`,
      '/db/pgdata.log',
      // SQLite files from before PostgreSQL, which an install that moved still has on disk.
      '/db/impactloop.db',
      '/db/test-template.db',
      '/data/ground_truth.json',
      '/server/auth.ts',
      '/server/env.ts',
      '/.env',
      '/package.json',
      '/_cache/API/api.md',
      `/@fs/${root}/db/pgdata/postgresql.conf`,
      `/@fs/${root}/${ownFolder}/PG_VERSION`,
      `/@fs/${root}/db/test-template.db`,
    ]
    for (const path of paths) {
      const r = await fetch(`${url}${path}`, { redirect: 'manual' })
      const body = r.status === 200 ? await r.text() : ''
      expect(r.status === 200 && !/^<!doctype html/i.test(body.trim()), `${path} answered ${r.status}`).toBe(false)
      expect(body, path).not.toMatch(/SQLite format 3|listen_addresses|PostgreSQL Client Authentication|passwordHash|GW_AZURE_OPENAI_KEY|planted/)
    }
  })
})
