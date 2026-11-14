// The deployment's settings and database URLs (DEPLOYMENT.md): node-postgres is given Neon's sslmode as verify-full, a
// printed database URL carries no password or options (CLAUDE.md rule 1), a value left blank in .env counts as unset,
// and the seed profile follows SEED_PROFILE, then APP_ENV. Also the filter that takes NUL characters out of every JSON
// body, since PostgreSQL text cannot hold one.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withoutNul } from '../../server/app'
import { config, LOCAL_DATABASE_URL, seedProfileOf } from '../../server/env'
import { maskUrl, poolUrl } from '../../server/pg-url'
import { maskUrl as scriptsMaskUrl } from '../../scripts/db-admin'

const NEON = 'postgresql://neondb_owner:npg_NotARealPassword42@ep-quiet-sun-a1b2c3d4-pooler.us-east-1.aws.neon.tech/neondb'

describe('poolUrl', () => {
  it('names Neon’s sslmode=require as verify-full, which node-postgres already does, so it stops warning', () => {
    expect(poolUrl(`${NEON}?sslmode=require`)).toBe(`${NEON}?sslmode=verify-full`)
    // Neon's URLs also say channel_binding=require: only the sslmode parameter changes.
    expect(poolUrl(`${NEON}?sslmode=require&channel_binding=require`)).toBe(`${NEON}?sslmode=verify-full&channel_binding=require`)
    expect(poolUrl(`${NEON}?channel_binding=require&sslmode=require`)).toBe(`${NEON}?channel_binding=require&sslmode=verify-full`)
    // node-postgres treats prefer and verify-ca as verify-full too.
    expect(poolUrl(`${NEON}?sslmode=prefer`)).toBe(`${NEON}?sslmode=verify-full`)
    expect(poolUrl(`${NEON}?sslmode=verify-ca`)).toBe(`${NEON}?sslmode=verify-full`)
  })

  it('leaves every other URL as it is', () => {
    for (const url of [
      LOCAL_DATABASE_URL,
      'postgresql://postgres@127.0.0.1:54329/impactloop_test_template',
      `${NEON}?sslmode=verify-full`,
      `${NEON}?sslmode=disable`,
      `${NEON}?sslmode=no-verify`,
      `${NEON}?channel_binding=require`,
      `${NEON}?application_name=sslmode=require`,
      `${NEON}?sslmode=required`,
    ])
      expect(poolUrl(url), url).toBe(url)
  })
})

describe('maskUrl', () => {
  it('drops the password and the query, keeping the user, server and database', () => {
    expect(maskUrl(`${NEON}?sslmode=require&channel_binding=require`)).toBe('postgresql://neondb_owner@ep-quiet-sun-a1b2c3d4-pooler.us-east-1.aws.neon.tech/neondb')
    expect(maskUrl('postgresql://someone:not-a-real-password@db.example.invalid:5432/x')).toBe('postgresql://someone@db.example.invalid:5432/x')
    expect(maskUrl('postgresql://:only-a-password@db.example.invalid/x')).toBe('postgresql://db.example.invalid/x')
    expect(maskUrl('postgresql://someone@db.example.invalid/x?password=in-the-query&sslmode=require')).toBe('postgresql://someone@db.example.invalid/x')
    expect(maskUrl('postgresql://someone:p%40ss%2Fword@db.example.invalid/x#frag')).toBe('postgresql://someone@db.example.invalid/x')
    expect(maskUrl(LOCAL_DATABASE_URL)).toBe(LOCAL_DATABASE_URL)
  })

  it('prints a placeholder for a URL it cannot read, and scripts use the same function', () => {
    expect(maskUrl('not a database url')).toBe('(unreadable database URL)')
    // An unencoded "/" after letters makes the "port" unreadable, so nothing of the password is printed.
    expect(maskUrl('postgresql://someone:abc/def@db.example.invalid/x')).toBe('(unreadable database URL)')
    expect(scriptsMaskUrl).toBe(maskUrl)
  })

  // A password with an unencoded "/" after digits parses as a port and a path; maskUrl then prints nothing of it.
  it('never prints a password that the URL parser misreads as a port and a path', () => {
    expect(maskUrl('postgresql://someone:2024/Secret@db.example.invalid/x')).not.toContain('Secret')
  })
})

/** Runs config() with only `vars` set among the variables these tests read, whatever the shell sets. */
const READ = ['PORT', 'APP_ENV', 'SEED_PROFILE', 'SESSION_SECRET', 'DATABASE_URL', 'LLM_MODEL', 'AI_MONTHLY_LIMIT_USD', 'AI_RATE_LIMIT_PER_MINUTE', 'AI_RATE_LIMIT_PER_DAY', 'AI_REQUEST_DEADLINE_MS', 'VERCEL']
function configWith(vars: Record<string, string>) {
  for (const name of READ) vi.stubEnv(name, undefined)
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value)
  return config()
}
const PRODUCTION_SECRET = 'a-production-session-secret-of-at-least-32-characters'

describe('config()', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('counts a value left blank, as .env.example lists them, as unset, so its default applies', () => {
    const cfg = configWith({ PORT: '', APP_ENV: '', SEED_PROFILE: ' ', SESSION_SECRET: '', DATABASE_URL: '', LLM_MODEL: '', AI_MONTHLY_LIMIT_USD: '', AI_RATE_LIMIT_PER_MINUTE: '', AI_RATE_LIMIT_PER_DAY: '  ', AI_REQUEST_DEADLINE_MS: '', VERCEL: '' })
    // Number('') is 0: a blank PORT meant a random port, and a blank spending limit paused the AI at once.
    expect(cfg).toMatchObject({ port: 3000, appEnv: 'development', seedProfile: 'development', databaseUrl: LOCAL_DATABASE_URL, model: 'gpt-5.4', aiMonthlyLimitUsd: Infinity, aiRateLimitPerMinute: 20, aiRateLimitPerDay: 300, aiRequestDeadlineMs: 0 })
  })

  it('keeps the values that are set', () => {
    const cfg = configWith({ PORT: '4100', AI_MONTHLY_LIMIT_USD: '25', AI_RATE_LIMIT_PER_MINUTE: '5', AI_RATE_LIMIT_PER_DAY: '50', AI_REQUEST_DEADLINE_MS: '60000' })
    expect(cfg).toMatchObject({ port: 4100, aiMonthlyLimitUsd: 25, aiRateLimitPerMinute: 5, aiRateLimitPerDay: 50, aiRequestDeadlineMs: 60_000 })
  })

  it('takes 20 a minute and 300 a day unless a positive number of AI requests is set', () => {
    expect(configWith({})).toMatchObject({ aiRateLimitPerMinute: 20, aiRateLimitPerDay: 300 })
    for (const bad of ['0', '-3', 'many', 'NaN']) expect(configWith({ AI_RATE_LIMIT_PER_MINUTE: bad, AI_RATE_LIMIT_PER_DAY: bad }), bad).toMatchObject({ aiRateLimitPerMinute: 20, aiRateLimitPerDay: 300 })
  })

  it('gives an AI request 270 s on Vercel by default, no deadline elsewhere, and AI_REQUEST_DEADLINE_MS wins when set', () => {
    expect(configWith({}).aiRequestDeadlineMs).toBe(0)
    expect(configWith({ VERCEL: '1' }).aiRequestDeadlineMs).toBe(270_000)
    expect(configWith({ VERCEL: '1', AI_REQUEST_DEADLINE_MS: '' }).aiRequestDeadlineMs).toBe(270_000)
    expect(configWith({ VERCEL: '1', AI_REQUEST_DEADLINE_MS: '120000' }).aiRequestDeadlineMs).toBe(120_000)
    // 0 turns it off on Vercel too; a value that is no number of milliseconds means none.
    expect(configWith({ VERCEL: '1', AI_REQUEST_DEADLINE_MS: '0' }).aiRequestDeadlineMs).toBe(0)
    expect(configWith({ AI_REQUEST_DEADLINE_MS: '-5' }).aiRequestDeadlineMs).toBe(0)
    expect(configWith({ AI_REQUEST_DEADLINE_MS: 'soon' }).aiRequestDeadlineMs).toBe(0)
  })

  it('still needs a 32-character secret in production, a blank one included, and refuses a SQLite DATABASE_URL', () => {
    expect(() => configWith({ APP_ENV: 'production', SESSION_SECRET: '' })).toThrow(/at least 32 characters/)
    expect(() => configWith({ APP_ENV: 'production', SESSION_SECRET: 'x'.repeat(31) })).toThrow(/at least 32 characters/)
    expect(configWith({ APP_ENV: 'production', SESSION_SECRET: PRODUCTION_SECRET })).toMatchObject({ appEnv: 'production', seedProfile: 'production', sessionSecret: PRODUCTION_SECRET })
    expect(() => configWith({ DATABASE_URL: 'file:./db/impactloop.db' })).toThrow(/SQLite/)
  })

  it('runs the deployed demo’s combination: APP_ENV production with the development seed profile', () => {
    expect(configWith({ APP_ENV: 'production', SESSION_SECRET: PRODUCTION_SECRET, SEED_PROFILE: 'development' })).toMatchObject({ appEnv: 'production', seedProfile: 'development' })
    expect(configWith({ APP_ENV: 'test', SEED_PROFILE: '' })).toMatchObject({ appEnv: 'test', seedProfile: 'test' })
  })
})

describe('seedProfileOf', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is SEED_PROFILE, else APP_ENV, else development', () => {
    expect(seedProfileOf({})).toBe('development')
    expect(seedProfileOf({ APP_ENV: 'test' })).toBe('test')
    expect(seedProfileOf({ APP_ENV: 'production' })).toBe('production')
    expect(seedProfileOf({ APP_ENV: 'production', SEED_PROFILE: 'development' })).toBe('development')
    expect(seedProfileOf({ APP_ENV: 'development', SEED_PROFILE: 'test' })).toBe('test')
    expect(seedProfileOf({ APP_ENV: 'test', SEED_PROFILE: 'production' })).toBe('production')
  })

  it('passes over a blank or unknown value', () => {
    expect(seedProfileOf({ APP_ENV: 'production', SEED_PROFILE: '' })).toBe('production')
    expect(seedProfileOf({ APP_ENV: 'test', SEED_PROFILE: 'staging' })).toBe('test')
    expect(seedProfileOf({ APP_ENV: 'staging' })).toBe('development')
  })

  it('reads the process environment by default', () => {
    vi.stubEnv('APP_ENV', 'production')
    vi.stubEnv('SEED_PROFILE', 'test')
    expect(seedProfileOf()).toBe('test')
    vi.stubEnv('SEED_PROFILE', undefined)
    expect(seedProfileOf()).toBe('production')
  })
})

describe('withoutNul', () => {
  it('takes every NUL character out of strings, keys and nested values, and leaves the rest as it is', () => {
    expect(withoutNul('a\u0000b\u0000')).toBe('ab')
    expect(withoutNul({ 'na\u0000me': ['x\u0000', { deep: 'y\u0000z' }], n: 1, yes: true, none: null })).toEqual({ name: ['x', { deep: 'yz' }], n: 1, yes: true, none: null })
    expect(withoutNul([1, 'plain', false])).toEqual([1, 'plain', false])
    expect(withoutNul('no nul here')).toBe('no nul here')
  })
})
