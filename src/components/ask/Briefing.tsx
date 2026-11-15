import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { Link } from 'react-router'
import { ChevronDown, Loader2 } from 'lucide-react'
import type { BriefingDto, PendingActionDto } from '../../types'
import { api, type useApi } from '../../lib/api'
import { formatDate, plural, quarterLabel, resultLine } from '../../lib/format'
import { refusalOf, type Refusal } from '../../lib/refusals'
import { BRIEFING_TEXT, MOVED_TEXT } from '../../../shared/briefing'
import { useAuth } from '../layout/AuthContext'
import { Button, TextLink } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'
import { BRIEFING_ROWS, InlineCheckIns } from './CheckInRows'
import { CardAlert, LINK_TARGET, ProposalCard } from './ProposalCard'
import { Collapsible, Links } from './RulesCards'

// The quarter briefing (C2, C5, G5), which the bell's notice opens after a quarter add (F8): built by rules on the server,
// with no model call, and drawn here in the opening block, ahead of what needs the asker. Nothing on it writes: a check-in
// answer and "Request it" each make a card that only its Confirm runs.

/** Results listed before "Show more", as on Home's "Needs attention". */
const LIMIT = 5

/** A check-in's own on-time state, as FR-16 says it after an add. */
const onTime = (lateIfNow: boolean) => (lateIfNow ? 'marked late if recorded now' : 'on time if recorded before the next quarter is added')

/**
 * G5's tap: "Request it" makes a summary.request card; kept by the conversation, so both layouts show the same card. It
 * belongs to the quarter it asked for, so another quarter's briefing starts from its own Request it.
 */
export interface SummaryTap {
  quarter: string | null
  sending: boolean
  action: PendingActionDto | null
  refusal: Refusal | null
}

const IDLE: SummaryTap = { quarter: null, sending: false, action: null, refusal: null }

/** Card states in which the request may still be written, or was: no second Request it beside them. */
const LIVE = new Set<PendingActionDto['status']>(['pending', 'running', 'done'])

/** The briefing's summary request, shared by both layouts' copies; the card takes focus only as the tap makes it. */
export function useSummaryTap() {
  const { user } = useAuth()
  const [tap, setTap] = useState<SummaryTap>(IDLE)
  const made = useRef<string | null>(null)
  // Cleared after the render that drew the new card: a twin mounted by a later change of view never takes focus.
  useEffect(() => {
    made.current = null
  }, [tap])
  const request = (body: NonNullable<BriefingDto['summary']>['request']) => {
    if (tap.sending) return
    const quarter = body.input.quarterId
    setTap({ quarter, sending: true, action: null, refusal: null })
    api<{ action: PendingActionDto }>('/ask/actions', { body })
      .then(({ action }) => {
        made.current = action.id
        setTap({ quarter, sending: false, action, refusal: null })
      })
      .catch((e: unknown) => setTap({ quarter, sending: false, action: null, refusal: refusalOf(e, user.role) }))
  }
  const settle = (action: PendingActionDto) => setTap((t) => ({ ...t, action }))
  return { tap, request, settle, madeNow: (id: string) => made.current === id }
}

export function Briefing({
  quarter,
  state,
  chat,
  shown,
  showAll,
  onShowAll,
  summary,
  ref,
}: {
  quarter: string
  state: ReturnType<typeof useApi<BriefingDto>>
  chat: boolean
  /** The layout on screen: only its copy holds live rows and cards, as the agenda's (C1). */
  shown: boolean
  showAll: boolean
  onShowAll: (showAll: boolean) => void
  summary: ReturnType<typeof useSummaryTap>
  ref?: Ref<HTMLElement>
}) {
  const id = useId()
  const d = state.data?.quarterId === quarter ? state.data : undefined
  const heading = BRIEFING_TEXT.heading(d?.label ?? quarterLabel(quarter))
  const results = d ? (showAll ? d.results : d.results.slice(0, LIMIT)) : []
  const tap = summary.tap.quarter === d?.quarterId ? summary.tap : IDLE
  const card = tap.action
  const empty = !!d && !d.replaced && !d.results.length && !d.due.length && !d.summary && !d.kickoff && !d.moved.length && !d.reminders?.length && !card
  return (
    <section ref={ref} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={chat ? 'mb-1 font-sans text-xs font-semibold text-muted' : 'mb-2 font-serif text-xl font-semibold leading-tight text-ink'}>
        {heading}
      </h2>
      {/* Mounted empty first, so the line is heard once the briefing arrives. */}
      <div className="sr-only" aria-live="polite">
        {d && !d.replaced ? `${heading}: ${plural(d.results.length + d.due.length, 'item')}` : ''}
      </div>
      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : !d ? (
        <LoadingState label="Loading the briefing" className="py-3" />
      ) : d.replaced ? (
        <p className="text-sm text-ink-soft">{BRIEFING_TEXT.replaced}</p>
      ) : (
        <div className="space-y-4">
          {empty && <p className="text-sm text-ink-soft">{BRIEFING_TEXT.none}</p>}
          {d.kickoff && (
            <div className="space-y-1 text-sm leading-snug text-ink">
              <p className="font-semibold">{d.kickoff.text}</p>
              <Links links={d.kickoff.links} />
              <p className="text-ink-soft">{d.kickoff.rule}</p>
              <p>{d.kickoff.logged}</p>
              <Links links={d.kickoff.logLinks} />
            </div>
          )}
          {(['final', 'reached', 'unknown'] as const).map((why) => {
            const group = results.filter((r) => r.why === why)
            return (
              group.length > 0 && (
                <div key={why}>
                  <p className="text-xs font-semibold text-muted">{BRIEFING_TEXT[why]}</p>
                  <ul className="mt-1 space-y-2">
                    {group.map((r) => (
                      <li key={r.interventionId} className="border-l-3 border-line px-3 py-1 text-sm leading-snug">
                        <Link to={`/interventions/${r.interventionId}`} className="break-words font-semibold">
                          {r.typeLabel} on {r.teamName} ({r.interventionId})
                        </Link>
                        <p className="mt-0.5 text-ink">{resultLine(r)}</p>
                        <p className="mt-0.5 text-ink-soft">Next step: {r.nextStep}</p>
                        <Links links={r.links} />
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )
          })}
          {d.results.length > LIMIT && (
            <Button variant="ghost" size="sm" className="-mt-2 max-sm:h-11" onClick={() => onShowAll(!showAll)} aria-expanded={showAll}>
              {showAll ? 'Show fewer' : `Show ${d.results.length - LIMIT} more`}
              <ChevronDown className={showAll ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'} aria-hidden />
            </Button>
          )}
          {/* E4: what moved since the result just before the add, in team-name order with no counts (the card's guardrail); folded. */}
          {d.moved.length > 0 && (
            <div className="border-y border-line">
              <Collapsible title={MOVED_TEXT.heading(d.label)}>
                <ul className="space-y-2">
                  {d.moved.map((m) => (
                    <li key={m.interventionId} className="border-l-3 border-line px-3 py-1 text-sm leading-snug">
                      <Link to={`/interventions/${m.interventionId}#earlier-results`} className="break-words font-semibold">
                        {m.typeLabel} on {m.teamName} ({m.interventionId})
                      </Link>
                      <p className="mt-0.5 text-ink">{m.changes.join('; ')}</p>
                    </li>
                  ))}
                </ul>
              </Collapsible>
            </div>
          )}
          {d.due.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted">
                {BRIEFING_TEXT.due(d.label)} <span className="font-normal">{d.due.length}</span>
              </p>
              {/* A manager answers them here (Q15b); an HR business partner reads them, then goes to Check-ins. */}
              {d.answerInLoopy ? (
                shown && <InlineCheckIns ids={d.due.map((r) => r.id)} answerId={BRIEFING_ROWS} noteOf={(r) => onTime(r.lateIfNow)} />
              ) : (
                <>
                  <ul className="mt-1 space-y-1 text-sm leading-snug text-ink">
                    {d.due.map((r) => (
                      <li key={r.id}>
                        {r.intervention.typeLabel} on {r.intervention.teamName}, due {formatDate(r.dueDate)}: {onTime(r.lateIfNow)}
                      </li>
                    ))}
                  </ul>
                  <TextLink to="/check-ins" className={`mt-1 ${LINK_TARGET}`}>
                    Go to check-ins
                  </TextLink>
                </>
              )}
            </div>
          )}
          {/* G2: the add's reminders, a manager's only, in the same words for every team, each with its own page. */}
          {d.reminders?.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted">{BRIEFING_TEXT.reminders}</p>
              <ul className="mt-1 space-y-2">
                {d.reminders.map((r) => (
                  <li key={r.link.to} className="border-l-3 border-line px-3 py-1 text-sm leading-snug text-ink">
                    <p>{r.text}</p>
                    <TextLink to={r.link.to} className={LINK_TARGET}>
                      {r.link.text}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* G5: the request makes a card, so nothing is written before its Confirm; the card stays once the summary exists.
              One that ended with nothing written (cancelled, expired or failed) stays as it ended, and Request it comes back. */}
          {card && shown && <ProposalCard key={card.id} action={card} takeFocus={summary.madeNow(card.id)} onSettled={summary.settle} />}
          {!(card && LIVE.has(card.status)) &&
            d.summary && (
                <div>
                  <p id={`${id}-summary`} className="text-sm text-ink">
                    {d.summary.text}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Button variant="secondary" size="sm" className="max-sm:h-11 max-sm:w-full" onClick={() => summary.request(d.summary!.request)} disabled={tap.sending} aria-describedby={`${id}-summary ${id}-ai`}>
                      {tap.sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                      Request it
                    </Button>
                    <span id={`${id}-ai`} className="text-xs text-muted">
                      Drafts the wording with AI
                    </span>
                  </div>
                  {tap.refusal && <CardAlert refusal={tap.refusal} form={d.summary.link} title={d.summary.text} onRetry={() => summary.request(d.summary!.request)} />}
                </div>
              )}
          <span className="block text-xs text-muted">Synthetic data</span>
        </div>
      )}
    </section>
  )
}
