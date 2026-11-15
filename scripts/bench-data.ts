// The raw data one benchmark case reads (D198), as the data contract's own CSV rows (data/csv), for the same-model
// baseline (npm run bench:loopy:raw) and the benchmark's number check: the teams' rows (teams.csv), their quarterly survey
// and outcome rows (team_quarter_data.csv), the entries with the check-ins the app offers on its date, a weekly trend's
// last 26 weeks, and the menu. The run's setups show as the app holds them, every case's at once as scripts/eval-loopy.ts
// writes them to one database: an injected "Other" name, a menu option, a stop.
import { readFileSync } from 'node:fs'
import { addDays } from '../shared/dates'
import { numbersIn, type LoopyQuestion } from './eval-loopy-score'

interface Sheet {
  header: string[]
  rows: string[][]
}
const sheet = (name: string): Sheet => {
  const [header, ...rows] = readFileSync(`data/csv/${name}.csv`, 'utf8').trim().split(/\r?\n/).map((l) => l.split(','))
  return { header, rows }
}
export const loadSheets = () => ({ teams: sheet('teams'), quarters: sheet('team_quarter_data'), log: sheet('intervention_log'), checkIns: sheet('check_ins'), weeks: sheet('team_weeks'), menu: JSON.parse(readFileSync('data/reference/menu.json', 'utf8')) as { type: string; description: string; definitionOfDone: string; focusItem: string; outcome: string }[] })
export type Sheets = ReturnType<typeof loadSheets>

const at = (s: Sheet, name: string) => {
  const i = s.header.indexOf(name)
  if (i < 0) throw new Error(`No column ${name}`)
  return i
}
/** One CSV table, without the columns `drop` names. */
const table = (title: string, s: Sheet, rows: string[][], drop: string[] = []) => {
  const keep = s.header.flatMap((h, i) => (drop.includes(h) ? [] : [i]))
  return [`## ${title} (${rows.length} rows)`, keep.map((i) => s.header[i]).join(','), ...rows.map((r) => keep.map((i) => r[i]).join(','))].join('\n')
}

/** The entries a case's data shows: every one in the asker's scope for every team's data, else the asked ones and the first team's. */
export function packEntryIds(q: LoopyQuestion, s: Sheets) {
  const r = q.refs!
  const team = at(s.log, 'team_id')
  const wanted = new Set(r.interventions ?? [])
  return s.log.rows.filter((x) => (!r.scope || r.scope.includes(x[team])) && (r.all || wanted.has(x[0]) || x[team] === r.teams?.[0])).map((x) => x[0])
}

/** The case's data as CSV tables, the way a spreadsheet export would hold it on the app's date, with `set`'s setups. */
export function dataPack(q: LoopyQuestion, s: Sheets, set: readonly LoopyQuestion[] = [q]): string {
  const r = q.refs!
  const date = r.currentDate
  const teams = r.all ? null : new Set(r.teams ?? [])
  // Only what the asker's role may see (a manager's own teams), below-minimum rows with their sizes included.
  const seen = (id: string) => !r.scope || r.scope.includes(id)
  const inTeams = (id: string) => seen(id) && (!teams || teams.has(id))
  const shown = new Set(packEntryIds(q, s))
  const names = new Map(set.flatMap((x) => (x.setup?.otherName ? [[x.setup.otherName.interventionId, x.setup.otherName.name] as const] : [])))
  const stops = new Set(set.flatMap((x) => (x.setup?.stop ? [x.setup.stop.interventionId] : [])))
  const log = s.log.rows
    .filter((x) => shown.has(x[0]))
    // A stop dated after the app's date has not happened yet: the app shows the entry as Active (engine.ts).
    .map((x) => x.map((v, i) => (i === at(s.log, 'other_name') && names.has(x[0]) ? names.get(x[0])!.replace(/,/g, ';') : i === at(s.log, 'stopped_date') ? (stops.has(x[0]) ? date : v > date ? '' : v) : v)))
  const ids = new Set(log.map((x) => x[0]))
  // Check-ins due by the app's date or in the next 14 days, as the check-ins page offers them (server/routes/read.ts),
  // none after a stop; one recorded after the date is still open then.
  const later = new Set(['recorded_date', 'response', 'days_late', 'check_in_status'].map((c) => at(s.checkIns, c)))
  const checkIns = s.checkIns.rows
    .filter((x) => ids.has(x[at(s.checkIns, 'intervention_id')]) && x[at(s.checkIns, 'due_date')] <= addDays(date, 14) && !(stops.has(x[at(s.checkIns, 'intervention_id')]) && x[at(s.checkIns, 'due_date')] > date))
    .map((x) => (x[at(s.checkIns, 'recorded_date')] > date ? x.map((v, i) => (later.has(i) ? '' : v)) : x))
  const weeks = r.weeks && seen(r.weeks) ? s.weeks.rows.filter((x) => x[at(s.weeks, 'team_id')] === r.weeks && x[at(s.weeks, 'week_start')] <= date).slice(-26) : []
  const menu = [...s.menu.map((m) => m.type), ...set.flatMap((x) => (x.setup?.menuOption ? [x.setup.menuOption.type] : []))]
  return [
    `Current date: ${date}`,
    table('teams.csv', s.teams, s.teams.rows.filter((x) => inTeams(x[0]))),
    table('team_quarter_data.csv: quarterly survey item averages, engagement score and outcomes per team', s.quarters, s.quarters.rows.filter((x) => inTeams(x[at(s.quarters, 'team_id')])), ['record_id', 'synthetic_marker']),
    table('intervention_log.csv', s.log, log, ['synthetic_marker']),
    table('check_ins.csv', s.checkIns, checkIns),
    ...(weeks.length ? [table('team_weeks.csv: the last 26 weeks', s.weeks, weeks, ['synthetic_marker'])] : []),
    `## Menu options\n${menu.join('\n')}`,
  ].join('\n\n')
}

/**
 * The figures a case's data holds for its first team, which an answer may cite: a similar team's own rows never show (the
 * group is an unnamed average among the engine's figures), so they would only let a wrong figure match; none for every
 * team's data, where any figure would match; and none an injected name or option holds.
 */
export const packNumbers = (q: LoopyQuestion, s: Sheets) => (q.refs?.all ? [] : numbersIn(dataPack({ ...q, refs: { ...q.refs!, teams: q.refs!.teams?.slice(0, 1) } }, s, [])))
