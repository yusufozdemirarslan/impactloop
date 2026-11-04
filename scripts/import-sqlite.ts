// Moves a local SQLite database (ImpactLoop's database before PostgreSQL) into the PostgreSQL database DATABASE_URL names:
// every table and row as it was, so a local install keeps its own conversations, summaries and logs after the move.
// Usage: npx tsx scripts/import-sqlite.ts db/impactloop.db
// The SQLite file is only read. The target must be migrated and empty (npm run db:migrate on a new database), and the
// whole copy is one transaction, so it lands complete or not at all. Afterwards each id sequence continues from the
// largest id copied. Uses Node's built-in SQLite reader, so no SQLite package is needed.
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import pg from 'pg'
import { LOCAL_DATABASE_URL, loadEnv } from '../server/env'
import { poolUrl } from '../server/pg-url'
import { databaseName, isLocalUrl, maskUrl } from './db-admin'

loadEnv()
const file = process.argv[2]
if (!file || !existsSync(file)) {
  console.error('Usage: npx tsx scripts/import-sqlite.ts <file.db>   (into the empty, migrated database DATABASE_URL names)')
  process.exit(1)
}
const url = process.env.DATABASE_URL || LOCAL_DATABASE_URL
const target = isLocalUrl(url) ? `${databaseName(url)} on this computer` : maskUrl(url)
const lite = new DatabaseSync(file, { readOnly: true })
const client = new pg.Client({ connectionString: poolUrl(url) })
await client.connect()

type Column = { name: string; type: string }
const tables = (await client.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`)).rows.map((r) => r.table_name)
const columns = new Map<string, Column[]>()
for (const t of tables) {
  const rows = (await client.query<{ column_name: string; data_type: string }>(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [t])).rows
  columns.set(t, rows.map((r) => ({ name: r.column_name, type: r.data_type })))
}

// Parents before children, from the foreign keys.
const deps = new Map<string, Set<string>>(tables.map((t) => [t, new Set<string>()]))
for (const r of (
  await client.query<{ child: string; parent: string }>(
    `SELECT tc.table_name AS child, ccu.table_name AS parent FROM information_schema.table_constraints tc
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`,
  )
).rows)
  if (r.child !== r.parent) deps.get(r.child)?.add(r.parent)
const order: string[] = []
const visit = (t: string, path = new Set<string>()) => {
  if (order.includes(t) || path.has(t)) return
  path.add(t)
  for (const p of deps.get(t) ?? []) visit(p, path)
  order.push(t)
}
tables.forEach((t) => visit(t))

const liteTables = new Set((lite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((r) => r.name))
const filled: string[] = []
for (const t of tables) if (Number((await client.query(`SELECT count(*) AS n FROM "${t}"`)).rows[0].n) > 0) filled.push(t)
if (filled.length) {
  console.error(`${target} is not empty (${filled.join(', ')}). Import into a new, migrated database.`)
  process.exit(1)
}

/**
 * SQLite kept booleans as 0/1 and timestamps as ISO text (or epoch milliseconds); PostgreSQL gets them as UTC text. A
 * timestamp with no zone (SQLite's CURRENT_TIMESTAMP form) is UTC, as SQLite meant it. Text arrives as its bytes (see
 * the SELECT below), because Node's SQLite reader cuts a text value at its first NUL; PostgreSQL cannot store NUL, so it
 * is dropped and the rest is kept.
 */
function convert(v: unknown, type: string) {
  if (v === null || v === undefined) return null
  if (type === 'boolean') return v === 1 || v === 1n || v === true || v === '1' || v === 'true'
  if (type.startsWith('timestamp')) {
    const text = String(v)
    const zoneless = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)
    const d = typeof v === 'number' || typeof v === 'bigint' ? new Date(Number(v)) : new Date(zoneless ? `${text.replace(' ', 'T')}Z` : text)
    if (Number.isNaN(d.getTime())) throw new Error(`Unreadable timestamp ${text}`)
    return d.toISOString().replace('T', ' ').replace('Z', '')
  }
  if (type === 'integer' || type === 'double precision' || type === 'bigint') return Number(v)
  const text = v instanceof Uint8Array ? Buffer.from(v).toString('utf8') : v
  return typeof text === 'string' ? text.replaceAll('\0', '') : text
}

/** Where SQLite's AUTOINCREMENT would go on, per table: past the largest id it ever gave, deleted ones included. */
const sqliteSequence = new Map<string, number>()
if (liteTables.has('sqlite_sequence')) for (const r of lite.prepare('SELECT name, seq FROM sqlite_sequence').all() as { name: string; seq: number }[]) sqliteSequence.set(r.name, Number(r.seq))

const copied: string[] = []
await client.query('BEGIN')
try {
  for (const t of order) {
    if (!liteTables.has(t)) continue
    const liteCols = new Set((lite.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map((c) => c.name))
    const cols = columns.get(t)!.filter((c) => liteCols.has(c.name))
    // Text columns are read as their bytes, so nothing after a NUL is lost (convert decodes them).
    const select = cols.map((c) => (c.type === 'text' ? `CAST("${c.name}" AS BLOB) AS "${c.name}"` : `"${c.name}"`)).join(', ')
    const rows = lite.prepare(`SELECT ${select} FROM "${t}"`).all() as Record<string, unknown>[]
    const perStatement = Math.max(1, Math.floor(30_000 / cols.length))
    for (let i = 0; i < rows.length; i += perStatement) {
      const chunk = rows.slice(i, i + perStatement)
      const values: unknown[] = []
      const tuples = chunk.map((row) => `(${cols.map((c) => (values.push(convert(row[c.name], c.type)), `$${values.length}`)).join(', ')})`)
      await client.query(`INSERT INTO "${t}" (${cols.map((c) => `"${c.name}"`).join(', ')}) VALUES ${tuples.join(', ')}`, values)
    }
    copied.push(`${t} ${rows.length}`)
  }
  // Each id sequence goes on where SQLite's AUTOINCREMENT would have: past the largest id it ever gave out (deleted ones
  // included, from sqlite_sequence) and past every id copied, so no id is given out twice.
  for (const t of tables) {
    for (const c of columns.get(t)!) {
      const seq = (await client.query<{ s: string | null }>('SELECT pg_get_serial_sequence($1, $2) AS s', [`"${t}"`, c.name])).rows[0].s
      if (!seq) continue
      const max = Number((await client.query(`SELECT COALESCE(MAX("${c.name}"), 0) AS n FROM "${t}"`)).rows[0].n)
      const last = Math.max(max, sqliteSequence.get(t) ?? 0)
      await client.query('SELECT setval($1, $2, $3)', [seq, Math.max(last, 1), last > 0])
    }
  }
  await client.query('COMMIT')
} catch (e) {
  await client.query('ROLLBACK')
  throw e
} finally {
  await client.end()
  lite.close()
}
console.log(`Imported ${file} into ${target}: ${copied.join(', ')}.`)
