// Database housekeeping for scripts and tests: create, copy, drop and empty PostgreSQL databases, the way the SQLite setup
// copied and deleted files. A copy is CREATE DATABASE ... TEMPLATE, which PostgreSQL makes from the files on disk, so a
// seeded template is copied in well under a second (ids, sequences and row order included). Names are checked against a
// strict pattern before they reach SQL, and nothing here prints a URL's password (maskUrl).
import pg from 'pg'
import { maskUrl, poolUrl } from '../server/pg-url'

export { maskUrl }

const NAME = /^[a-z][a-z0-9_]{0,62}$/

/** The database a URL names. */
export const databaseName = (url: string) => decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))

/** The same server and credentials, another database. */
export function withDatabase(url: string, name: string) {
  const u = new URL(url)
  u.pathname = `/${name}`
  return u.toString()
}

/** True for a database on this computer. */
export function isLocalUrl(url: string) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

function checkedName(url: string) {
  const name = databaseName(url)
  if (!NAME.test(name)) throw new Error(`"${name}" is not a database name these scripts use (lowercase letters, digits and underscores).`)
  return name
}

/** Runs statements on the server's maintenance database (postgres), outside any transaction, as CREATE and DROP DATABASE need. */
async function onServer<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: poolUrl(withDatabase(url, 'postgres')) })
  await c.connect()
  try {
    return await fn(c)
  } finally {
    await c.end()
  }
}

export async function databaseExists(url: string) {
  const name = checkedName(url)
  return onServer(url, async (c) => (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount === 1)
}

/** Creates the database the URL names, empty or as a copy of `template` (a database on the same server with no open session). */
export async function createDatabase(url: string, template?: string) {
  const name = checkedName(url)
  if (template !== undefined && !NAME.test(template)) throw new Error(`"${template}" is not a database name these scripts use.`)
  await onServer(url, (c) => c.query(`CREATE DATABASE "${name}"${template ? ` TEMPLATE "${template}"` : ''}`))
}

/** Drops the database the URL names, closing any session still on it. */
export async function dropDatabase(url: string) {
  const name = checkedName(url)
  await onServer(url, (c) => c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`))
}

/** The databases on the URL's server whose names start with `prefix`. */
export async function listDatabases(url: string, prefix: string) {
  return onServer(url, async (c) => (await c.query<{ datname: string }>('SELECT datname FROM pg_database WHERE starts_with(datname, $1) ORDER BY datname', [prefix])).rows.map((r) => r.datname))
}

/** Sets or reads a database's comment, which the integration setup uses to remember what its template was built from. */
export async function setDatabaseComment(url: string, comment: string) {
  const name = checkedName(url)
  await onServer(url, (c) => c.query(`COMMENT ON DATABASE "${name}" IS ${pg.escapeLiteral(comment)}`))
}
export async function databaseComment(url: string) {
  const name = checkedName(url)
  return onServer(url, async (c) => (await c.query<{ comment: string | null }>('SELECT shobj_description(oid, $2) AS comment FROM pg_database WHERE datname = $1', [name, 'pg_database'])).rows[0]?.comment ?? null)
}

/**
 * Empties a database in place: drops and recreates its public schema, so tables, data and sequences all go. For a server
 * where dropping the whole database is not ours to do (Neon's neondb); migrations then rebuild the schema.
 */
export async function resetSchema(url: string) {
  const c = new pg.Client({ connectionString: poolUrl(url) })
  await c.connect()
  try {
    await c.query('DROP SCHEMA IF EXISTS public CASCADE')
    await c.query('CREATE SCHEMA public')
  } finally {
    await c.end()
  }
}
