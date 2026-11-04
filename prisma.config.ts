import { existsSync } from 'node:fs'
import { defineConfig } from 'prisma/config'
import { LOCAL_DATABASE_URL } from './server/env'

if (existsSync('.env')) process.loadEnvFile('.env')

// The Prisma CLI (migrate deploy, migrate diff) needs a direct connection: Neon's pooled URL (DATABASE_URL on Vercel)
// cannot hold the advisory lock migrations take, so DATABASE_URL_UNPOOLED wins when it is set. Locally DATABASE_URL names
// the local cluster (scripts/local-db.ts). The app itself connects through server/db.ts.
export default defineConfig({
  schema: 'db/schema.prisma',
  migrations: { path: 'db/migrations' },
  datasource: { url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || LOCAL_DATABASE_URL },
})
