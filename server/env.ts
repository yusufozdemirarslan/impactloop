// Loads .env without overriding variables already set (tests and scripts override on purpose).
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

export function loadEnv(file = '.env') {
  if (!existsSync(file)) return
  const parsed = parseEnv(readFileSync(file, 'utf8'))
  for (const [k, v] of Object.entries(parsed)) if (process.env[k] === undefined) process.env[k] = v
}

/** The local PostgreSQL cluster that development and the tests run on (scripts/local-db.ts), and its default database. */
export const LOCAL_PG_PORT = 54329
export const LOCAL_DATABASE_URL = `postgresql://postgres@127.0.0.1:${LOCAL_PG_PORT}/impactloop`

export interface Config {
  appEnv: 'development' | 'test' | 'production'
  /**
   * Which accounts and example content a seed or an admin reset creates (SEED_PROFILE, defaults to APP_ENV). The
   * deployed demo runs with APP_ENV=production (secure cookies, a strict secret) and SEED_PROFILE=development, so it keeps
   * the demo account and the example leadership summary a local install has (DEPLOYMENT.md).
   */
  seedProfile: 'development' | 'test' | 'production'
  port: number
  databaseUrl: string
  sessionSecret: string
  azureEndpoint: string
  azureKey: string
  chatApiVersion: string
  responsesApiVersion: string
  model: string
  fallbackModel: string
  llmTimeoutMs: number
  llmMaxOutputTokens: number
  /** PRD Section 11: monthly AI spending limit and the per-million-token prices used to estimate spending. */
  aiMonthlyLimitUsd: number
  aiPriceInputPerMTok: number
  aiPriceOutputPerMTok: number
  /** AI requests (Ask, the Log form's AI fill, a summary's wording) each signed-in session may make per minute and per day (Q11b), counted in the database; an account's day is at most three sessions' (server/ratelimit.ts). */
  aiRateLimitPerMinute: number
  aiRateLimitPerDay: number
  /** How long one AI request may run before its remaining model calls give up (0 = no limit); on Vercel it stays under the function's 300 s. */
  aiRequestDeadlineMs: number
}

const asProfile = (v: string | undefined) => (v === 'production' || v === 'test' || v === 'development' ? v : undefined)
/** The seed profile an environment names: SEED_PROFILE, else APP_ENV, else development. */
export const seedProfileOf = (env: NodeJS.ProcessEnv = process.env): Config['seedProfile'] => asProfile(env.SEED_PROFILE) ?? asProfile(env.APP_ENV) ?? 'development'
const positive = (v: string | undefined, fallback: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback)

export function config(): Config {
  // A variable left blank (NAME= in .env, as .env.example lists them) counts as unset, so its default applies.
  const e: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ''))
  const appEnv = e.APP_ENV === 'production' || e.APP_ENV === 'test' ? e.APP_ENV : 'development'
  const secret = e.SESSION_SECRET ?? ''
  if (appEnv === 'production' && secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters in production.')
  const databaseUrl = e.DATABASE_URL || LOCAL_DATABASE_URL
  if (databaseUrl.startsWith('file:')) throw new Error(`DATABASE_URL names a SQLite file, but ImpactLoop now runs on PostgreSQL. Set DATABASE_URL=${LOCAL_DATABASE_URL} in .env (README.md).`)
  return {
    appEnv,
    seedProfile: seedProfileOf(e),
    port: Number(e.PORT ?? 3000),
    databaseUrl,
    sessionSecret: secret.length >= 16 ? secret : 'impactloop-local-development-only-secret',
    azureEndpoint: (e.AZURE_OPENAI_ENDPOINT ?? '').replace(/\/+$/, ''),
    azureKey: e.GW_AZURE_OPENAI_KEY ?? '',
    chatApiVersion: e.AZURE_OPENAI_CHAT_API_VERSION ?? '2024-12-01-preview',
    responsesApiVersion: e.AZURE_OPENAI_RESPONSES_API_VERSION ?? '2025-03-01-preview',
    model: e.LLM_MODEL ?? 'gpt-5.4',
    fallbackModel: e.LLM_FALLBACK_MODEL ?? 'gpt-5',
    llmTimeoutMs: Number(e.LLM_TIMEOUT_MS ?? 45000),
    llmMaxOutputTokens: Number(e.LLM_MAX_OUTPUT_TOKENS ?? 2000),
    // No monthly AI spending limit unless one is set: the university provides the AI service (D195, amending D24).
    aiMonthlyLimitUsd: positive(e.AI_MONTHLY_LIMIT_USD, Infinity),
    aiPriceInputPerMTok: Number(e.AI_PRICE_INPUT_PER_MTOK ?? 2.5),
    aiPriceOutputPerMTok: Number(e.AI_PRICE_OUTPUT_PER_MTOK ?? 15),
    aiRateLimitPerMinute: positive(e.AI_RATE_LIMIT_PER_MINUTE, 20),
    aiRateLimitPerDay: positive(e.AI_RATE_LIMIT_PER_DAY, 300),
    aiRequestDeadlineMs: e.AI_REQUEST_DEADLINE_MS !== undefined ? Math.max(0, Number(e.AI_REQUEST_DEADLINE_MS) || 0) : e.VERCEL ? 270_000 : 0,
  }
}
