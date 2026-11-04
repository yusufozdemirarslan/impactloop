// Prisma client over PostgreSQL through node-postgres: Neon's pooled connection in production (DEPLOYMENT.md), the local
// cluster in development and tests (scripts/local-db.ts). One pool per client; on Vercel, attachDatabasePool releases its
// idle connections before a function instance is suspended, so nothing leaks between invocations.
import { PrismaPg } from '@prisma/adapter-pg'
import { attachDatabasePool } from '@vercel/functions'
import { Pool } from 'pg'
import { PrismaClient } from '../generated/prisma/client'
import { LOCAL_DATABASE_URL } from './env'
import { poolUrl } from './pg-url'

export type Db = PrismaClient

export function createDb(url = process.env.DATABASE_URL || LOCAL_DATABASE_URL): Db {
  if (url.startsWith('file:')) throw new Error(`DATABASE_URL names a SQLite file, but ImpactLoop now runs on PostgreSQL (${LOCAL_DATABASE_URL} locally).`)
  const pool = new Pool({
    connectionString: poolUrl(url),
    // Small per instance on Vercel (Neon's pooler takes the fan-out); Prisma's own default of 10 elsewhere.
    max: process.env.VERCEL ? 5 : 10,
    // Vercel's guidance for Fluid compute: a short idle timeout, so an instance holds no idle connection for long.
    idleTimeoutMillis: 5_000,
    // Long enough for a Neon compute to wake from scale-to-zero; node-postgres would otherwise wait forever.
    connectionTimeoutMillis: 15_000,
  })
  attachDatabasePool(pool)
  return new PrismaClient({
    // $disconnect() also ends the pool, so scripts and tests leave no connection behind (a database being copied or
    // dropped must have none).
    adapter: new PrismaPg(pool, { disposeExternalPool: true }),
    // Every statement is a network round trip now; the defaults (2 s to start, 5 s to finish) are tight for a quarter
    // load's hundred-odd statements or a compute waking up.
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
  })
}
