// Starts ImpactLoop: npm run dev (Vite middleware, hot reload) or npm start (production build).
import { createServer } from 'node:http'
import { createApp } from './app'
import { createDb } from './db'
import { config, loadEnv } from './env'

loadEnv()
const cfg = config()
const mode = process.argv.includes('--prod') ? 'prod' : 'dev'
const db = createDb(cfg.databaseUrl)
const server = createServer()
const { app } = await createApp({ db, cfg, mode, httpServer: server })
server.on('request', app)
// Development serves source files through Vite, so it listens on this computer only (HOST overrides).
const host = process.env.HOST ?? (mode === 'dev' ? '127.0.0.1' : undefined)
server.listen(cfg.port, host, () => {
  console.log(`ImpactLoop (${mode === 'prod' ? 'production build' : 'development'}) running at http://localhost:${cfg.port}`)
  if (!cfg.azureKey) console.log('GW_AZURE_OPENAI_KEY is not set: Ask is paused; every other screen works.')
})
const stop = async () => {
  server.close()
  await db.$disconnect()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
