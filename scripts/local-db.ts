// The local PostgreSQL that development and the tests run on: PostgreSQL 18, the version Neon runs in production, from the
// embedded-postgres package's binaries, so it needs no install, no admin rights and no Docker. Its data lives in db/pgdata
// (gitignored) and it listens on this computer only (127.0.0.1:54329), with trust sign-in, like a local SQLite file.
// Usage: npx tsx scripts/local-db.ts <start|stop|status|ensure>   (npm run db:start, db:stop, db:status)
//   ensure: when DATABASE_URL names the local cluster, start it if needed and create that database if it is missing;
//   npm run dev and npm start run it first. A DATABASE_URL elsewhere (Neon) is left alone.
//
// The server runs detached under pg_ctl, which also makes Windows start it with a restricted token (PostgreSQL refuses to
// run elevated), so it outlives the command that started it, as a database service does: npm run db:stop stops it. The
// package's own start()/stop() are not used: on Windows they force-kill the server and leave it in crash recovery.
import { spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOCAL_DATABASE_URL, LOCAL_PG_PORT, loadEnv } from '../server/env'
import { createDatabase, databaseExists, databaseName, isLocalUrl } from './db-admin'

export const LOCAL_PG_DATA = resolve('db', 'pgdata')
const LOG = resolve('db', 'pgdata.log')
// Neon's defaults (checked on the production database): UTF8, the builtin C.UTF-8 collation (code-point order, the order
// SQLite's BINARY collation gave) and GMT. libc "C.UTF-8" does not exist on Windows; the builtin provider is the same everywhere.
const INITDB_FLAGS = ['-U', 'postgres', '--auth=trust', '--encoding=UTF8', '--locale-provider=builtin', '--builtin-locale=C.UTF-8', '--locale=C', '--no-instructions']
// On this computer only: TCP on localhost and no Unix socket (macOS and Linux would otherwise open one in /tmp). Sign-in is
// trust, as for a local SQLite file, so any program run on this computer can use it: fine on a personal machine, not on a
// shared one (DEPLOYMENT.md).
const SETTINGS = `\n# ImpactLoop (scripts/local-db.ts): as Neon runs, on this computer only.\nport = ${LOCAL_PG_PORT}\nlisten_addresses = 'localhost'\nunix_socket_directories = ''\ntimezone = 'GMT'\nlog_timezone = 'GMT'\nmax_connections = 200\n`

async function binaries(): Promise<{ initdb: string; pg_ctl: string }> {
  const platform = process.platform === 'win32' ? 'windows' : process.platform
  try {
    return await import(`@embedded-postgres/${platform}-${process.arch}`)
  } catch {
    throw new Error(`No PostgreSQL binaries for ${platform}-${process.arch}: run npm install (embedded-postgres ships Windows x64, macOS and Linux builds).`)
  }
}

/** Runs a binary with its output in a temporary file: a server started by pg_ctl would inherit a pipe and keep spawnSync waiting. */
function run(bin: string, args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'impactloop-pg-'))
  const file = join(dir, 'out.txt')
  const fd = openSync(file, 'w')
  try {
    const r = spawnSync(bin, args, { stdio: ['ignore', fd, fd], windowsHide: true })
    return { code: r.status, text: readFileSync(file, 'utf8').trim() }
  } finally {
    closeSync(fd)
    rmSync(dir, { recursive: true, force: true })
  }
}

async function initCluster() {
  if (existsSync(join(LOCAL_PG_DATA, 'PG_VERSION'))) return false
  const { initdb } = await binaries()
  mkdirSync(resolve('db'), { recursive: true })
  const r = run(initdb, ['-D', LOCAL_PG_DATA, ...INITDB_FLAGS])
  if (r.code !== 0) throw new Error(`initdb failed (exit ${r.code}):\n${r.text}`)
  appendFileSync(join(LOCAL_PG_DATA, 'postgresql.conf'), SETTINGS)
  return true
}

/** pg_ctl status: running (exit 0) or not (3, which a stale postmaster.pid left by a crash also gives). */
export async function status() {
  if (!existsSync(join(LOCAL_PG_DATA, 'PG_VERSION'))) return { running: false, initialised: false, pid: null as number | null }
  const { pg_ctl } = await binaries()
  const r = run(pg_ctl, ['status', '-D', LOCAL_PG_DATA])
  const pidFile = join(LOCAL_PG_DATA, 'postmaster.pid')
  const pid = r.code === 0 && existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8').split(/\r?\n/)[0]) : null
  return { running: r.code === 0, initialised: true, pid }
}

export async function start() {
  const created = await initCluster()
  if ((await status()).running) return 'already running'
  // Never start blindly: on Windows a second start waits 30 s on the running server's log file before failing.
  const { pg_ctl } = await binaries()
  const r = run(pg_ctl, ['start', '-D', LOCAL_PG_DATA, '-l', LOG, '-w', '-t', '60'])
  if (r.code !== 0) throw new Error(`pg_ctl start failed (exit ${r.code}): ${r.text}\n${existsSync(LOG) ? readFileSync(LOG, 'utf8').slice(-1500) : ''}`)
  return created ? 'initialised and started' : 'started'
}

export async function stop() {
  if (!(await status()).running) return 'not running'
  const { pg_ctl } = await binaries()
  const r = run(pg_ctl, ['stop', '-D', LOCAL_PG_DATA, '-m', 'fast', '-w', '-t', '60'])
  if (r.code !== 0) throw new Error(`pg_ctl stop failed (exit ${r.code}): ${r.text}`)
  return 'stopped'
}

/** True when the URL is a database on this computer's local cluster (any database name). */
export function isLocalCluster(url: string) {
  if (!isLocalUrl(url)) return false
  try {
    return Number(new URL(url).port || 5432) === LOCAL_PG_PORT
  } catch {
    return false
  }
}

/**
 * Starts the local cluster when `url` names it and creates that database if it is missing. Returns what it did, or null
 * when the URL names another server, which is left alone.
 */
export async function ensureLocalDatabase(url = process.env.DATABASE_URL || LOCAL_DATABASE_URL) {
  if (!isLocalCluster(url)) return null
  const started = await start()
  let created = false
  if (!(await databaseExists(url))) {
    await createDatabase(url)
    created = true
  }
  return { started, database: databaseName(url), created }
}

const commands: Record<string, () => Promise<void>> = {
  start: async () => console.log(`Local PostgreSQL ${await start()} on 127.0.0.1:${LOCAL_PG_PORT} (data in db/pgdata).`),
  stop: async () => console.log(`Local PostgreSQL ${await stop()}.`),
  status: async () => {
    const s = await status()
    console.log(s.running ? `Local PostgreSQL is running on 127.0.0.1:${LOCAL_PG_PORT} (PID ${s.pid}).` : s.initialised ? 'Local PostgreSQL is stopped (npm run db:start).' : 'Local PostgreSQL is not set up yet (npm run setup).')
  },
  ensure: async () => {
    loadEnv()
    const url = process.env.DATABASE_URL || LOCAL_DATABASE_URL
    const r = await ensureLocalDatabase(url)
    if (!r) return console.log('DATABASE_URL names a database that is not on the local cluster; nothing to start.')
    if (r.started !== 'already running') console.log(`Local PostgreSQL ${r.started} on 127.0.0.1:${LOCAL_PG_PORT}.`)
    if (r.created) console.log(`Created the empty database ${r.database}. Run "npm run reset-db" (or "npm run db:migrate" then "npm run db:seed") to fill it.`)
  },
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = commands[process.argv[2] ?? '']
  if (!cmd) {
    console.error(`Usage: npx tsx scripts/local-db.ts <${Object.keys(commands).join('|')}>`)
    process.exit(2)
  }
  try {
    await cmd()
  } catch (e) {
    console.error((e as Error).message)
    process.exit(1)
  }
}
