import { useId, useRef, type ReactNode } from 'react'
import { EyeOff, PauseCircle } from 'lucide-react'
import { FUNCTIONS, PLAYBOOK_MIN, VERDICT_LABELS, measureName, type FunctionName, type PlaybookCell, type PlaybookDto } from '../types'
import { useApi } from '../lib/api'
import { logLink } from '../lib/logLink'
import { useUrlChoice } from '../lib/urlState'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, CardHeader, Container, Eyebrow, PageHeader, ScrollRegion, Select, Tabs, TextLink, tabPanelProps, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { VerdictBars } from '../components/charts/charts'

const SHORT_FUNCTION: Record<FunctionName, string> = { 'Customer service': 'Service', 'Card disputes and fraud': 'Disputes' }

type MenuEntry = PlaybookDto['menu'][number]

/** Verdicts inside one shown cell (never added across cells). */
const verdictsIn = (c: PlaybookCell) => VERDICT_LABELS.reduce((n, l) => n + c.counts[l], 0)

/** FR-11: verdicts by intervention type and function, filterable by intended outcome. Types keep menu order: never ranked or totaled across cells. */
export default function PlaybookPage() {
  const { meta } = useAuth()
  // The function and the intended outcome live in the address (UX-07), so Back from a type's interventions, a reload and
  // a shared link keep the comparison.
  const [fn, setFn] = useUrlChoice<FunctionName>('fn', 'Customer service', FUNCTIONS)
  const [outcome, setOutcome] = useUrlChoice<string>('outcome', 'all', ['all', ...meta.outcomes.map((o) => o.id)])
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
              className="w-full sm:w-64"
              inAddress
            />
          }
        />
        <Tabs label="Function" value={fn} onChange={setFn} options={FUNCTIONS.map((f) => ({ value: f, label: f }))} panelId={panelId} />
      </Container>
      <PlaybookResults outcome={outcome} fn={fn} panelId={panelId} onShowAll={() => setOutcome('all')} />
    </>
  )
}

/**
 * The chosen function's panel. While another outcome's results load, the last ones stay on screen and the panel is busy:
 * useApi keeps its data while the next request runs and never lets an older response replace a newer one (UX-16).
 */
function PlaybookResults({ outcome, fn, panelId, onShowAll }: { outcome: string; fn: FunctionName; panelId: string; onShowAll: () => void }) {
  const state = useApi<PlaybookDto>(`/playbook?outcome=${encodeURIComponent(outcome)}`, { live: true })
  return (
    // Busy only while loading: React writes aria-busy="false" for false, so at rest it is left out.
    <div {...tabPanelProps(panelId, fn)} aria-busy={state.loading || undefined}>
      <Loadable state={state} label="Loading the playbook">
        {(p) => (
          <Container className="pt-8">
            <Playbook p={p} fn={fn} onShowAll={onShowAll} />
          </Container>
        )}
      </Loadable>
    </div>
  )
}

function Playbook({ p, fn, onShowAll }: { p: PlaybookDto; fn: FunctionName; onShowAll: () => void }) {
  const { user, meta } = useAuth()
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
  // Show all intended outcomes leaves with the note it sits in once every outcome's results show: focus goes to the note
  // when it still says none shows in this function, or else to the first type now in its place (A11Y-01).
  const noneShown = useRef<HTMLParagraphElement>(null)
  const typeList = useRef<HTMLOListElement>(null)
  useFocusHandoff(!p.paused && filtered && rows.length > 0 && !shown.length, { onClose: () => noneShown.current ?? typeList.current?.querySelector<HTMLElement>('h3') })
  if (!p.cells.length)
    return <EmptyState title="No playbook results yet" text="Results appear once intervention types have verdicts. Log interventions and record check-ins so verdicts can follow." />

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
      <Card className="flex flex-col">
        {/* The chosen tab names the function; the chart's table of numbers keeps it in its caption (CNT-01). */}
        <CardHeader eyebrow="In menu order" title="Intervention types" />
        {p.paused ? (
          <div className="flex items-start gap-3 border-b border-line bg-surface px-6 py-4">
            <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
            <p className="text-sm text-ink-soft">
              <strong className="font-semibold text-ink">Verdicts are paused by reviewers.</strong> No counts are shown until reviewers resume them.
            </p>
          </div>
        ) : (
          !shown.length && (
            <div className="border-b border-line px-6 py-5">
              {/* A type can be hidden for too few teams, by the subtraction rule or by a reviewers' withdrawal, so the note
                  claims no team count; each row still reads Too few teams or Withdrawn by reviewers (teams-2, D93). */}
              <p ref={noneShown} className="text-sm text-ink-soft">
                {filtered
                  ? `No intervention type aimed at ${outcomeLabel.toLowerCase()} can be shown in this function yet. Try another function or outcome.`
                  : 'No intervention type can be shown in this function yet. Try another function.'}
              </p>
              {filtered && (
                <Button variant="secondary" size="sm" className="mt-3" onClick={onShowAll}>
                  Show all intended outcomes
                </Button>
              )}
            </div>
          )
        )}
        <ol ref={typeList} className="divide-y divide-line">
          {rows.map(({ type, cell }) => (
            <TypeRow
              key={type}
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
          <p className="mt-auto flex items-start gap-2 border-t border-line bg-surface px-6 py-4 text-sm text-ink-soft">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
            {/* With an intended outcome chosen, a type with verdicts from more teams can be hidden too, so that subtracting
                it from its unfiltered count cannot reveal a smaller group; the note says so, never which (B20). */}
            <span>
              <strong className="font-semibold text-ink">Too few teams:</strong> verdicts from fewer than {PLAYBOOK_MIN} teams, or hidden with them so that subtraction
              cannot reveal them. Counts are hidden, and no total reveals them.
            </span>
          </p>
        )}
      </Card>

      <div className="space-y-8">
        {/* Headed as the card under it is (a serif CardHeader title, no rule), so the column's two cards read as one set. From
            lg the top padding takes the eyebrow's place (18 px line plus 4 px), so its title lines up with the one beside it. */}
        <Card>
          <CardHeader title="Verdict counts by type" className="border-b-0 pb-0 lg:pt-9.5" />
          <div className="px-6 pb-6 pt-4">
            {bars.length ? (
              // Axis plus a fixed band per type, so one bar is as thick as five.
              <VerdictBars data={bars} height={34 + bars.length * 37} label={`Verdict counts by type · ${fn}`} />
            ) : (
              <p className="text-sm text-ink-soft">{p.paused ? 'No counts while verdicts are paused.' : 'No type can be shown in this function yet.'}</p>
            )}
          </div>
        </Card>
        {/* While verdicts are paused every cell is hidden, so the overview has nothing to show. */}
        {!p.paused && <AllCells types={types} cellOf={cellOf} />}
      </div>
    </div>
  )
}

function TypeRow({ type, menu, cell, paused, reason, canLog, canList }: { type: string; menu?: MenuEntry; cell?: PlaybookCell; paused: boolean; reason?: string; canLog: boolean; canList: boolean }) {
  const loggable = canLog && menu?.status === 'Active'
  return (
    <li className="px-6 py-5">
      <div className="min-w-0">
        {menu && (
          <Eyebrow>
            <span translate="no">{menu.focusItem}</span> · {measureName(menu.outcome)}
          </Eyebrow>
        )}
        <h3 className="mt-1 font-serif text-xl leading-tight text-ink">{type}</h3>
        {cell && !cell.suppressed ? (
          <Counts c={cell} />
        ) : cell?.withdrawn ? (
          <>
            <Hidden>Withdrawn by reviewers</Hidden>
            {reason && <p className="mt-1 text-xs text-muted">{reason}</p>}
          </>
        ) : paused ? null : (
          <Hidden>Too few teams</Hidden>
        )}
        {/* The type's interventions in the reader's teams, and, for every active option whatever its results, Log: links,
            never a recommendation (R-12). Screen readers hear the type too, so each row's links differ: one whole hidden
            name, as in the table below (a hidden ": type" alone is read with a space before the colon). */}
        {(canList || loggable) && (
          <div className="no-print mt-3 flex flex-wrap gap-x-5 gap-y-1">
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
    <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted">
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
      {/* Each count and phrase keeps to one line, with its separator, so the line breaks only between them; the first
          phrase alone may wrap, as it is too long for a phone. */}
      <p className="mt-1 max-w-xl text-pretty text-sm text-ink-soft">
        <strong className="tabular whitespace-nowrap font-semibold text-ink">
          {c.counts['Meaningful improvement']} of {total}
        </strong>{' '}
        verdicts showed a meaningful <span className="whitespace-nowrap">improvement ·</span>{' '}
        <span className="whitespace-nowrap">{c.teams} teams ·</span>{' '}
        <span className="whitespace-nowrap">{c.tier3} at Tier 3,</span>{' '}
        <span className="whitespace-nowrap">
          {c.tier2} at Tier 2{c.overlaps ? ' ·' : ''}
        </span>
        {c.overlaps ? (
          <>
            {' '}
            <span className="whitespace-nowrap">{c.overlaps} with overlapping interventions</span>
          </>
        ) : null}
      </p>
      {/* Each verdict's count as text; the chart beside the list draws them (CNT-01). */}
      <p className="tabular mt-1 text-xs text-muted">{labels.map((l) => `${c.counts[l]} ${l.toLowerCase()}`).join(' · ')}</p>
    </>
  )
}

function AllCells({ types, cellOf }: { types: string[]; cellOf: (type: string, f: FunctionName) => PlaybookCell | undefined }) {
  return (
    <Card>
      <CardHeader eyebrow="All cells" title="Meaningful improvement by type and function" className="border-b-0" />
      {/* Its cells hold no links, so on a narrow phone, where it scrolls, its box takes the tab stop (K11, A11Y-04). */}
      <ScrollRegion label="Meaningful improvement by type and function">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink text-xs text-ink">
            <tr>
              <th scope="col" className="py-2 pl-6 pr-2 font-semibold">
                Type
              </th>
              {FUNCTIONS.map((f) => (
                <th key={f} scope="col" className="px-2 py-2 text-right font-semibold last:pr-6">
                  <span aria-hidden>{SHORT_FUNCTION[f]}</span>
                  <span className="sr-only">{f}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {types.map((type) => (
              <tr key={type}>
                <th scope="row" className="py-2.5 pl-6 pr-2 text-left font-normal text-ink">
                  {type}
                </th>
                {FUNCTIONS.map((f) => {
                  const c = cellOf(type, f)
                  return (
                    <td key={f} className="tabular whitespace-nowrap px-2 py-2.5 text-right text-ink last:pr-6">
                      {c && !c.suppressed ? `${c.counts['Meaningful improvement']} of ${verdictsIn(c)}` : <span className="text-muted">{c?.withdrawn ? 'Withdrawn' : 'Too few teams'}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <p className="border-t border-line px-6 py-3 text-xs leading-relaxed text-muted">
        Cells need verdicts from at least {PLAYBOOK_MIN} teams. &ldquo;Other&rdquo; entries join only after an HR business partner categorizes them. Interventions logged during use are not
        included.
      </p>
    </Card>
  )
}
