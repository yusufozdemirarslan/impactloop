import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronDown, Loader2 } from 'lucide-react'
import { measureName, type MenuDto, type PendingActionDto, type PortfolioDto } from '../../types'
import { api, useApi } from '../../lib/api'
import { plural, resultLine } from '../../lib/format'
import { refusalOf, type Refusal } from '../../lib/refusals'
import { useAuth } from '../layout/AuthContext'
import { Button, Chip, KeyValue, moveFocus, TextLink } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'
import { CardAlert, ProposalCard } from './ProposalCard'

// Rules-only Loopy cards an HR business partner opens from the opening block (G1, G3): built by the rules on the server
// with no model call, drawn as a local turn that is never stored, and read live, so a replay is always current.

export function Collapsible({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group border-t border-line first:border-t-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-semibold text-ink hover:text-brand-strong active:text-brand-strong [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  )
}

export function Links({ links }: { links: { text: string; to: string; state?: unknown }[] }) {
  if (!links.length) return null
  return (
    <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
      {links.map((l) => (
        <TextLink key={l.to} to={l.to} state={l.state}>
          {l.text}
        </TextLink>
      ))}
    </div>
  )
}

/** E1's printable brief for one team, on Interventions. */
export const briefLink = (teamId: string) => `/interventions?team=${teamId}&view=review`

/**
 * G1: each type as leadership summaries put it, then every result under its next step in PRD Section 7's order, teams by
 * name inside each group, groups folded. Nothing is grouped while a reviewer mode is on. Never ranked, never a Stop link.
 */
export function PortfolioBlock() {
  const state = useApi<PortfolioDto>('/ask/portfolio', { recall: false, live: true })
  const d = state.data
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />
  if (!d) return <LoadingState label="Loading the decision view" className="py-3" />
  return (
    <div className="space-y-4">
      {d.paused ? (
        <p className="text-sm text-ink-soft">{d.note}</p>
      ) : (
        <>
          <p className="max-w-xl text-pretty text-sm leading-snug text-ink">Built by the rules. The manager and team decide each one.</p>
          <div>
            <p className="text-xs font-semibold text-muted">By intervention type, as leadership summaries put it</p>
            {d.types.length ? (
              <ul className="mt-1 space-y-2">
                {d.types.map((t) => (
                  <li key={t.type} className="border-l-3 border-line px-3 py-1 text-sm leading-snug">
                    <p className="font-semibold text-ink">
                      {t.type}: {t.recommendation}
                    </p>
                    <p className="mt-0.5 text-ink-soft">{t.reason}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">No type has verdicts from at least 4 of your teams yet.</p>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-muted">By next step, in the rules’ order, teams by name</p>
            <div className="mt-1 border-y border-line">
              {d.groups.map((g) => (
                <Collapsible
                  key={g.nextStep}
                  title={
                    <>
                      {g.nextStep} <span className="font-normal text-muted">{g.results.length}</span>
                    </>
                  }
                >
                  <ul className="space-y-2">
                    {g.results.map((r) => (
                      <li key={r.interventionId} className="border-l-3 border-line px-3 py-1 text-sm leading-snug">
                        <Link to={`/interventions/${r.interventionId}`} className="break-words font-semibold">
                          {r.teamName} · {r.typeLabel} ({r.interventionId})
                        </Link>
                        <p className="mt-0.5 text-ink">{resultLine(r)}</p>
                        <p className="mt-0.5 text-ink-soft">{r.nextStepReason}</p>
                        <Links links={[...r.links, { text: `${r.teamName}’s review brief`, to: briefLink(r.teamId) }]} />
                      </li>
                    ))}
                  </ul>
                </Collapsible>
              ))}
            </div>
          </div>
        </>
      )}
      <Chip tone="neutral">Synthetic data</Chip>
    </div>
  )
}

type Entry = MenuDto['uncategorized'][number]
/** Card states in which the entry is being categorized, or was: it no longer waits here. */
const LIVE = new Set<PendingActionDto['status']>(['pending', 'running', 'done'])
const byTeam = (a: Entry, b: Entry) => a.teamName.localeCompare(b.teamName, 'en', { numeric: true }) || a.startDate.localeCompare(b.startDate)

/**
 * G3: the waiting "Other" entries one at a time, in team-name order, read live from Menu's own list: each as plain facts
 * beside every option's own description and definition of done, retired ones marked as Menu marks them, with no mark or
 * guess. Choosing makes a card that only its Confirm saves, in Menu's words (D51, D27), with Undo; Leave waiting has the
 * same weight. One entry per card, never all at once.
 */
export function CategorizeBlock() {
  const { user } = useAuth()
  const id = useId()
  const state = useApi<MenuDto>('/menu', { recall: false, live: true })
  const [left, setLeft] = useState<string[]>([])
  const [cards, setCards] = useState<{ entry: string; action: PendingActionDto }[]>([])
  const [sending, setSending] = useState<string | null>(null)
  const [refused, setRefused] = useState<{ entry: string; category: string; refusal: Refusal } | null>(null)
  // Leave waiting takes its entry away, and the tapped control with it: focus moves to the next entry, or to the line
  // that ends the list.
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    if (moved) moveFocus(document.getElementById(`${id}-next`))
  }, [moved])
  const d = state.data
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />
  if (!d) return <LoadingState label="Loading the waiting entries" className="py-3" />
  const taken = new Set(cards.filter((c) => LIVE.has(c.action.status)).map((c) => c.entry))
  const waiting = [...d.uncategorized].sort(byTeam).filter((e) => !left.includes(e.id) && !taken.has(e.id))
  // One at a time: the next entry shows once the open card is decided.
  const entry = cards.some((c) => c.action.status === 'pending') ? undefined : waiting[0]

  const choose = (e: Entry, category: string) => {
    if (sending) return
    setSending(category)
    setRefused(null)
    api<{ action: PendingActionDto }>('/ask/actions', { body: { kind: 'categorize', input: { interventionId: e.id, category } } })
      .then(({ action }) => setCards((c) => [...c, { entry: e.id, action }]))
      .catch((err: unknown) => setRefused({ entry: e.id, category, refusal: refusalOf(err, user.role) }))
      .finally(() => setSending(null))
  }
  const leave = (e: Entry) => {
    setLeft((l) => [...l, e.id])
    setRefused(null)
    setMoved((n) => n + 1)
  }
  const settle = (action: PendingActionDto) => setCards((c) => c.map((x) => (x.action.id === action.id ? { ...x, action } : x)))
  const title = entry && `Other entry on ${entry.teamName}`

  return (
    <div className="space-y-4">
      {cards.map((c) => (
        <ProposalCard key={c.action.id} action={c.action} takeFocus onSettled={settle} />
      ))}
      {entry ? (
        <div key={entry.id} id={`${id}-next`} role="group" aria-labelledby={`${id}-title`} className="space-y-3">
          <p className="text-xs font-semibold text-muted">
            Waiting to be categorized <span className="font-normal">{waiting.length}</span>
          </p>
          <p id={`${id}-title`} className="text-sm font-semibold text-ink">
            {title}
          </p>
          {/* The entry's name is someone's typed text: inert, in its own labelled row, never in a title or a button. */}
          <dl className="space-y-1">
            <KeyValue label="Name">
              <span className="wrap-anywhere">{entry.otherName ?? 'Unnamed entry'}</span>
            </KeyValue>
            <KeyValue label="Team">{entry.teamName}</KeyValue>
            <KeyValue label="Focus item">{measureName(entry.focusItem)}</KeyValue>
            <KeyValue label="Intended outcome">{measureName(entry.outcome)}</KeyValue>
          </dl>
          <ul className="divide-y divide-line border-y border-line">
            {d.menu.map((m) => (
              <li key={m.id} className="py-3 text-sm leading-snug">
                <p className="font-semibold text-ink">
                  {m.type}
                  {m.status === 'Retired' ? ' (retired)' : ''}
                </p>
                <p className="mt-0.5 text-ink-soft">{m.description}</p>
                <p className="mt-0.5 text-ink-soft">Done means: {m.definitionOfDone}</p>
                <Button variant="secondary" size="sm" className="mt-2 max-sm:h-11 max-sm:w-full" onClick={() => choose(entry, m.type)} disabled={!!sending}>
                  {sending === m.type && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  Categorize as {m.type}
                </Button>
                {refused?.entry === entry.id && refused.category === m.type && (
                  <CardAlert refusal={refused.refusal} form={`/menu?entry=${entry.id}`} title={title!} onRetry={() => choose(entry, m.type)} />
                )}
              </li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" className="max-sm:h-11 max-sm:w-full" onClick={() => leave(entry)} disabled={!!sending}>
            Leave waiting
          </Button>
        </div>
      ) : (
        !cards.some((c) => c.action.status === 'pending') && (
          <div id={`${id}-next`} className="text-sm text-ink-soft">
            {left.length ? (
              <>
                <p>{plural(left.length, 'entry', 'entries')} left waiting.</p>
                <TextLink to="/menu" className="mt-1">
                  Go to menu
                </TextLink>
              </>
            ) : (
              <p>None are waiting in your units. New ones appear here when teams log them.</p>
            )}
          </div>
        )
      )}
      <Chip tone="neutral">Synthetic data</Chip>
    </div>
  )
}
