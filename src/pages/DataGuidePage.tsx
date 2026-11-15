import { Fragment, useId, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, EyeOff } from 'lucide-react'
import { measureMeta, WORK_ROLES, type DataGuideDto, type FirstRunStep, type MetaDto, type SuccessMetricsDto, type WorkRole } from '../types'
import { useApi } from '../lib/api'
import { CANCEL_REASON_LABELS } from '../../shared/actions'
import { andList, formatChange, formatDate, formatRange, midSentence, plural, quarterLabel } from '../lib/format'
import { evaluationFacts, SAID_ELSEWHERE, type EvaluationFacts } from '../lib/testReports'
import { useUrlChoice } from '../lib/urlState'
import { useAuth } from '../components/layout/AuthContext'
import { Card, CardHeader, Chip, Container, cx, PageHeader, ScrollRegion, tabPanelProps, Tabs } from '../components/ui/primitives'
import { EmptyState, ErrorState, Loadable, LoadingState } from '../components/ui/states'

type Section = 'overview' | 'stories' | 'contract' | 'reports'
type Truth = DataGuideDto['truth']
type Contract = DataGuideDto['contract']
type Decision = Truth['decisions'][number]
type AddedQuarter = Truth['expected_after_each_added_quarter'][number]
type ContractTable = Contract[string]
type ContractColumn = ContractTable['columns'][number]
type Report = DataGuideDto['reports'][number]

/** "meaningful_improvements" → "Meaningful improvements"; "falseStart" → "False start". */
const humanize = (key: string) => {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Teams are always listed alphabetically (never ranked); a team's decisions follow in id order. */
const byTeam = (a: { team: string; decision: string }, b: { team: string; decision: string }) => a.team.localeCompare(b.team) || a.decision.localeCompare(b.decision)

/** Section tabs carry no counts, as on the other section tabs (Library). */
const SECTIONS: { value: Section; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'stories', label: 'Planted stories' },
  { value: 'contract', label: 'Data contract' },
  { value: 'reports', label: 'Test reports' },
]

export default function DataGuidePage() {
  const guide = useApi<DataGuideDto>('/data-guide')
  const { meta } = useAuth()
  // The section lives in the address (UX-07), so a reload, Back and a shared link keep it.
  const [section, setSection] = useUrlChoice<Section>('section', 'overview', SECTIONS.map((s) => s.value))
  const panelId = useId()
  return (
    <>
      <Container>
        <PageHeader
          eyebrow="Data guide"
          title="What was simulated, and why"
          // PRD Section 8's reason; the demo bar and the footer already say the data is synthetic (DG-4, D193).
          description="Synthetic data keeps real employee information out and lets known effects be planted, so verdicts can be checked against the truth."
        />
      </Container>
      <Loadable state={guide} label="Loading the data guide">
        {(g) => (
          <Container>
            <Tabs label="Data guide sections" value={section} onChange={setSection} options={SECTIONS} panelId={panelId} />
            <div {...tabPanelProps(panelId, section)} className="mt-8">
              {section === 'overview' && <Overview guide={g} meta={meta} />}
              {section === 'stories' && <PlantedStories truth={g.truth} />}
              {section === 'contract' && <Contract contract={g.contract} />}
              {section === 'reports' && <Reports reports={g.reports} falseStart={g.truth.false_start_test} />}
            </div>
          </Container>
        )}
      </Loadable>
    </>
  )
}

// ---------------------------------------------------------------- shared bits

function Disclosure({ summary, children, open = false, className }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details className={cx('group border-t border-line first:border-t-0', className)} {...(open ? { open: true } : {})}>
      <summary className="-mx-6 flex cursor-pointer list-none items-start justify-between gap-3 px-6 py-4 transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
        <span className="block min-w-0 flex-1">{summary}</span>
        {/* A left chevron that turns down when open, as on the story rows. */}
        <ChevronDown className="order-first mt-1 h-4 w-4 shrink-0 -rotate-90 text-muted transition-transform group-open:rotate-0" aria-hidden />
      </summary>
      <div className="pb-6">{children}</div>
    </details>
  )
}

const RESULT_TONES: [RegExp, 'brand' | 'neutral' | 'caution' | 'danger' | 'outline'][] = [
  [/^Meaningful improvement/, 'brand'],
  [/^No meaningful change/, 'neutral'],
  [/^Mixed result/, 'caution'],
  [/^Decline/, 'danger'],
  [/^Not reportable/, 'outline'],
  [/^Below the evidence minimum/, 'outline'],
  [/^Descriptive only/, 'outline'],
  [/^Not carried out/, 'caution'],
  [/^Completion unknown/, 'caution'],
  [/^Stopped/, 'outline'],
]

/** Expected result as the same chip the app shows for live results: the words on a flat tint, no icon. */
function ResultChip({ label }: { label: string }) {
  const tone = RESULT_TONES.find(([re]) => re.test(label))?.[1]
  return (
    <Chip tone={tone ?? 'outline'} className="whitespace-normal! lg:whitespace-nowrap!">
      {label}
    </Chip>
  )
}

function PassChip({ passed }: { passed: boolean }) {
  return passed ? <Chip tone="brand">Passed</Chip> : <Chip tone="danger">Failed</Chip>
}

const th = 'py-2.5 pr-4 text-xs font-semibold text-ink'
const td = 'py-2.5 pr-4 align-top'

// ---------------------------------------------------------------- overview

/** The original card and the planted-stories table; the data contract has its own tab. */
function Overview({ guide, meta }: { guide: DataGuideDto; meta: MetaDto }) {
  return (
    <div className="space-y-8">
      <Organization truth={guide.truth} contract={guide.contract} meta={meta} />
      <PlantedResults truth={guide.truth} />
    </div>
  )
}

/** Display hints for the starting levels; the values come from the ground truth. */
const LEVEL_UNITS: Record<string, { suffix?: string; after?: string }> = {
  engagement_score: { after: ' on the 1 to 5 scale' },
  absenteeism: { suffix: '%' },
  productivity: { after: ' (index, first year = 100)' },
  customer_satisfaction: { after: ' out of 100' },
  voluntary_turnover: { suffix: '%', after: ' a year' },
}
/** A level recorded for part of the history: "absenteeism_before_2026" is absenteeism before 2026. */
const LEVEL_PERIOD = /^(.+)_(before|from)_(\d{4})$/

/** Starting levels by measure, so a measure with two periods reads "absenteeism 9.1% before 2026 and 6.8% from 2026". */
function levelsByMeasure(levels: Record<string, number>) {
  const groups: { measure: string; values: { value: number; period: string | null }[] }[] = []
  for (const [key, value] of Object.entries(levels)) {
    const m = LEVEL_PERIOD.exec(key)
    const measure = m ? m[1] : key
    const entry = { value, period: m ? `${m[2]} ${m[3]}` : null }
    const last = groups[groups.length - 1]
    if (last?.measure === measure) last.values.push(entry)
    else groups.push({ measure, values: [entry] })
  }
  return groups
}

const LOGGED_DURING_USE = /logged (during|while)/i
/** PRD Section 8 wording for the FR-26 statement, shown in place of the ground truth's paraphrase. */
const LOGGED_DURING_USE_NOTE = 'Interventions logged during use show no planted effect and affect no playbook, summary, or comparison group.'
/** The ground truth's planted-effects limitation, whose first half the lede already says, read by its second half (DG-1). */
const PLANTED_EFFECTS = 'Effects are planted, so verdicts can be checked against the truth; real interventions are noisier.'
const PLANTED_EFFECTS_NOTE = 'Real interventions are noisier than these planted effects.'
/** The contract's own label on the survey calendar, which the Surveys label replaces; other wording shows as it is. */
const SURVEY_LABEL = /^Survey calendar: (.)/

function Organization({ truth, contract, meta }: { truth: Truth; contract: Contract; meta: MetaDto }) {
  // Each fact under its PRD Section 8 label, so the card scans (DG-1, D193).
  const lines: { key: string; label: string; text: ReactNode }[] = []

  const byFunction = new Map<string, number>()
  for (const t of meta.teams) byFunction.set(t.function, (byFunction.get(t.function) ?? 0) + 1)
  const split = [...byFunction].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${n} in ${midSentence(f)}`)
  const teams = meta.teams.length || truth.totals.teams
  lines.push({
    key: 'organization',
    label: 'Organization',
    // PRD Section 8's team-level statement lives here, now that the lede gives only the reason (DG-4, D193).
    text: `${truth.organization}: ${plural(teams, 'team')}${meta.units.length ? ` in ${plural(meta.units.length, 'site')}` : ''}${split.length > 1 ? `, ${andList(split)}` : ''}. All data is team-level.`,
  })

  const history = truth.generated_with.history.replace(/\d{4}Q\d/g, (q) => quarterLabel(q))
  const remaining = truth.expected_after_each_added_quarter.filter((q) => q.quarter_added > meta.loadedThrough.id).length
  lines.push({
    key: 'time',
    label: 'Time',
    text: `${history}. Current date ${formatDate(meta.currentDate)}; ${remaining ? `${plural(remaining, 'more prepared quarter')} can be added` : 'every prepared quarter has been added'}.`,
  })

  const surveys = contract.quarters?.description
  if (surveys) lines.push({ key: 'surveys', label: 'Surveys', text: surveys.replace(SURVEY_LABEL, (_, first: string) => first.toUpperCase()) })

  const levels = levelsByMeasure(truth.starting_levels)
  if (levels.length)
    lines.push({
      key: 'levels',
      label: 'Starting levels',
      text: (
        <>
          {levels.map((l, i) => (
            <Fragment key={l.measure}>
              {i > 0 && (i === levels.length - 1 ? ' and ' : ', ')}
              {i ? midSentence(humanize(l.measure)) : humanize(l.measure)}{' '}
              {l.values.map((v, j) => (
                <Fragment key={v.period ?? j}>
                  {j > 0 && ' and '}
                  <span className="tabular font-semibold text-ink">
                    {v.value}
                    {LEVEL_UNITS[l.measure]?.suffix ?? ''}
                  </span>
                  {v.period && ` ${v.period}`}
                </Fragment>
              ))}
              {LEVEL_UNITS[l.measure]?.after ?? ''}
            </Fragment>
          ))}
          .
        </>
      ),
    })

  // "Event", as the event's own name already says company-wide (D193).
  for (const e of truth.company_wide_events) lines.push({ key: `event-${e.date}-${e.event}`, label: 'Event', text: `${e.event} on ${formatDate(e.date)}. ${e.effect}` })

  // One limitation a line, the PRD's statement on interventions logged during use first and always (FR-26).
  const limitations = [
    LOGGED_DURING_USE_NOTE,
    ...truth.limitations.filter((l) => !SAID_ELSEWHERE.test(l) && !LOGGED_DURING_USE.test(l)).map((l) => (l === PLANTED_EFFECTS ? PLANTED_EFFECTS_NOTE : l)),
  ]
  lines.push({
    key: 'limitations',
    label: 'Limitations',
    text: (
      <ul className="list-disc space-y-1 pl-5">
        {limitations.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    ),
  })

  return (
    <Card className="p-6">
      <h2 className="font-serif text-xl leading-tight">The synthetic organization</h2>
      <ul className="mt-3 text-sm leading-relaxed text-ink md:columns-2 md:gap-x-8 lg:gap-x-12">
        {lines.map((l) => (
          <li key={l.key} className="break-inside-avoid pb-3 last:pb-0">
            {/* The quiet pre-title label of the design system, not a kicker. */}
            <span className="block text-xs font-semibold text-muted">{l.label}</span>
            {l.text}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function PlantedResults({ truth }: { truth: Truth }) {
  const decisions = [...truth.decisions].sort(byTeam)
  return (
    <Card>
      {/* No "Reviewers only" line: only reviewers can open this page, and the server enforces it (DG-2, D193). */}
      <CardHeader title="Planted stories and their results in the original data" className="border-b-0" />
      {decisions.length ? (
        <table className="block w-full text-left text-sm lg:table">
          <caption className="sr-only">Planted stories and their results in the original data</caption>
          <thead className="hidden border-b border-ink text-xs text-ink lg:table-header-group">
            <tr>
              <th scope="col" className="px-6 py-3 font-semibold">
                Team
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Intervention
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Result
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Tier · confidence
              </th>
              <th scope="col" className="px-6 py-3 font-semibold">
                Next step
              </th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-line lg:table-row-group">
            {decisions.map((d) => (
              <tr key={d.decision} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-6 py-4 lg:table-row lg:p-0">
                <th scope="row" className="block basis-full text-left font-semibold sm:basis-auto lg:table-cell lg:whitespace-nowrap lg:px-6 lg:py-3">{d.team}</th>
                {/* Below lg the thead is hidden, so each unnamed cell carries its column's header for screen readers (D197,
                    responsive-table); Team and Tier name themselves. */}
                <td className="block basis-full text-ink-soft sm:basis-0 sm:grow lg:table-cell lg:px-3 lg:py-3"><span className="sr-only lg:hidden">Intervention: </span>{d.intervention}</td>
                {/* At 1024 px and up the chip's column takes only the chip's width, so the columns that wrap (Intervention and Next
                    step) share the rest. */}
                <td className="block lg:table-cell lg:w-px lg:whitespace-nowrap lg:px-3 lg:py-3">
                  <span className="sr-only lg:hidden">Result: </span>
                  <ResultChip label={d.expected_verdict} />
                </td>
                {/* From 640 px to lg the tier takes a fixed width at the row's end, so the chips beside it line up. */}
                <td className="block text-ink-soft sm:max-lg:min-w-28 lg:table-cell lg:whitespace-nowrap lg:px-3 lg:py-3">
                  Tier {d.expected_tier}
                  {d.expected_confidence ? ` · ${d.expected_confidence}` : ''}
                </td>
                <td className="block basis-full text-pretty text-ink-soft lg:table-cell lg:px-6 lg:py-3"><span className="sr-only lg:hidden">Next step: </span>{d.expected_next_step}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="p-6">
          <EmptyState title="No planted stories" text="The ground truth has no planted decisions. Regenerate the synthetic data to restore them." />
        </div>
      )}
      {/* The measure goes on an inner block, so the rule above the note still spans the card. */}
      <p className="border-t border-line px-6 py-3 text-xs text-muted">
        <span className="block max-w-md">
          Intended results under {truth.generated_with.rules.toLowerCase()}; sizes and added quarters are in Planted stories.
        </span>
      </p>
    </Card>
  )
}

// ---------------------------------------------------------------- planted stories

function PlantedStories({ truth }: { truth: Truth }) {
  const decisions = [...truth.decisions].sort(byTeam)
  return (
    <div className="space-y-8">
      <Card>
        <CardHeader title="Planted stories and their sizes in the original data" />
        {decisions.length ? (
          <ul className="divide-y divide-line">
            {decisions.map((d) => (
              <li key={d.decision}>
                <StoryValues d={d} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-6">
            <EmptyState title="No planted stories" text="The ground truth has no planted decisions. Regenerate the synthetic data to restore them." />
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Expected results after each added quarter" />
        <div className="px-6">
          {truth.expected_after_each_added_quarter.length ? (
            truth.expected_after_each_added_quarter.map((q) => <AddedQuarterResults key={q.quarter_added} q={q} />)
          ) : (
            <p className="py-6 text-sm text-ink-soft">No prepared quarters remain to be added.</p>
          )}
        </div>
      </Card>
    </div>
  )
}

function StoryValues({ d }: { d: Decision }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-6 py-4 transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />
        <span className="block min-w-0 flex-1">
          <span className="block text-sm text-ink">
            <span className="font-semibold">{d.team}</span> · {d.intervention} <span className="ml-1 text-xs text-muted">{d.decision}</span>
          </span>
          <span className="mt-1 block max-w-3xl text-sm leading-relaxed text-ink-soft">{d.story}</span>
        </span>
      </summary>
      <div className="border-t border-line bg-surface px-6 py-5 sm:pl-13">
        <StoryMetrics d={d} />
      </div>
    </details>
  )
}

function StoryMetrics({ d }: { d: Decision }) {
  if (d.kind === 'privacy' || /^Not reportable/.test(d.expected_verdict))
    return (
      <div className="flex items-start gap-3 bg-canvas p-4">
        <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
        <div>
          <p className="text-sm font-semibold text-ink">Not reportable: below the privacy minimum</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">No figures are shown for {d.team}. The team can still log interventions and record check-ins.</p>
        </div>
      </div>
    )
  if (!d.metrics.some((m) => m.approximate_size !== null)) return <p className="text-sm text-ink-soft">No sizes are recorded for this story in the original data.</p>
  // Each wide table here scrolls in a ScrollRegion, named for the story, quarter, file or test it belongs to, so a keyboard
  // reaches its columns on a phone (K11, A11Y-04).
  return (
    <ScrollRegion label={`Sizes for ${d.team} · ${d.intervention}`}>
      <table className="w-full min-w-135 text-left text-sm">
        <caption className="sr-only">{`Sizes for ${d.team} · ${d.intervention}`}</caption>
        <thead className="border-b border-ink">
          <tr>
            <th className={th}>Metric</th>
            <th className={cx(th, 'text-right')}>Approximate size</th>
            <th className={cx(th, 'text-right')}>Likely range</th>
            <th className={cx(th, 'text-right')}>Size to normal variation</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {d.metrics.map((m) => {
            const { unit, decimals } = measureMeta(m.metric)
            return (
              <tr key={m.metric}>
                <th scope="row" className={cx(td, 'text-left font-semibold text-ink')}>{m.metric_name}</th>
                <td className={cx(td, 'tabular text-right text-ink')}>{m.approximate_size === null ? '—' : formatChange(m.approximate_size, decimals, unit)}</td>
                <td className={cx(td, 'tabular text-right text-ink-soft')}>{m.likely_range ? formatRange(m.likely_range[0], m.likely_range[1], decimals) : '—'}</td>
                <td className={cx(td, 'tabular text-right text-ink-soft')}>{m.size_to_variation_ratio === null ? '—' : `${m.size_to_variation_ratio.toFixed(1)}×`}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </ScrollRegion>
  )
}

function AddedQuarterResults({ q }: { q: AddedQuarter }) {
  const planted = [...q.planted].sort(byTeam)
  return (
    <Disclosure
      summary={
        <>
          <span className="block text-base font-semibold text-ink">{quarterLabel(q.quarter_added)} added</span>
          <span className="block text-sm text-muted">Current date becomes {formatDate(q.current_date)}</span>
        </>
      }
    >
      <p className="mb-1 text-xs font-semibold text-muted">All interventions by result</p>
      <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(q.verdict_counts).map(([label, n]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-sm">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="tabular font-semibold text-ink">{n}</dd>
          </div>
        ))}
      </dl>
      <p className="mb-1 mt-6 text-xs font-semibold text-muted">Planted stories</p>
      <ScrollRegion label={`Planted stories, ${quarterLabel(q.quarter_added)} added`}>
        <table className="w-full min-w-160 text-left text-sm">
          <caption className="sr-only">{`Planted stories, ${quarterLabel(q.quarter_added)} added`}</caption>
          <thead className="border-b border-ink">
            <tr>
              <th className={th}>Team</th>
              <th className={th}>Result</th>
              <th className={th}>Next step</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {planted.map((p) => {
              const [label, ...rest] = p.result.split(', ')
              return (
                <tr key={p.decision}>
                  <th scope="row" className={cx(td, 'whitespace-nowrap text-left font-normal')}>
                    <span className="font-semibold text-ink">{p.team}</span> <span className="text-xs text-muted">{p.decision}</span>
                  </th>
                  <td className={td}>
                    <ResultChip label={label} />
                    {rest.length > 0 && (
                      <span className="ml-2 text-sm text-ink-soft">{rest.map((r) => (/^(High|Moderate|Low)$/.test(r) ? `${r} confidence` : r)).join(' · ')}</span>
                    )}
                  </td>
                  <td className={cx(td, 'text-ink-soft')}>{p.next_step}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </ScrollRegion>
    </Disclosure>
  )
}

// ---------------------------------------------------------------- data contract

const FORMATS: Record<string, string> = { date: 'YYYY-MM-DD', quarter: 'YYYYQn' }

/** Allowed values as the contract states them: a list, a numeric range or a format (the original card's valid values). */
function allowedValues(c: ContractColumn) {
  if (c.allowed?.length) return c.allowed.join(', ')
  if (c.min !== undefined && c.max !== undefined) return `${c.min.toLocaleString('en-US')} to ${c.max.toLocaleString('en-US')}`
  return FORMATS[c.type] ?? null
}

function Contract({ contract }: { contract: DataGuideDto['contract'] }) {
  const tables = Object.entries(contract)
  if (!tables.length) return <EmptyState title="No data contract loaded" text="The contract is stored with the reference documents. Ask an administrator to reset the data, which restores them." />
  return (
    <Card>
      <CardHeader title="Fields in every load" />
      <div className="px-6">
        {tables.map(([name, t]) => (
          <ContractTableRow key={name} t={t} />
        ))}
      </div>
      <p className="border-t border-line px-6 py-3 text-xs text-muted">No person-level fields and no free text beyond &ldquo;Other&rdquo; names. Loads that break the contract are rejected.</p>
    </Card>
  )
}

function ContractTableRow({ t }: { t: ContractTable }) {
  return (
    <Disclosure
      summary={
        <>
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="break-all font-mono text-sm font-semibold text-ink">{t.file}</span>
            <span className="text-xs text-muted">{t.columns.length} columns</span>
          </span>
          <span className="mt-1 block text-sm leading-relaxed text-ink-soft">{t.description}</span>
        </>
      }
    >
      <ScrollRegion label={`Columns of ${t.file}`}>
        <table className="w-full min-w-190 text-left text-sm">
          <caption className="sr-only">{`Columns of ${t.file}`}</caption>
          <thead className="border-b border-ink">
            <tr>
              <th className={th}>Column</th>
              <th className={th}>Type</th>
              <th className={th}>Required</th>
              <th className={th}>Unit</th>
              <th className={th}>Allowed values</th>
              <th className={th}>Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {t.columns.map((c) => (
              <tr key={c.name}>
                <th scope="row" className={cx(td, 'whitespace-nowrap text-left font-mono font-normal text-ink')}>{c.name}</th>
                <td className={cx(td, 'text-ink-soft')}>{c.type}</td>
                <td className={cx(td, c.required ? 'text-ink' : 'text-muted')}>{c.required ? 'Required' : 'Optional'}</td>
                <td className={cx(td, 'text-ink-soft')}>{c.unit ?? '—'}</td>
                <td className={cx(td, 'max-w-55 text-ink-soft')}>{allowedValues(c) ?? '—'}</td>
                <td className={cx(td, 'text-ink-soft')}>{c.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </Disclosure>
  )
}

// ---------------------------------------------------------------- test reports

const HEADLINE_KEYS = ['headline', 'summary', 'text', 'message', 'note']

function describe(key: string, v: unknown): string | null {
  if (typeof v === 'string') return v.length > 160 ? `${v.slice(0, 157)}…` : v
  if (typeof v === 'boolean') return /pass/i.test(key) ? (v ? 'Passed' : 'Failed') : v ? 'Yes' : 'No'
  if (typeof v === 'number') {
    if (/rate|share|accuracy|percent/i.test(key) && v >= 0 && v <= 1) return `${Math.round(v * 1000) / 10}%`
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)
  }
  if (Array.isArray(v)) return v.length ? `${v.length} ${v.length === 1 ? 'entry' : 'entries'}` : 'None'
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (typeof o.passed === 'number' && typeof o.total === 'number') return `${o.passed} of ${o.total} passed`
    if (typeof o.correct === 'number' && typeof o.total === 'number') return `${o.correct} of ${o.total} correct`
    if (typeof o.passed === 'boolean') return o.passed ? 'Passed' : 'Failed'
    if (typeof o.rate === 'number') return describe('rate', o.rate)
  }
  return null
}

/** A short, readable summary of a report whose figures vary by report kind. */
/** Left out of a report's facts: the run's file name and the AI model's name, internal details (R-09), and the pass
 * result, which the card's chip already shows. */
const SKIPPED_KEYS = new Set(['run', 'model', 'passed'])

function reportFacts(summary: Record<string, unknown>) {
  const headlineKey = HEADLINE_KEYS.find((k) => typeof summary[k] === 'string')
  const rows = Object.entries(summary)
    .filter(([k]) => k !== headlineKey && !SKIPPED_KEYS.has(k))
    .map(([k, v]) => (k === 'durationSeconds' && typeof v === 'number' ? { label: 'Duration', value: duration(v) } : { label: humanize(k), value: describe(k, v) }))
    .filter((r): r is { label: string; value: string } => r.value !== null)
  return { headline: headlineKey ? String(summary[headlineKey]) : null, rows: rows.slice(0, 8), more: Math.max(0, rows.length - 8) }
}

function Reports({ reports, falseStart }: { reports: Report[]; falseStart: Truth['false_start_test'] }) {
  return (
    <div className="space-y-10">
      <section aria-label="Evaluation reports">
        <h2 className="font-serif text-2xl leading-tight">Latest evaluation reports</h2>
        {reports.length ? (
          <Card className="mt-4 px-6">
            {reports.map((r, i) => (
              <ReportRow key={r.id} r={r} open={i === 0} />
            ))}
          </Card>
        ) : (
          <EmptyState
            className="mt-4"
            title="No evaluation report yet"
            text="An administrator can run the evaluation to create one."
          />
        )}
      </section>

      <section aria-label="False-start test">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-2xl leading-tight">False-start test</h2>
          <PassChip passed={falseStart.passed} />
        </div>
        {/* The pass mark the chips are judged against, in PRD Section 10's words (DG-5, D193). */}
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink">Made-up start dates reported as meaningful improvement: at most 1 in 10 per team-size group.</p>
        <Card className="mt-4">
          <ScrollRegion label="False-start test by team size" className="px-6">
            <table className="w-full min-w-130 text-left text-sm">
              <caption className="sr-only">False-start test by team size</caption>
              <thead className="border-b border-ink">
                <tr>
                  <th className={th}>Team size</th>
                  <th className={cx(th, 'text-right')}>Assessed</th>
                  <th className={cx(th, 'text-right')}>False improvements</th>
                  <th className={cx(th, 'text-right')}>Rate</th>
                  <th className={th}>Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {falseStart.groups.map((grp) => (
                  <tr key={grp.group}>
                    <th scope="row" className={cx(td, 'text-left font-semibold text-ink')}>{grp.group}</th>
                    <td className={cx(td, 'tabular text-right text-ink-soft')}>{grp.assessed}</td>
                    <td className={cx(td, 'tabular text-right text-ink-soft')}>{grp.improvements}</td>
                    <td className={cx(td, 'tabular text-right text-ink')}>{(grp.rate * 100).toFixed(1)}%</td>
                    <td className={td}>
                      <PassChip passed={grp.passed} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </Card>
      </section>

      <SuccessMetrics />
    </div>
  )
}

function ReportRow({ r, open }: { r: Report; open: boolean }) {
  const summary = r.summary ?? {}
  // The evaluation suite's report reads target by target (teams-1); a report of any other shape, as figures.
  const evaluation = evaluationFacts(summary)
  const facts = reportFacts(summary)
  return (
    <Disclosure
      open={open}
      summary={
        <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span>
            {/* The title leaves out the requirement id (for example "(FR-25)"), an internal term. */}
            <span className="block text-base font-semibold text-ink">{humanize(r.kind.replace(/\s*\(FR-\d+\)/g, ''))}</span>
            <span className="block text-sm text-muted">{formatDate(r.createdAt.slice(0, 10))}</span>
          </span>
          <PassChip passed={r.passed} />
        </span>
      }
    >
      {evaluation ? (
        <EvaluationReport e={evaluation} seconds={summary.durationSeconds} />
      ) : (
        <>
          {facts.headline && <p className="mb-3 max-w-3xl text-sm leading-relaxed text-ink">{facts.headline}</p>}
          {facts.rows.length ? (
            <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
              {facts.rows.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-sm">
                  <dt className="text-ink-soft">{row.label}</dt>
                  <dd className="tabular text-right font-semibold text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            !facts.headline && <p className="text-sm text-ink-soft">This report has no summary figures.</p>
          )}
          {facts.more > 0 && <p className="mt-2 text-xs text-muted">{facts.more} more figures are in the full report.</p>}
        </>
      )}
    </Disclosure>
  )
}

/** One row of an evaluation report: a long name wraps, and its value then keeps to the right on the line below it (320 px). */
const EVALUATION_ROW = 'flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line py-2 text-sm'

/**
 * The evaluation suite's report (FR-25, teams-1): its duration, every target with its value and result, the routing and
 * answer-check counts and the test questions it missed, then what was not met and its limitations, all in one column.
 */
function EvaluationReport({ e, seconds }: { e: EvaluationFacts; seconds: unknown }) {
  const row = (label: string, value: string) => (
    <div className={EVALUATION_ROW}>
      <dt className="min-w-0 text-ink-soft">{label}</dt>
      <dd className="tabular ml-auto text-right font-semibold text-ink">{value}</dd>
    </div>
  )
  return (
    <>
      <dl className="max-w-3xl">
        {typeof seconds === 'number' && row('Duration', duration(seconds))}
        {e.targets.map((t) => (
          <div key={t.name} className={EVALUATION_ROW}>
            <dt className="min-w-0 text-ink-soft">{t.name}</dt>
            <dd className="ml-auto flex items-baseline gap-2">
              <span className="tabular font-semibold text-ink">{t.value}</span>
              <PassChip passed={t.passed} />
            </dd>
          </div>
        ))}
        {e.routing && row('Routing questions by answer type', e.routing)}
        {e.answerCheck && row('Answer check', e.answerCheck)}
        <div className={EVALUATION_ROW}>
          <dt className="min-w-0 text-ink-soft">Missed test questions</dt>
          <dd className="tabular ml-auto font-semibold text-ink">{e.missed.length || 'None'}</dd>
          {e.missed.length > 0 && (
            <dd className="basis-full">
              <ul className="list-disc space-y-1 pl-5 leading-relaxed text-ink-soft">
                {e.missed.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </dd>
          )}
        </div>
      </dl>
      {e.notMet.map((s) => (
        <p key={s} className="mt-3 max-w-3xl text-sm leading-relaxed text-ink">
          {s}
        </p>
      ))}
      {e.limitations.length > 0 && <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">Limitations: {e.limitations.join(' ')}</p>}
    </>
  )
}

// ---------------------------------------------------------------- success metrics (R-11)

/** "45 s", "1 min 5 s", "2 min". */
const duration = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`)
/** Counts, never percentages: "3 of 5", or "None yet" before there is anything to count. */
const outOf = (n: number, total: number) => (total ? `${n} of ${total}` : 'None yet')
/** "12 · 5", two counts kept on one line: a phone's narrow value column would otherwise break after the dot. */
const pair = (a: number, b: number) => `${a}\u00a0·\u00a0${b}`
/** A count as an HR business partner, then as a manager (UX-21). */
const asRoles = <T extends { role: WorkRole }>(rows: T[], count: (r: T) => number) => {
  const [hrbp, manager] = WORK_ROLES.map((role) => {
    const r = rows.find((x) => x.role === role)
    return r ? count(r) : 0
  })
  return pair(hrbp, manager)
}

type MetricRow = [label: string, value: string]

/** How every count is read, said once in How these are counted (DG-3, D193). */
const COUNTING_NOTE =
  'One account holds every role, so the figures count sign-ins and actions, not people, and they include the team’s own demo and test use. Actions recorded before roles were kept count only in the totals, and actions from a session already open when measuring began are not linked to a sign-in. Restating a verdict is still checked with testers.'

/** PRD Section 10 followed in use, from first-party events with no names, ids or free text (R-11). */
function SuccessMetrics() {
  const state = useApi<SuccessMetricsDto>('/success-metrics')
  const m = state.data
  const groups = m ? metricGroups(m) : []
  return (
    <section aria-label="Success metrics from use">
      <h2 className="font-serif text-2xl leading-tight">Success metrics from use</h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink">Counts of a few actions, with no names, ids or free text.</p>
      {state.error ? (
        <ErrorState className="mt-4" error={state.error} onRetry={state.reload} />
      ) : !m ? (
        <LoadingState label="Loading the success metrics" className="py-8" />
      ) : m.events === 0 ? (
        <EmptyState className="mt-4" title="Nothing measured yet" text="Counts start with the next sign-in." />
      ) : (
        <>
          {/* The counts first; how each group is counted one tap away, word for word. */}
          <Card className="mt-4 px-6">
            <Disclosure summary={<span className="text-sm font-semibold text-ink">How these are counted</span>}>
              <div className="max-w-3xl space-y-2 text-sm leading-relaxed text-ink-soft">
                <p>{COUNTING_NOTE}</p>
                {groups.map((g) => (
                  <p key={g.title}>
                    <span className="font-semibold text-ink">{g.title}:</span> {g.note}
                  </p>
                ))}
              </div>
            </Disclosure>
            {groups.map((g) => (
              <MetricGroup key={g.title} title={g.title} note={g.target} rows={g.rows} />
            ))}
          </Card>
          {m.activation.signIns < 10 && <p className="mt-2 text-xs text-muted">Fewer than 10 sign-ins so far, so read these as early counts, not rates.</p>}
        </>
      )}
    </section>
  )
}

/**
 * The six groups, each counted on the server (server/analysis/successMetrics.ts) and only worded here. `note` says how a
 * group is counted, under How these are counted; `target`, shown under its title, is the PRD target it is read against.
 */
function metricGroups({ activation: a, logging: l, checkIns: c, filters: f, firstRun, loopy: y }: SuccessMetricsDto): { title: string; note: string; target?: string; rows: MetricRow[] }[] {
  const reached = (step: FirstRunStep) => firstRun.find((x) => x.step === step)?.signIns ?? 0
  const shown = reached('shown')
  return [
    {
      title: 'Opening a verdict',
      note: 'Sign-ins as an HR business partner or manager, and whether an intervention page or Ask answer with a verdict followed in the same session.',
      rows: [
        ['Sign-ins', String(a.signIns)],
        ['Opened a verdict in the same session', outOf(a.openedVerdict, a.signIns)],
        ['Within 10 minutes of signing in', outOf(a.within10Minutes, a.signIns)],
        ['Verdicts opened (intervention page · Ask)', pair(a.fromDetail, a.fromAsk)],
        ['Verdicts opened (HR business partner · manager)', asRoles(a.byRole, (r) => r.verdictsOpened)],
        ['Showing a meaningful improvement', outOf(a.improvements, a.verdictsOpened)],
      ],
    },
    {
      title: 'Logging an intervention',
      note: 'Time from opening Log intervention to saving it. The product requirements’ target is at least 8 of 10 first-time users under two minutes, with a median under two minutes.',
      target: 'Target: at least 8 of 10 first-time users in under two minutes; median under two minutes.',
      rows: [
        ['Saves', String(l.saves)],
        ...l.byDevice.flatMap((d): MetricRow[] => {
          const prefix = d.device === 'phone' ? 'On a phone' : 'On a computer'
          return [
            [`${prefix}: median time`, d.medianSeconds === null ? 'No timed saves yet' : `${duration(d.medianSeconds)} from ${plural(d.timed, 'save')}`],
            [`${prefix}: under two minutes`, outOf(d.underTwoMinutes, d.timed)],
          ]
        }),
        ['Filled from a description', outOf(l.withAiFill, l.saves)],
      ],
    },
    {
      title: 'Check-in answers',
      note: 'Answers recorded in ImpactLoop. An undone answer is a correction, such as a mis-tap.',
      rows: [
        ['Recorded', String(c.recorded)],
        ...c.responses.map((r): MetricRow => [r.response, outOf(r.count, c.recorded)]),
        ['Marked late', outOf(c.late, c.recorded)],
        ['Recorded on a phone', outOf(c.onPhone, c.recorded)],
        // A plain count: an undone answer may have been recorded before measuring began.
        ['Undone', String(c.undone)],
      ],
    },
    {
      title: 'Narrowing the interventions list',
      note: 'Counted when the list opens and each time its view or filters change, once they have held for a moment, so arrowing through the tabs counts only the tab it stops on. Typed team names are never recorded, only that a search was used.',
      rows: [
        ['List views', String(f.listViews)],
        ['With a result chosen', outOf(f.withResult, f.listViews)],
        ['Meaningful improvement chosen', outOf(f.improvements, f.listViews)],
        ['With a team search', outOf(f.searched, f.listViews)],
        ['List views (HR business partner · manager)', asRoles(f.byRole, (r) => r.listViews)],
        ['Meaningful improvement chosen (HR business partner · manager)', asRoles(f.byRole, (r) => r.improvements)],
      ],
    },
    {
      title: 'First-run path',
      note: 'Sign-ins that reached each step of the Start here card on Home, counted only in sign-ins where the card was shown.',
      rows: [
        ['Card shown', String(shown)],
        ['Opened the example verdict', outOf(reached('verdict'), shown)],
        ['Opened Ask with the example question', outOf(reached('ask'), shown)],
        ['Opened Log intervention', outOf(reached('log'), shown)],
        ['Dismissed the card', outOf(reached('dismissed'), shown)],
      ],
    },
    {
      // I6: the browser reports two of these, and they say so.
      title: 'Loopy’s cards',
      note: 'Changes Loopy prepared and what became of them. Cards opened in the form instead, and why one was cancelled, are reported by the browser; a cancel’s reason is an optional tap.',
      rows: [
        ['Cards made', String(y.proposed)],
        ['Saved with Confirm', outOf(y.saved, y.proposed)],
        ['Cancelled', outOf(y.cancelled, y.proposed)],
        ['Refused by the app', outOf(y.refused, y.proposed)],
        ['Opened in the form instead (reported by the browser)', outOf(y.edited, y.proposed)],
        ...y.reasons.map((r): MetricRow => [`Why cancelled: ${CANCEL_REASON_LABELS[r.reason]} (reported by the browser)`, outOf(r.count, y.cancelled)]),
      ],
    },
  ]
}

/** One group in the evaluation reports' two-column row style. */
function MetricGroup({ title, note, rows }: { title: string; note?: string; rows: MetricRow[] }) {
  return (
    <div className="border-t border-line py-5 first:border-t-0">
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {note && <p className="mt-0.5 max-w-3xl text-sm text-muted">{note}</p>}
      <dl className="mt-2 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-sm">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="tabular text-right font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
