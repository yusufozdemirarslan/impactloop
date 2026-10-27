// Prisma client over SQLite. Moving to Postgres is a configuration change: set the schema
// provider, point DATABASE_URL at the server, and swap this adapter for @prisma/adapter-pg.
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { PrismaClient } from '../generated/prisma/client'

export type Db = PrismaClient

export function createDb(url = process.env.DATABASE_URL ?? 'file:./db/impactloop.db'): Db {
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) })
}
