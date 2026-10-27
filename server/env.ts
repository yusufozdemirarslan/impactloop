// Loads .env without overriding variables already set (tests and scripts override on purpose).
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

export function loadEnv(file = '.env') {
  if (!existsSync(file)) return
  const parsed = parseEnv(readFileSync(file, 'utf8'))
  for (const [k, v] of Object.entries(parsed)) if (process.env[k] === undefined) process.env[k] = v
}

export interface Config {
  appEnv: 'development' | 'test' | 'production'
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
}

export function config(): Config {
  const e = process.env
  const appEnv = e.APP_ENV === 'production' || e.APP_ENV === 'test' ? e.APP_ENV : 'development'
  const secret = e.SESSION_SECRET ?? ''
  if (appEnv === 'production' && secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters in production.')
  return {
    appEnv,
    port: Number(e.PORT ?? 3000),
    databaseUrl: e.DATABASE_URL ?? 'file:./db/impactloop.db',
    sessionSecret: secret.length >= 16 ? secret : 'impactloop-local-development-only-secret',
    azureEndpoint: (e.AZURE_OPENAI_ENDPOINT ?? '').replace(/\/+$/, ''),
    azureKey: e.GW_AZURE_OPENAI_KEY ?? '',
    chatApiVersion: e.AZURE_OPENAI_CHAT_API_VERSION ?? '2024-12-01-preview',
    responsesApiVersion: e.AZURE_OPENAI_RESPONSES_API_VERSION ?? '2025-03-01-preview',
    model: e.LLM_MODEL ?? 'gpt-5.4',
    fallbackModel: e.LLM_FALLBACK_MODEL ?? 'gpt-5',
    llmTimeoutMs: Number(e.LLM_TIMEOUT_MS ?? 45000),
    llmMaxOutputTokens: Number(e.LLM_MAX_OUTPUT_TOKENS ?? 2000),
    aiMonthlyLimitUsd: Number(e.AI_MONTHLY_LIMIT_USD ?? 100),
    aiPriceInputPerMTok: Number(e.AI_PRICE_INPUT_PER_MTOK ?? 2.5),
    aiPriceOutputPerMTok: Number(e.AI_PRICE_OUTPUT_PER_MTOK ?? 15),
  }
}
