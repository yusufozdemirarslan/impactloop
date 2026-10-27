// Security review: in development the server mounts Vite, which serves files from the project folder.
// It must serve the client's source, never the database, the data folder or the server's code.
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../server/app'
import { createDb } from '../../server/db'
import { config } from '../../server/env'
import { FakeLlm } from '../helpers/fake-llm'
import { TEMPLATE_DB } from '../helpers/app'

const file = `db/test-${randomUUID().slice(0, 8)}.db`
const db = (() => {
  copyFileSync(TEMPLATE_DB, file)
  return createDb(`file:./${file}`)
})()
let server: Server
let url = ''

beforeAll(async () => {
  server = createServer()
  const { app } = await createApp({ db, cfg: { ...config(), appEnv: 'test', sessionSecret: 'dev-server-test-secret-0123456789' }, mode: 'dev', llm: new FakeLlm(), httpServer: server })
  server.on('request', app)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}, 60_000)
afterAll(async () => {
  await new Promise((r) => server?.close(r))
  await db.$disconnect()
  for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f, { force: true })
})

describe('development server file access', () => {
  it('serves the client source', async () => {
    const r = await fetch(`${url}/src/main.tsx`)
    expect(r.status).toBe(200)
    expect(await r.text()).toMatch(/createRoot|react/i)
  })

  it('never serves the database, the data folder, the server code or the environment file', async () => {
    for (const path of ['/db/impactloop.db', `/${file}`, '/db/test-template.db', '/data/ground_truth.json', '/server/auth.ts', '/server/env.ts', '/.env', '/package.json', '/_cache/API/api.md', '/@fs/' + process.cwd().replace(/\\/g, '/') + '/db/test-template.db']) {
      const r = await fetch(`${url}${path}`, { redirect: 'manual' })
      const body = r.status === 200 ? await r.text() : ''
      expect(r.status === 200 && !/^<!doctype html/i.test(body.trim()), `${path} answered ${r.status}`).toBe(false)
      expect(body, path).not.toMatch(/SQLite format 3|passwordHash|GW_AZURE_OPENAI_KEY|planted/)
    }
  })
})
