import { useId, useState, type ReactNode } from 'react'
import { EyeOff, PauseCircle } from 'lucide-react'
import { FUNCTIONS, PLAYBOOK_MIN, VERDICT_LABELS, measureName, type FunctionName, type PlaybookCell, type PlaybookDto, type VerdictLabel } from '../types'
import { useApi } from '../lib/api'
import { logLink } from '../lib/logLink'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, CardHeader, Container, Eyebrow, PageHeader, Select, Tabs, TextLink, cx, tabPanelProps } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { VerdictBars } from '../components/charts/charts'

const SHORT_FUNCTION: Record<FunctionName, string> = { 'Customer service': 'Service', 'Card disputes and fraud': 'Disputes' }

// Same theme tokens as the chart's verdict colors.
const SWATCH: Record<VerdictLabel, string> = {
  'Meaningful improvement': 'bg-chart-improve',
  'No meaningful change': 'bg-chart-neutral',
  'Mixed result': 'bg-chart-mixed',
  Decline: 'bg-chart-decline',
}

type MenuEntry = PlaybookDto['menu'][number]

/** Verdicts inside one shown cell (never added across cells). */
const verdictsIn = (c: PlaybookCell) => VERDICT_LABELS.reduce((n, l) => n + c.counts[l], 0)

/** FR-11: verdicts by intervention type and function, filterable by intended outcome. Types keep menu order: never ranked or totaled across cells. */
export default function PlaybookPage() {
  const { meta } = useAuth()
  const [fn, setFn] = useState<FunctionName>('Customer service')
  const [outcome, setOutcome] = useState('all')
  const panelId = useId()
  return (
    <>
      <Container>
        <PageHeader
          eyebrow="Playbook · organization-wide"
          title="What has worked for similar teams"
          description="Verdicts that followed each intervention type across the organization, unsuccessful ones included. They show what coincided with each type, not what it will do for your team."
          actions={
            <Select
              label="Intended outcome"
              value={outcome}
              onChange={setOutcome}
              options={[{ value: 'all', label: 'All intended outcomes' }, ...meta.outcomes.map((o) => ({ value: o.id, label: o.intendedOutcome }))]}
              className="w-64"
            />
          }
        />
        <Tabs label="Function" value={fn} onChange={setFn} options={FUNCTIONS.map((f) => ({ value: f, label: f }))} panelId={panelId} />
      </Container>
      <div {...tabPanelProps(panelId, fn)}>
        {/* Keyed by outcome so a slower, older response can never replace the newer one. */}
        <PlaybookResults key={outcome} outcome={outcome} fn={fn} onShowAll={() => setOutcome('all')} />
      </div>
    </>
  )
}

function PlaybookResults({ outcome, fn, onShowAll }: { outcome: string; fn: FunctionName; onShowAll: () => void }) {
  const state = useApi<PlaybookDto>(`/playbook?outcome=${encodeURIComponent(outcome)}`)
  return (
    <Loadable state={state} label="Loading the playbook">
      {(p) => (
        <Container className="pb-16 pt-8">
          <Playbook p={p} fn={fn} onShowAll={onShowAll} />
        </Container>
      )}
    </Loadable>
  )
}

function Playbook({ p, fn, onShowAll }: { p: PlaybookDto; fn: FunctionName; onShowAll: () => void }) {
  const { user, meta } = useAuth()
  if (!p.cells.length)
    return <EmptyState title="No playbook results yet" text="Results appear once intervention types have verdicts. Log interventions and record check-ins so verdicts can follow." />

  const filtered = p.outcome !== 'all'
  const outcomeLabel = meta.outcomes.find((o) => o.id === p.outcome)?.intendedOutcome ?? p.outcome
  // Types keep the server's menu order everywhere on this page: nothing is ranked or sorted by results.
  const types = [...new Set(p.cells.map((c) => c.type))]
  const cellOf = (type: string, f: FunctionName) => p.cells.find((c) => c.type === type && c.function === f)
  const rows = types.map((type) => ({ type, cell: cellOf(type, fn) }))
  const shown = rows.flatMap(({ cell }) => (cell && !cell.suppressed ? [cell] : []))
  // One bar per shown type in this function; hidden cells stay out of the chart.
  const bars = shown.map((c) => ({ name: c.type, ...c.counts }))
  const tooFew = !p.paused && rows.some(({ cell }) => !cell || (cell.suppressed && !cell.withdrawn))

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
      <Card className="flex flex-col">
        <CardHeader eyebrow={`In menu order · ${fn}`} title="Intervention types" />
        {p.paused ? (
          <div className="flex items-start gap-3 border-b border-line bg-surface-raised px-6 py-4">
            <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
            <p className="text-[13px] text-ink-soft">
              <strong className="font-semibold text-ink">Verdicts are paused by reviewers.</strong> No counts are shown until reviewers resume them.
            </p>
          </div>
        ) : (
          !shown.length && (
            <div className="border-b border-line px-6 py-5">
              <p className="text-sm text-ink-soft">
                {filtered
                  ? `No intervention type aimed at ${outcomeLabel.toLowerCase()} has verdicts from at least ${PLAYBOOK_MIN} teams in this function yet. Try another function or outcome.`
                  : `No intervention type has verdicts from at least ${PLAYBOOK_MIN} teams in this function yet. Try another function.`}
              </p>
              {filtered && (
                <Button variant="secondary" size="sm" className="mt-3" onClick={onShowAll}>
                  Show all intended outcomes
                </Button>
              )}
            </div>
          )
        )}
        <ol className="divide-y divide-line">
          {rows.map(({ type, cell }, i) => (
            <TypeRow
              key={type}
              n={i + 1}
              type={type}
              menu={p.menu.find((m) => m.type === type)}
              cell={cell}
              paused={p.paused}
              reason={p.withdrawals.find((w) => w.type === type && w.function === fn)?.reason}
              canLog={user.screens.includes('log')}
              canList={user.screens.includes('interventions')}
            />
          ))}
        </ol>
        {tooFew && (
          <p className="mt-auto flex items-start gap-2 border-t border-line bg-surface-raised px-6 py-4 text-[13px] text-ink-soft">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
            <span>
              <strong className="font-semibold text-ink">Too few teams:</strong> verdicts from fewer than {PLAYBOOK_MIN} teams. Counts are hidden, and no total reveals them by
              subtraction.
            </span>
          </p>
        )}
      </Card>

      <div className="space-y-8">
        <Card className="p-6">
          <h2 className="mb-3 font-sans text-sm font-semibold text-ink">Verdict counts by type · {fn}</h2>
          {bars.length ? (
            // Axis plus a fixed band per type, so one bar is as thick as five.
            <VerdictBars data={bars} height={34 + bars.length * 37} label={`Verdict counts by type · ${fn}`} />
          ) : (
            <p className="text-sm text-ink-soft">{p.paused ? 'No counts while verdicts are paused.' : `No type has verdicts from at least ${PLAYBOOK_MIN} teams in this function yet.`}</p>
          )}
        </Card>
        {/* While verdicts are paused every cell is hidden, so the overview has nothing to show. */}
        {!p.paused && <AllCells types={types} cellOf={cellOf} />}
      </div>
    </div>
  )
}

function TypeRow({ n, type, menu, cell, paused, reason, canLog, canList }: { n: number; type: string; menu?: MenuEntry; cell?: PlaybookCell; paused: boolean; reason?: string; canLog: boolean; canList: boolean }) {
  const shown = !!cell && !cell.suppressed
  const loggable = canLog && menu?.status === 'Active'
  return (
    <li className="grid grid-cols-[44px_minmax(0,1fr)] gap-3 px-6 py-5 sm:grid-cols-[56px_minmax(0,1fr)] sm:gap-4">
      <span aria-hidden className={cx('font-serif text-[30px] font-light leading-none sm:text-[36px]', shown ? 'text-brand-strong' : 'text-subtle')}>
        {String(n).padStart(2, '0')}
      </span>
      <div className="min-w-0">
        {menu && (
          <Eyebrow>
            {menu.focusItem} · {measureName(menu.outcome)}
          </Eyebrow>
        )}
        <h3 className="mt-1 font-serif text-[22px] leading-tight text-ink">{type}</h3>
        {cell && !cell.suppressed ? (
          <Counts c={cell} />
        ) : cell?.withdrawn ? (
          <>
            <Hidden>Withdrawn by reviewers</Hidden>
            {reason && <p className="mt-1 text-[12px] text-muted">{reason}</p>}
          </>
        ) : paused ? null : (
          <Hidden>Too few teams</Hidden>
        )}
        {/* The type's interventions in the reader's teams, and, for every active option whatever its results, Log: links,
            never a recommendation (R-12). Screen readers hear the type too, so each row's links differ: one whole hidden
            name, as in the table below (a hidden ": type" alone is read with a space before the colon). */}
        {(canList || loggable) && (
          <div className="no-print mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {canList && (
              <TextLink to={`/interventions?type=${encodeURIComponent(type)}`}>
                <span aria-hidden>View interventions</span>
                <span className="sr-only">View interventions: {type}</span>
              </TextLink>
            )}
            {loggable && (
              <TextLink to={logLink({ type })}>
                <span aria-hidden>Log this intervention</span>
                <span className="sr-only">Log this intervention: {type}</span>
              </TextLink>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

function Hidden({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-muted">
      <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

function Counts({ c }: { c: PlaybookCell }) {
  const total = verdictsIn(c)
  const labels = VERDICT_LABELS.filter((l) => c.counts[l] > 0)
  return (
    <>
      <p className="mt-1 text-sm text-ink-soft">
        <strong className="tabular font-semibold text-ink">
          {c.counts['Meaningful improvement']} of {total}
        </strong>{' '}
        verdicts showed a meaningful improvement · {c.teams} teams · {c.tier3} at Tier 3, {c.tier2} at Tier 2
        {c.overlaps ? ` · ${c.overlaps} with overlapping interventions` : ''}
      </p>
      {/* The line under the bar gives the same counts as text. */}
      <div className="mt-3 flex h-2.5 overflow-hidden rounded-[1px]" aria-hidden>
        {labels.map((l) => (
          <span key={l} className={cx('border-r border-canvas last:border-0', SWATCH[l])} style={{ width: `${(c.counts[l] / total) * 100}%` }} />
        ))}
      </div>
      <p className="tabular mt-1.5 text-[12px] text-muted">{labels.map((l) => `${c.counts[l]} ${l.toLowerCase()}`).join(' · ')}</p>
    </>
  )
}

function AllCells({ types, cellOf }: { types: string[]; cellOf: (type: string, f: FunctionName) => PlaybookCell | undefined }) {
  return (
    <Card>
      <CardHeader eyebrow="All cells" title="Meaningful improvement by type and function" />
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-muted">
            <tr>
              <th scope="col" className="py-2 pl-6 pr-2 font-semibold">
                Type
              </th>
              {FUNCTIONS.map((f) => (
                <th key={f} scope="col" className="px-2 py-2 font-semibold last:pr-6">
                  <span aria-hidden>{SHORT_FUNCTION[f]}</span>
                  <span className="sr-only">{f}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {types.map((type) => (
              <tr key={type}>
                <th scope="row" className="py-2.5 pl-6 pr-2 text-left font-semibold text-ink">
                  {type}
                </th>
                {FUNCTIONS.map((f) => {
                  const c = cellOf(type, f)
                  return (
                    <td key={f} className="tabular px-2 py-2.5 text-ink-soft last:pr-6">
                      {c && !c.suppressed ? `${c.counts['Meaningful improvement']} of ${verdictsIn(c)}` : <span className="text-muted">{c?.withdrawn ? 'Withdrawn' : 'Too few teams'}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-6 py-3 text-[12px] leading-relaxed text-muted">
        Cells need verdicts from at least {PLAYBOOK_MIN} teams. &ldquo;Other&rdquo; entries join only after an HR business partner categorizes them. Interventions logged during use are not
        included.
      </p>
    </Card>
  )
}
