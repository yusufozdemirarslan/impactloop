// The environment each step of npm test and npm run verify:full runs in (scripts/verify.ts): this process's, plus the
// step's own, without the variables that make the parity suite record instead of compare (tests/parity/records.ts). A
// PARITY_UPDATE left in the shell after a manual run therefore never re-records the parity records: only npm run
// parity:rerecord records, and only the screens it names (D63).
import { RECORD_VARIABLES } from '../tests/parity/records'

export function stepEnv(base: NodeJS.ProcessEnv, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  // Windows reads variable names without regard to case, so a parity_update counts as well.
  return Object.fromEntries(Object.entries({ ...base, ...extra }).filter(([name]) => !RECORD_VARIABLES.includes(name.toUpperCase())))
}

/** The record variables set in `env`, by the names it holds them under, in RECORD_VARIABLES order. */
export const recordVariablesIn = (env: NodeJS.ProcessEnv) => RECORD_VARIABLES.flatMap((variable) => Object.keys(env).filter((name) => name.toUpperCase() === variable))
