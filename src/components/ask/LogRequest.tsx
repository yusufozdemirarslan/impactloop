import { useEffect, useId, useRef, useState } from 'react'
import { AlertCircle, Info, Loader2 } from 'lucide-react'
import type { LogFormState, LogRequestDto, PendingActionDto } from '../../types'
import { api, ApiError } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { NOT_STORED_NOTE } from '../../../shared/actions'
import { Button, moveFocus, TextLink } from '../ui/primitives'
import { InlineCheckIns } from './CheckInRows'
import { ProposalCard } from './ProposalCard'

// Logging by telling Loopy (B1, F15, N1, B2). The sentence goes to POST /api/ask/log-request, which fixed rules read or,
// failing them, the no-store AI fill (FR-02), and comes back as a card that only its Save writes (one per intervention
// when it names several), a pick between the readings of an unclear start date, or why no card was made, with the Log
// form one tap away. A local turn: nothing of it is stored, and it goes with the conversation on screen.

/** What the server said to a sentence or a date pick; a refusal of either keeps the Log form to go on in. */
export type LogReply = LogRequestDto | { kind: 'refused'; title?: string; error: string; form: string; formState?: LogFormState; note?: string; interventionId?: string }

/** The shortest description the fill takes (the server's rule, which the Log form's Fill the form checks too). */
export const DESCRIBE_MIN = 10

export async function requestLog(body: { text: string } | { pick: string; startDate: string }): Promise<LogReply> {
  try {
    return await api<LogRequestDto>('/ask/log-request', { body })
  } catch (e) {
    const b: Record<string, unknown> = e instanceof ApiError ? e.body : {}
    return {
      kind: 'refused',
      error: e instanceof ApiError ? e.message : 'The server could not be reached. Check your connection and try again.',
      form: typeof b.form === 'string' ? b.form : '/log',
      formState: b.formState && typeof b.formState === 'object' ? (b.formState as LogFormState) : undefined,
      note: typeof b.note === 'string' ? b.note : undefined,
      interventionId: typeof b.interventionId === 'string' ? b.interventionId : undefined,
    }
  }
}

const LINK_TARGET = 'max-sm:block max-sm:py-3'

/** Why no card was made, in the server's words, and where to go on: the Log form with what was understood, or the entry a duplicate repeats. */
function Refusal({ reply }: { reply: Extract<LogReply, { kind: 'refused' }> }) {
  return (
    <div role="alert" className="flex items-start gap-2 border-l-3 border-danger bg-canvas px-3 py-2.5 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {/* B2: one of several interventions, named as its card would be. */}
        {reply.title && <p className="font-semibold">{reply.title}</p>}
        <p className="break-words">{reply.error}</p>
        <div className="mt-1 flex flex-wrap gap-x-6">
          {reply.interventionId && (
            <TextLink to={`/interventions/${reply.interventionId}`} className={LINK_TARGET}>
              Open {reply.interventionId}
            </TextLink>
          )}
          <TextLink to={reply.form} state={reply.formState} className={LINK_TARGET}>
            {/* N1: a typed check-in's refusal goes to the Check-ins page, which is no form. */}
            {reply.form.startsWith('/check-ins') ? 'Go to check-ins' : 'Edit in the form'}
          </TextLink>
        </div>
      </div>
    </div>
  )
}

/**
 * Loopy's side of a logging turn. A date picked here makes the card in its place; "Same for another team" adds cards under
 * it. A typed check-in (N1) opens only its row, live, whose answers make cards kept under `rowsAt` (the turn's own place).
 */
export function LogReplyView({ reply: first, rowsAt, starter = false }: { reply: LogReply; rowsAt: number; starter?: boolean }) {
  const id = useId()
  const [reply, setReply] = useState(first)
  const [failed, setFailed] = useState<Extract<LogReply, { kind: 'refused' }> | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  // A card made by the reader's own tap takes focus, since the tapped control has gone (F18); one in a reply does not.
  const [tapped, setTapped] = useState(false)
  const [more, setMore] = useState<PendingActionDto[]>([])
  const alertBox = useRef<HTMLDivElement>(null)
  const items = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (failed) moveFocus(alertBox.current?.querySelector<HTMLElement>('[role="alert"]'))
  }, [failed])
  // A tapped date that made only refusals (B2) gives focus to the first, as a card would take it.
  useEffect(() => {
    if (tapped && reply.kind === 'cards' && !reply.items.some((i) => i.kind === 'card')) moveFocus(items.current?.querySelector<HTMLElement>('[role="alert"]'))
  }, [reply])
  const add = (made: PendingActionDto) => setMore((m) => [...m, made])
  const firstCard = reply.kind === 'cards' ? reply.items.findIndex((i) => i.kind === 'card') : -1
  // N1: a sentence fixed rules read whole made no model call. A starter's tap described nothing, so it is told only that (X5).
  const note = [reply.kind !== 'refused' && reply.readBy === 'rules' && 'Read by fixed rules, with no AI.', (starter ? reply.note?.replace(NOT_STORED_NOTE, '') : reply.note)?.trim()].filter(Boolean).join(' ')

  const pick = async (startDate: string) => {
    if (reply.kind !== 'clarify' || picking) return
    setPicking(startDate)
    setFailed(null)
    const next = await requestLog({ pick: reply.pick, startDate })
    setPicking(null)
    if (next.kind === 'refused') return setFailed(next)
    setTapped(true)
    setReply(next)
  }

  return (
    <div className="space-y-4">
      {reply.note && note && (
        <p className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <span>{note}</span>
        </p>
      )}
      {reply.kind === 'clarify' && (
        <div role="group" aria-labelledby={`${id}-question`} className="border-l-3 border-brand bg-brand-tint px-5 py-4 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3">
          <p className="text-xs font-semibold text-muted">One question first</p>
          <p id={`${id}-question`} className="mt-1 font-serif text-xl font-semibold leading-snug text-ink @max-[40rem]/ask:text-lg">
            {reply.question}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {reply.choices.map((c) => (
              <Button key={c.startDate} variant="secondary" size="sm" className="max-sm:h-11 max-sm:w-full" onClick={() => void pick(c.startDate)} disabled={picking !== null && picking !== c.startDate} aria-busy={picking === c.startDate || undefined}>
                {picking === c.startDate && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {c.label}
              </Button>
            ))}
          </div>
          {failed && (
            <div ref={alertBox} className="mt-3">
              <Refusal reply={failed} />
            </div>
          )}
        </div>
      )}
      {reply.kind === 'refused' && <Refusal reply={reply} />}
      {/* N1: a manager answers the row here with FR-03's three equal answers (Q15b); otherwise the Check-ins page, where
          the row is marked. Nothing is recorded until a tapped answer's card is confirmed. */}
      {reply.kind === 'checkin' &&
        (reply.row && reply.answerInLoopy ? (
          <InlineCheckIns ids={[reply.row.id]} answerId={rowsAt} />
        ) : (
          <div className="text-sm text-ink">
            <p>{reply.row ? `Check-in due ${formatDate(reply.row.dueDate)} for ${reply.row.intervention.typeLabel} on ${reply.row.intervention.teamName}` : reply.text}</p>
            <TextLink to={reply.link} className={LINK_TARGET}>
              {reply.row ? 'Open its row' : 'Go to check-ins'}
            </TextLink>
          </div>
        ))}
      {/* A3: the entry's open check-ins, each one a sentence gave an answer holding its own card to confirm or cancel (never
          all at once, FR-03); the rest blank with the three answers. */}
      {reply.kind === 'checkins' && (
        <>
          <p className="max-w-xl text-pretty text-sm leading-snug text-ink">{reply.text}</p>
          <InlineCheckIns ids={reply.ids} answerId={rowsAt} placed={reply.placed} />
        </>
      )}
      {reply.kind === 'card' && <ProposalCard action={reply.action} takeFocus={tapped} onMore={add} datePhrase={reply.datePhrase} />}
      {/* B2: a card or a refusal for each intervention, each card saved, cancelled and receipted on its own; a tapped date's
          first card takes focus. */}
      {reply.kind === 'cards' && (
        <div ref={items} className="space-y-4">
          {reply.items.map((it, i) =>
            it.kind === 'card' ? <ProposalCard key={it.action.id} action={it.action} takeFocus={tapped && i === firstCard} onMore={add} datePhrase={reply.datePhrase} /> : <Refusal key={i} reply={it} />,
          )}
        </div>
      )}
      {more.map((a) => (
        <ProposalCard key={a.id} action={a} takeFocus onMore={add} />
      ))}
    </div>
  )
}
