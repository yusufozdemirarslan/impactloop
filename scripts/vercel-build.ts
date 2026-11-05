// The Vercel build (npm run vercel-build, the project's Build Command): Vercel runs it in the cloud for every deployment,
// after npm ci (whose postinstall generates the Prisma client). It writes the Build Output API layout that Vercel deploys
// as it is (https://vercel.com/docs/build-output-api):
//   .vercel/output/static/                Vite's hashed assets and public/ files, served by Vercel's CDN. No index.html or
//                                          landing.html: every page goes through the server, so the landing page's Sign in or
//                                          Open app, sign-in redirects, the 403/404 pages and no-store behave as they do
//                                          locally (server/app.ts, server/landing.ts).
//   .vercel/output/functions/index.func/  one Vercel Function: the Express app (server/vercel.ts) bundled by esbuild into
//                                          index.mjs, plus the files it reads at run time: the page shell (dist/index.html),
//                                          the landing page's template (dist/landing.html), data/ (the data guide, prepared
//                                          quarters, an admin reset, the Q12 notice) and the summary fonts.
//   .vercel/output/config.json            routes: immutable caching for /assets, then the CDN's files, then the function.
// On a production deployment it first applies pending migrations to the production database (DATABASE_URL_UNPOOLED).
// It runs locally too (npm run vercel-build) and builds into .vercel/ only, leaving dist/ to npm start and the tests.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'
import { SUMMARY_FONT_FILES } from '../server/routes/summaries'

const OUT = join('.vercel', 'output')
const CLIENT = join('.vercel', 'build', 'client')
const FUNC = join(OUT, 'functions', 'index.func')
/** Hobby's longest allowed run (https://vercel.com/docs/functions/limitations); AI requests stop earlier (server/agent/llm.ts). */
const MAX_DURATION = 300
const BUNDLE_LIMIT_MB = 250

function run(cmd: string, env: NodeJS.ProcessEnv = process.env) {
  console.log(`\n> ${cmd}`)
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env })
  if (r.status !== 0) throw new Error(`"${cmd}" failed (exit ${r.status}).`)
}

function sizeOf(path: string): number {
  const s = statSync(path)
  return s.isDirectory() ? readdirSync(path).reduce((n, f) => n + sizeOf(join(path, f)), 0) : s.size
}

const started = Date.now()
rmSync(OUT, { recursive: true, force: true })
rmSync(join('.vercel', 'build'), { recursive: true, force: true })

// 1. The Prisma client, freshly generated on Vercel (npm ci's postinstall made it too). A local run keeps the one in
//    generated/, which running servers and tests may be reading.
if (process.env.VERCEL) run('npx prisma generate')

// 2. Migrations, on production deployments only: previews share the production database (one Neon database, no
//    per-deployment branches), and a preview must never change its schema. The Prisma CLI uses the direct connection.
if (process.env.VERCEL_ENV === 'production') {
  if (!process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) throw new Error('No database URL: connect the Neon database to this project (DEPLOYMENT.md).')
  run('npx prisma migrate deploy')
} else console.log(`\nMigrations skipped (VERCEL_ENV=${process.env.VERCEL_ENV ?? 'unset'}): only production deployments migrate the database.`)

// 3. The client, into .vercel/ so the local dist/ (npm start, the test servers) is never rebuilt under a running server.
run(`npx vite build --outDir ${CLIENT} --emptyOutDir --logLevel warn`)
mkdirSync(join(OUT, 'static'), { recursive: true })
const PAGES = ['index.html', 'landing.html']
for (const entry of readdirSync(CLIENT)) if (!PAGES.includes(entry)) cpSync(join(CLIENT, entry), join(OUT, 'static', entry), { recursive: true })

// 4. The server, as one ES module. CommonJS packages bundled into it get a require() and __dirname of their own; vite is
//    only imported by the dev server (server/app.ts) and pg-native is pg's optional native driver, so both stay out.
const result = await build({
  entryPoints: ['server/vercel.ts'],
  outfile: join(FUNC, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  external: ['vite', 'pg-native'],
  banner: {
    js: [
      "import { createRequire as __impactloopCreateRequire } from 'node:module';",
      "import { fileURLToPath as __impactloopFileURLToPath } from 'node:url';",
      "import { dirname as __impactloopDirname } from 'node:path';",
      'const require = __impactloopCreateRequire(import.meta.url);',
      'const __filename = __impactloopFileURLToPath(import.meta.url);',
      'const __dirname = __impactloopDirname(__filename);',
    ].join('\n'),
  },
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
})
if (result.errors.length) throw new Error('esbuild reported errors.')

// 5. What the function reads from its own folder at run time, at the same relative paths (they are read relative to the
//    working directory, which is the function's folder).
mkdirSync(join(FUNC, 'dist'), { recursive: true })
for (const page of PAGES) cpSync(join(CLIENT, page), join(FUNC, 'dist', page))
cpSync('data', join(FUNC, 'data'), { recursive: true })
for (const { file } of Object.values(SUMMARY_FONT_FILES)) {
  const pkg = file.split('/').slice(0, 2).join('/')
  mkdirSync(dirname(join(FUNC, 'node_modules', file)), { recursive: true })
  cpSync(join('node_modules', file), join(FUNC, 'node_modules', file))
  cpSync(join('node_modules', pkg, 'package.json'), join(FUNC, 'node_modules', pkg, 'package.json'))
}
writeFileSync(join(FUNC, 'package.json'), `${JSON.stringify({ type: 'module' }, null, 2)}\n`)
writeFileSync(
  join(FUNC, '.vc-config.json'),
  `${JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: MAX_DURATION }, null, 2)}\n`,
)

// 6. Routing: hashed assets are cached for good, then any file in static/ is served, then every other path reaches the
//    function with its own path, as Vercel's Express support routes (no static index.html exists for / to hit).
const config = {
  version: 3,
  routes: [
    { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { handle: 'filesystem' },
    { src: '^/(.*)$', dest: '/index', transforms: [{ type: 'request.path', op: 'set', args: '/$1' }] },
  ],
}
writeFileSync(join(OUT, 'config.json'), `${JSON.stringify(config, null, 2)}\n`)

const mb = (n: number) => (n / 1024 / 1024).toFixed(1)
const funcBytes = sizeOf(FUNC)
if (funcBytes / 1024 / 1024 > BUNDLE_LIMIT_MB) throw new Error(`The function is ${mb(funcBytes)} MB, over Vercel's ${BUNDLE_LIMIT_MB} MB limit.`)
const bundleBytes = Object.values(result.metafile.outputs).reduce((n, o) => n + o.bytes, 0)
console.log(`\nVercel output in ${OUT}: static ${mb(sizeOf(join(OUT, 'static')))} MB; function ${mb(funcBytes)} MB (bundle ${mb(bundleBytes)} MB), max ${MAX_DURATION} s. Built in ${Math.round((Date.now() - started) / 1000)} s.`)
for (const page of PAGES) if (!existsSync(join(FUNC, 'dist', page))) throw new Error(`The function is missing dist/${page}.`)
