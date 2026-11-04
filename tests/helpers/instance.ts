// Another server instance on a database, as the deployed app runs on as many serverless instances as its traffic needs
// (DEPLOYMENT.md): its own Express app, Passport, in-memory limiters and database client, sharing only what the database
// holds (sessions, the AI request counts, the data revision). Also serves an app on a database that is missing or down.
import type { AddressInfo } from 'node:net'
import { createApp } from '../../server/app'
import type { LlmClient } from '../../server/agent/llm'
import { createDb, type Db } from '../../server/db'
import type { Config } from '../../server/env'
import { Client } from './app'
import { FakeLlm } from './fake-llm'

/** Serves an app on `databaseUrl`, which this helper never creates or drops; close() stops it and disconnects. */
export async function serveInstance(databaseUrl: string, cfg: Config, opts: { llm?: LlmClient; wrapDb?: (db: Db) => Db } = {}) {
  const raw = createDb(databaseUrl)
  const db = opts.wrapDb ? opts.wrapDb(raw) : raw
  let started
  try {
    started = await createApp({ db, cfg: { ...cfg, databaseUrl }, mode: 'test', llm: opts.llm ?? new FakeLlm() })
  } catch (e) {
    await raw.$disconnect()
    throw e
  }
  const server = started.app.listen(0)
  await new Promise((r) => server.once('listening', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    url,
    db,
    services: started.services,
    /** A client of this instance, optionally carrying a session cookie another instance set. */
    client: (cookie = '') => Object.assign(new Client(url), { cookie }),
    close: async () => {
      await new Promise((r) => server.close(r))
      await raw.$disconnect()
    },
  }
}
