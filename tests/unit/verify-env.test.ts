// npm test can never re-record the parity records: a PARITY_UPDATE left in the shell after a manual parity run stays out
// of every step (scripts/step-env.ts), and the parity suite records only in a run npm run parity:rerecord starts
// (tests/parity/records.ts). The script test runs scripts/verify.ts itself with npm and npx replaced by stubs that log
// what each step sees, so no real step runs.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordVariablesIn, stepEnv } from '../../scripts/step-env'
import { recording, rerecordEnv } from '../parity/records'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'impactloop-verify-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** npm and npx stubs that log the two record variables each call sees, then succeed. */
function stubTools(log: string) {
  for (const tool of ['npm', 'npx']) {
    if (process.platform === 'win32') {
      writeFileSync(join(dir, `${tool}.cmd`), `@echo off\r\n>>"${log}" echo ${tool} %1 %2 [%PARITY_UPDATE%] [%PARITY_RERECORD%]\r\nexit /b 0\r\n`)
    } else {
      writeFileSync(join(dir, tool), `#!/bin/sh\necho "${tool} $1 $2 [$PARITY_UPDATE] [$PARITY_RERECORD]" >> "${log}"\n`)
      chmodSync(join(dir, tool), 0o755)
    }
  }
}

describe('npm test and the parity record variables', () => {
  it('runs every step without a PARITY_UPDATE left in the shell, and says so', () => {
    const log = join(dir, 'steps.log')
    stubTools(log)
    const path = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH'
    const env = { ...process.env, [path]: `${dir}${delimiter}${process.env[path] ?? ''}`, PARITY_UPDATE: '1', PARITY_RERECORD: '1' }
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/verify.ts'], { encoding: 'utf8', env })
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0)
    expect(existsSync(log)).toBe(true)
    const steps = readFileSync(log, 'utf8').trim().split(/\r?\n/)
    // Start the local cluster, reset, type check, content check, data check, unit, integration, live and end-to-end, and
    // parity when screens changed.
    expect(steps.length).toBeGreaterThanOrEqual(9)
    expect(steps.filter((step) => !step.endsWith('[] []'))).toEqual([])
    expect(run.stderr).toContain('PARITY_UPDATE and PARITY_RERECORD are set in this shell. Every step runs without them')
  })

  it('leaves the record variables out of a step, whatever their case, and keeps everything else', () => {
    const scratch = 'postgresql://postgres@127.0.0.1:54329/impactloop_verify'
    expect(stepEnv({ PATH: 'bin', parity_update: '1', Parity_Rerecord: '1' }, { DATABASE_URL: scratch })).toEqual({ PATH: 'bin', DATABASE_URL: scratch })
    expect(recordVariablesIn({ PATH: 'bin', parity_update: '1' })).toEqual(['parity_update'])
    expect(recording(stepEnv(rerecordEnv({ PATH: 'bin' })))).toBe(false)
  })
})

describe('npm test and its scratch database', () => {
  it('runs no step on a database that is not a scratch database on the local cluster, and prints no password', () => {
    const log = join(dir, 'steps.log')
    stubTools(log)
    const path = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH'
    const refused = [
      // The developer's own database, the local default.
      'postgresql://postgres@127.0.0.1:54329/impactloop',
      // Another server, whatever the database is called.
      'postgresql://someone:not-a-real-password@db.example.invalid:5432/impactloop_verify',
      // A SQLite file, as before PostgreSQL.
      'file:./db/verify-scratch.db',
    ]
    for (const scratch of refused) {
      const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/verify.ts'], { encoding: 'utf8', env: { ...process.env, [path]: `${dir}${delimiter}${process.env[path] ?? ''}`, VERIFY_DATABASE_URL: scratch } })
      expect(run.status, scratch).toBe(1)
      expect(run.stderr, scratch).toContain('VERIFY_DATABASE_URL must name a scratch database on the local cluster')
      expect(`${run.stdout}${run.stderr}`).not.toContain('not-a-real-password')
    }
    expect(existsSync(log)).toBe(false)
  })
})
