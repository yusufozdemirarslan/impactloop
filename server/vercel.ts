// The Vercel Function: the whole Express app, API and every page, as npm start runs it, built by scripts/vercel-build.ts
// into one bundle. Vercel's CDN serves the built assets; every other path reaches this app, so the sign-in redirects, the
// 403/404 pages and no-store work as they do locally. Configuration comes from the project's environment variables
// (DEPLOYMENT.md); there is no .env on Vercel.
import { createApp } from './app'
import { createDb } from './db'
import { config } from './env'

const cfg = config()
const db = createDb(cfg.databaseUrl)
const { app } = await createApp({ db, cfg, mode: 'prod' })

export default app
