import { Fragment, useEffect, useId, useRef, useState, type Ref } from 'react'
import { AlertCircle, CheckCircle2, Loader2, PauseCircle } from 'lucide-react'
import type { ActionPreview, ActionStatus, AnswerProposal, FieldSource, PendingActionDto } from '../../types'
import { api, ApiError, dataChanged, useApi } from '../../lib/api'
import { joinWords } from '../../lib/format'
import { track } from '../../lib/metrics'
import { ACTION_KINDS, ACTIONS_PAUSED, CANCEL_REASON_LABELS, CANCEL_REASONS, type ActionKindId, type CancelReason } from '../../../shared/actions'
import { usePageHandlers } from '../../lib/pageBridge'
import { refusalOf, type Refusal } from '../../lib/refusals'
import { useAuth } from '../layout/AuthContext'
import { Button, cx, KeyValue, moveFocus, TextLink } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'
import { useAskWidget } from './AskWidget'
import { LogReceipt, SameForAnotherTeam, type LogSaved } from './LogReceipt'
import { SummaryCompare } from './SummaryCompare'

// A change Loopy offers (F2, contract section A): only Confirm saves it, on the server, and the card shows what the
// server says. Self-contained, as RateFlag is, so a memoized answer never needs to hear about it (F18 for its keyboard
// and screen reader rules).

const FRAME_BOX = 'border-l-3 px-5 py-4 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3'
/** A card to decide is Gallup's callout; a settled one drops the tint: the teal rule once saved, slate once nothing changed (7b). */
const frame = (status: ActionStatus) => cx(FRAME_BOX, status === 'pending' ? 'border-brand bg-brand-tint' : status === 'done' ? 'border-brand bg-canvas' : 'border-subtle bg-canvas')
/** Phones get 44 px, full-width targets (F18); elsewhere the size="sm" buttons' 32 px is enough. */
const TARGET = 'max-sm:h-11 max-sm:w-full'
/** A standalone text link's 44 px on a phone, in a card or anywhere in Loopy's window. */
export const LINK_TARGET = 'max-sm:block max-sm:py-3'

/** What a card says once it can no longer be decided; every other status reads as expired. */
const ENDED: Partial<Record<ActionStatus, string>> = {
  done: 'Done.',
  cancelled: 'Cancelled. Nothing changed.',
  undone: 'Undone.',
  failed: 'This change was not saved.',
  unknown: 'This change may have saved. Open the record to check.',
  reset: 'Reset demo data removed this change.',
}
const endedText = (status: ActionStatus, message: string | null) => message ?? ENDED[status] ?? 'This card expired.'

type Act = 'confirm' | 'cancel' | 'undo'
interface ActionReply extends Partial<LogSaved> {
  action: PendingActionDto
  message?: string | null
  /** G3's receipt: the option an "Other" entry was categorized as. */
  category?: string
  /** G4's receipt: the leadership summary a request made. */
  summary?: number
  /** G7's receipt: the entry a new menu option came from, to file under it with G3's own card. */
  categorize?: { interventionId: string; category: string }
}

export function CardAlert({
  refusal,
  form,
  formState,
  entry,
  onRetry,
  onAgain,
  title,
  ref,
}: {
  refusal: Refusal
  form: string | null
  /** The form's fields the address must not hold (F9), as on the card's Edit in the form. */
  formState?: ActionPreview['formState']
  /** The entry a saved log card made, which a refused removal opens when the refusal names none. */
  entry?: string
  onRetry?: () => void
  onAgain?: () => void
  title: string
  ref?: Ref<HTMLDivElement>
}) {
  const { message, step } = refusal
  // An entry named by the refusal (a duplicate, one the removal rules keep) is where to go, never the form (F19).
  const record = refusal.record ?? entry
  const link = step.action === 'open' && (record ? `/interventions/${record}` : form)
  const again = step.action === 'again' && onAgain
  const retry = step.action === 'retry' && onRetry
  // "Try again." is said by the Try again button; with no button, as a card with nothing to go back to, a new card is the step.
  const sentence = step.text !== 'Try again.' ? step.text : retry ? null : 'Ask again to get a new one.'
  return (
    <div ref={ref} role="alert" className="mt-3 flex items-start gap-2 border-l-3 border-danger bg-canvas px-3 py-2.5 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p>{message}</p>
        {link ? (
          <TextLink to={link} state={record ? undefined : formState} className={LINK_TARGET}>
            {record ? `Open ${record}` : step.text}
          </TextLink>
        ) : again ? null : (
          sentence && <p className="mt-1">{sentence}</p>
        )}
        {retry && (
          <Button variant="secondary" size="sm" className={`mt-2 ${TARGET}`} onClick={onRetry} aria-label={`Try again: ${title}`}>
            Try again
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * I3: where a field on a card made from the asker's words came from, as code set it. Menu options' and the form's defaults
 * say so in their own value ("(menu default)", "(default)"), and the rules make every date and duplicate, so those carry
 * no second tag.
 */
const SOURCE_TAG: Partial<Record<FieldSource, string>> = { text: 'from your words', reading: 'Loopy’s reading', pick: 'your choice', set: 'from the group you named' }
/** The fields a person should look at before saving: Loopy's reading, and a group's teams, which code listed (I3, B4). */
const TO_CHECK = new Set<FieldSource>(['reading', 'set'])

function Rows({ rows, datePhrase, paragraphs = false }: { rows: ActionPreview['rows']; datePhrase?: string; paragraphs?: boolean }) {
  // A new record (a log, B1) has nothing to change from: each row says its value alone.
  const fresh = rows.every((r) => r.before === null)
  // B5: a card for several teams has one rules row per team, each its earliest verdict date, the reason it has none, or
  // the entry it already runs; a card for one team has the single "Earliest verdict date" row.
  const ruled = rows.filter((r) => r.source === 'rules')
  const byTeam = ruled.length > 1 ? ruled : []
  const check = rows.filter((r) => r.source && TO_CHECK.has(r.source)).map((r) => r.label)
  /** A row's tag, after its value, or on a line of its own under a list. */
  const tag = (r: ActionPreview['rows'][number], own = false) => {
    const words = r.source && SOURCE_TAG[r.source]
    if (!words) return null
    // The words the start date was read from come with this reply only, never with a stored card (FR-02).
    const said = r.label === 'Start date' && r.source === 'text' && datePhrase ? `: “${datePhrase}”` : ''
    return (
      <span className={cx('text-xs text-muted', own && 'block')}>
        {!own && <span aria-hidden> · </span>}
        <span className="sr-only">, </span>
        {words}
        {said}
      </span>
    )
  }
  return (
    <>
      {check.length > 0 && (
        <p className="mt-2 text-sm text-ink">
          <span className="font-semibold">Check:</span> {joinWords(check)}.
        </p>
      )}
      <dl className="mt-2 space-y-1">
        {rows
          .filter((r) => !byTeam.includes(r))
          .map((r) => (
            <KeyValue key={r.label} label={r.label}>
              {fresh ? (
                <>
                  {/* B4: a card for several teams lists them one to a line, so each can be checked before Save. */}
                  {r.label === 'Teams' && r.after ? (
                    <>
                      <ul>
                        {r.after.split('; ').map((t) => (
                          <li key={t} className="wrap-anywhere">
                            {t}
                          </li>
                        ))}
                      </ul>
                      {tag(r, true)}
                    </>
                  ) : (
                    <>
                      <span className="wrap-anywhere">{r.after}</span>
                      {tag(r)}
                    </>
                  )}
                </>
              ) : paragraphs ? (
                // G4: a summary's wording, a paragraph before and after, one under the other.
                <>
                  <span className="block text-pretty text-ink-soft">{r.before}</span>
                  <span className="mt-1 block text-pretty">
                    <span aria-hidden>→ </span>
                    <span className="sr-only">changes to </span>
                    <span className="font-semibold">{r.after}</span>
                  </span>
                </>
              ) : r.before === r.after ? (
                // A value the change leaves as it is, shown for context (X8).
                <span className="wrap-anywhere">{r.after}</span>
              ) : (
                <>
                  {r.before ?? 'Not set'}
                  <span aria-hidden> → </span>
                  <span className="sr-only"> changes to </span>
                  <span className="font-semibold">{r.after ?? 'Not set'}</span>
                </>
              )}
            </KeyValue>
          ))}
      </dl>
      {byTeam.length > 0 && (
        <>
          <p className="mt-3 text-xs font-semibold text-muted">Earliest verdict date by team</p>
          <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm text-ink">
            {byTeam.map((r) => (
              <Fragment key={r.label}>
                <dt className="font-semibold">{r.label}</dt>
                <dd className="min-w-0 break-words">
                  {r.after}
                  {r.entry && (
                    <div>
                      <TextLink to={`/interventions/${r.entry}`} className={LINK_TARGET}>
                        Open {r.entry}
                      </TextLink>
                    </div>
                  )}
                </dd>
              </Fragment>
            ))}
          </dl>
        </>
      )}
    </>
  )
}

function Ended({ status, message, ref }: { status: ActionStatus; message: string | null; ref?: Ref<HTMLParagraphElement> }) {
  return (
    <p ref={ref} className="mt-2 flex max-w-xl items-start gap-1.5 text-pretty text-sm text-ink">
      {status === 'done' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-strong" aria-hidden />}
      <span className="min-w-0">{endedText(status, message)}</span>
    </p>
  )
}

/**
 * What a card learned on screen, by its id: its first-seen deadline and its receipt. The agenda's and the briefing's cards
 * are drawn only in the layout that shows, so a compact-expanded switch mounts the same card again; it starts from these,
 * never a fresh five minutes or a lost receipt (client-5).
 */
const seenCards = new Map<string, { deadline: number; message: string | null; saved: LogSaved | null; requested: number | null; cancelledHere: boolean }>()

/**
 * A live card. `takeFocus`: the reader's own tap made it and took the tapped control away, so focus comes to it; a card
 * arriving in an answer never takes focus, since the reader may be typing. `onDismiss` goes back to whatever the card
 * replaced (A1's three answers): `keep` after a cancel or undo, when a reload may still be on its way, and not from the
 * Choose again button once it has ended; `said`: the receipt the row shows after an Undo or a Cancel (X9). `onSettled`
 * hears every status the card moves to, so a later mount starts from it.
 * `onMore` hears a new card that B1's "Same for another team" made from a saved log card. `datePhrase`: the asker's words
 * a log card's start date was read from (I3), which come with the reply only.
 */
export function ProposalCard({
  action: initial,
  takeFocus = false,
  onDismiss,
  onSettled,
  onMore,
  datePhrase,
}: {
  action: PendingActionDto
  takeFocus?: boolean
  onDismiss?: (keep: boolean, said?: string) => void
  onSettled?: (action: PendingActionDto) => void
  onMore?: (made: PendingActionDto) => void
  datePhrase?: string
}) {
  const { user, meta } = useAuth()
  // I5: while reviewers pause Loopy's actions, a card on screen cannot be saved (the server refuses its Confirm either
  // way); Cancel and Edit in the form stay.
  const paused = meta.modes.pauseActions
  const id = useId()
  const [seen] = useState(() => seenCards.get(initial.id))
  const [action, setAction] = useState(initial)
  const [message, setMessage] = useState<string | null>(seen?.message ?? null)
  // A log card's receipt: the route's reply, which Confirm passes on (B1).
  const [saved, setSaved] = useState<LogSaved | null>(seen?.saved ?? null)
  // G4: the summary a request card made, set beside the approved one before it.
  const [requested, setRequested] = useState<number | null>(seen?.requested ?? null)
  // Only a role that reads the asker's drafts (a role switch leaves a card on screen).
  const compareWith = user.role === 'hrbp' ? (action.preview.summary ?? requested) : null
  // G7: once a menu option is added from a waiting "Other" entry, G3's card files the entry under it, on its own Confirm.
  const [categorize, setCategorize] = useState<ActionReply['categorize'] | null>(null)
  const [filed, setFiled] = useState<PendingActionDto | null>(null)
  const [fileRefusal, setFileRefusal] = useState<Refusal | null>(null)
  // A second click while the card is being made is ignored, so one card is made (client-4).
  const filing = useRef(false)
  const fileUnder = async () => {
    if (filing.current) return
    filing.current = true
    setFileRefusal(null)
    try {
      setFiled((await api<{ action: PendingActionDto }>('/ask/actions', { body: { kind: 'categorize', input: categorize } })).action)
    } catch (e) {
      setFileRefusal(refusalOf(e, user.role))
    } finally {
      filing.current = false
    }
  }
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [sending, setSending] = useState<Act | null>(null)
  const [announced, setAnnounced] = useState('')
  // The request running, so a second tap or click is ignored instead of sent again (UX-12).
  const running = useRef<Act | null>(null)
  const lastAct = useRef<Act>('confirm')
  const group = useRef<HTMLDivElement>(null)
  const alertBox = useRef<HTMLDivElement>(null)
  const ending = useRef<HTMLParagraphElement>(null)
  // H3: a log's Remove this log first asks, naming every entry; Keep it (or Escape) goes back to the button.
  const [asking, setAsking] = useState(false)
  const removeButton = useRef<HTMLButtonElement>(null)
  const removeConfirm = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'alert' | 'end' | 'confirm' | 'remove' | null>(null)
  // I6: a card cancelled here (never one reopened) asks, once and optionally, what was wrong; only the fixed reason is sent.
  const [cancelledHere, setCancelledHere] = useState(seen?.cancelledHere ?? false)
  const [reason, setReason] = useState<CancelReason | null>(null)
  // I6: "Tell reviewers" on that card, its own labelled choice; the server's sentence once sent, or why it was not.
  const [told, setTold] = useState<{ sent: boolean; text: string } | null>(null)
  const telling = useRef(false)
  const kind =(ACTION_KINDS as readonly string[]).includes(action.kind) ? (action.kind as ActionKindId) : null
  const { title, question, rows, notes, form, formState } = action.preview
  // A log card names its Save, and its Undo is the same-day removal (B1, H3).
  const log = action.kind === 'log'
  // H2: a correction's Undo puts the earlier values back.
  const undoLabel = log ? 'Remove this log' : action.kind === 'correct' ? 'Change it back' : 'Undo'
  // H2, H4: Confirm is named as the entry's page names the same act.
  const confirmLabel = action.kind === 'correct' ? 'Save correction' : action.kind === 'stop.undo' ? 'Undo the stop' : action.kind === 'summary.wording' ? 'Save wording' : action.kind === 'menu.add' ? 'Add to menu' : 'Confirm'
  /** The entries a saved log card's removal takes back. */
  const removing = (saved?.created ?? []).map((c) => c.id).sort()
  // B3: a log card's Put these in the form fills the Log form open beside the compact window (from 1024 px) through the page
  // bridge (F10), only on this tap; the window docks so it hides none of the fields, focus stays here and the form's own Save writes.
  const widget = useAskWidget()
  const { fillLog } = usePageHandlers()
  const fillTo = log && form && widget?.beside ? fillLog : undefined
  const fillForm = () => {
    const filled = fillTo?.({ form: form!, state: formState })
    if (!filled) return
    if (filled.length) widget?.dockBeside()
    setAnnounced(filled.length ? `Filled ${joinWords(filled)} in the Log form.` : 'Nothing could be filled in the Log form.')
    if (kind) track({ event: 'action_edited', kind })
  }

  useEffect(() => {
    // Once, as the card first arrives: drawn again in the other layout, it was announced already.
    // The card's own first button names the step: a log's Save, a correction's Save correction (X10).
    if (initial.status === 'pending' && !seen) setAnnounced(`Card ready: ${question} ${title}. ${log ? 'Save' : confirmLabel} or cancel it.`)
    if (takeFocus) moveFocus(group.current)
  }, [])

  useEffect(() => {
    const to = focusNext.current
    focusNext.current = null
    moveFocus(to === 'alert' ? alertBox.current : to === 'end' ? ending.current : to === 'confirm' ? removeConfirm.current : to === 'remove' ? removeButton.current : null)
  }, [action.status, refusal, asking])
  const ask = (open: boolean) => {
    setAsking(open)
    focusNext.current = open ? 'confirm' : 'remove'
  }

  // Shown as expired when its time is up; the server refuses a late Confirm either way. Timed from the server's own
  // two stamps, so a browser clock that is wrong cannot expire a card early.
  const [deadline] = useState(() => seen?.deadline ?? Date.now() + Math.max(0, Date.parse(initial.expiresAt) - Date.parse(initial.createdAt)))
  useEffect(() => {
    seenCards.set(initial.id, { deadline, message, saved, requested, cancelledHere })
  }, [deadline, message, saved, requested, cancelledHere])
  useEffect(() => {
    if (action.status !== 'pending') return
    const timer = window.setTimeout(() => {
      if (running.current) return
      const expired: PendingActionDto = { ...action, status: 'expired' }
      setAction(expired)
      onSettled?.(expired)
      setAnnounced('This card expired.')
    }, Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [action.status, deadline])

  const fail = (what: Act, e: unknown) => {
    const body: Record<string, unknown> = e instanceof ApiError ? e.body : {}
    let found = refusalOf(e, user.role)
    // An Undo that failed left its receipt as it was, so the same request can go again, where a Confirm needs a new card.
    if (what === 'undo' && body.code === 'ACTION_FAILED') found = { ...found, step: { ...found.step, action: 'retry' } }
    let next = action
    if (body.code === 'ACTION_ALREADY_DECIDED' && body.outcome) {
      const outcome = body.outcome as { status: ActionStatus; message: string | null }
      next = { ...action, status: outcome.status, canUndo: false }
      setMessage(outcome.message)
    } else if (what !== 'undo' && found.step.ended) {
      const fresh = body.fresh as ActionPreview['rows'] | undefined
      next = { ...action, status: found.step.ended, preview: fresh ? { ...action.preview, rows: fresh } : action.preview }
    } else if (what === 'undo' && body.code === 'ACTION_UNKNOWN') {
      next = { ...action, status: 'unknown', canUndo: false }
    } else if (what === 'undo' && body.code === 'ACTION_RESET') {
      // The change is gone with the reset: the card says so in place of its receipt, and nothing is left to act on.
      next = { ...action, status: 'reset', canUndo: false }
      setMessage(null)
      setSaved(null)
    } else if (what === 'undo' && (body.code === 'ACTION_EXPIRED' || body.code === 'ACTION_UNDO_CLOSED')) {
      // A quarter add closed Loopy's Undo: the same one would be refused again.
      next = { ...action, canUndo: false }
    }
    if (next !== action) {
      setAction(next)
      onSettled?.(next)
    }
    focusNext.current = body.code === 'ACTION_RESET' ? 'end' : 'alert'
    if (body.code !== 'ACTION_RESET') setRefusal(found)
    // The record moved, or may have: rows and pages follow it.
    if (e instanceof ApiError && (e.status === 409 || e.status === 410 || body.code === 'ACTION_UNKNOWN')) dataChanged()
  }

  const run = async (what: Act) => {
    if (running.current) return
    running.current = what
    lastAct.current = what
    setSending(what)
    setRefusal(null)
    try {
      const res = await api<ActionReply>(`/ask/actions/${action.id}/${what}`, { body: {} })
      if (what !== 'cancel') dataChanged()
      else setCancelledHere(true)
      onSettled?.(res.action)
      if (what !== 'confirm' && onDismiss) return onDismiss(true, what === 'undo' ? (res.message ?? ENDED.undone) : ENDED.cancelled)
      setAction(res.action)
      // Menu's own saved line for a categorized entry (G3).
      setMessage(res.message ?? (what === 'confirm' && res.category ? `Categorized as ${res.category}.` : null))
      if (what === 'confirm' && res.created) setSaved({ created: res.created, reason: res.reason ?? null })
      if (what === 'confirm' && res.summary) setRequested(res.summary)
      if (what === 'confirm' && res.categorize) setCategorize(res.categorize)
      focusNext.current = 'end'
    } catch (e) {
      fail(what, e)
    } finally {
      running.current = null
      setSending(null)
      if (what === 'undo') setAsking(false)
    }
  }

  const tell = async () => {
    if (telling.current) return
    telling.current = true
    setTold(null)
    try {
      const res = await api<{ message: string }>(`/ask/actions/${action.id}/tell`, { body: {} })
      // The button goes with the sentence, so focus goes back to the card's closing line, as a reason chip's does.
      moveFocus(ending.current)
      setTold({ sent: true, text: res.message })
    } catch (e) {
      setTold({ sent: false, text: e instanceof ApiError ? e.message : 'The server could not be reached. Try again.' })
    } finally {
      telling.current = false
    }
  }

  const spin = (what: Act) => sending === what && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
  const pending = action.status === 'pending'
  const decided = action.status !== 'pending' && action.status !== 'done'
  return (
    <div
      ref={group}
      role="group"
      aria-labelledby={`${id}-question`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !pending || e.nativeEvent.isComposing) return
        // The card's own, so the widget stays open.
        e.preventDefault()
        void run('cancel')
      }}
      className={frame(action.status)}
    >
      <p className="sr-only" aria-live="polite">
        {announced}
      </p>
      {/* Once decided, the question still names the group but no longer shows, so a saved card does not read as open (ask-10, D193). */}
      <p id={`${id}-question`} className={pending ? 'text-sm font-semibold text-ink' : 'sr-only'}>
        {question}
      </p>
      <p className={cx('break-words', pending ? 'mt-0.5 text-xs text-muted' : 'text-sm font-semibold text-ink')}>{title}</p>
      {(pending || (decided && action.status === 'failed')) && <Rows rows={rows} datePhrase={datePhrase} paragraphs={action.kind === 'summary.wording'} />}
      {pending && notes.length > 0 && (
        <ul className="mt-2 space-y-1 text-pretty text-sm text-ink-soft">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {!pending && (action.status === 'done' && saved ? <LogReceipt ref={ending} action={action} saved={saved} /> : <Ended ref={ending} status={action.status} message={message} />)}
      {action.status === 'cancelled' && cancelledHere && kind && (
        <div role="group" aria-labelledby={`${id}-why`} className="mt-2">
          <p id={`${id}-why`} className="text-xs font-semibold text-muted">
            What was wrong? (optional)
          </p>
          {reason ? (
            <p role="status" className="mt-1 text-sm text-ink-soft">
              Noted: {CANCEL_REASON_LABELS[reason]}. Reviewers see only a count.
            </p>
          ) : (
            <div className="mt-1 flex flex-wrap gap-2">
              {CANCEL_REASONS.map((r) => (
                <Button
                  key={r}
                  variant="secondary"
                  size="sm"
                  className={TARGET}
                  aria-label={`${CANCEL_REASON_LABELS[r]} was wrong: ${title}`}
                  onClick={() => {
                    // The tapped chip goes with the row, so focus goes back to the card's closing line.
                    moveFocus(ending.current)
                    setReason(r)
                    track({ event: 'action_cancel_reason', kind, reason: r })
                  }}
                >
                  {CANCEL_REASON_LABELS[r]}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      {/* I6: sending the card to reviewers is its own choice, never a side effect of a reason; a check-in is counted, never listed (I4). */}
      {action.status === 'cancelled' && cancelledHere && kind && kind !== 'check-in.record' && (
        <div className="mt-3">
          {told?.sent ? (
            <p role="status" className="text-sm text-ink-soft">
              {told.text}
            </p>
          ) : (
            <>
              <Button variant="secondary" size="sm" className={TARGET} onClick={() => void tell()} aria-label={`Tell reviewers: ${title}`} aria-describedby={`${id}-tell`}>
                Tell reviewers
              </Button>
              <p id={`${id}-tell`} className="mt-1 max-w-md text-xs text-muted">
                Sends this card to the reviewers’ list and notifies them.
              </p>
              {told && (
                <p role="alert" className="mt-2 flex items-start gap-2 border-l-3 border-danger px-3 py-2 text-sm text-danger">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {told.text}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {/* G5: the requested draft waits on the Leadership summary page, where its editing and approval stay. */}
      {action.kind === 'summary.request' && action.status === 'done' && form && (
        // The draft this card made, never the newest the list holds (client-3).
        <TextLink to={form} state={requested !== null ? { summary: requested } : undefined} className={LINK_TARGET}>
          Open the draft
        </TextLink>
      )}
      {refusal && <CardAlert ref={alertBox} refusal={refusal} form={form} formState={formState} entry={saved?.created[0]?.id} title={title} onRetry={() => void run(lastAct.current)} onAgain={onDismiss && (() => onDismiss(false))} />}
      {pending && paused && (
        <p id={`${id}-paused`} className="mt-3 flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
          <PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          {ACTIONS_PAUSED}
        </p>
      )}
      {pending && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {/* A log's Save names what it saves (B1), wrapping where the window is narrow. */}
          <Button
            size="sm"
            className={log ? `${TARGET} h-auto! min-h-8 py-1.5 whitespace-normal! max-sm:min-h-11` : TARGET}
            onClick={() => void run('confirm')}
            disabled={paused}
            aria-describedby={paused ? `${id}-paused` : undefined}
            aria-label={log ? undefined : `${confirmLabel}: ${title}`}
          >
            {spin('confirm')}
            {log ? `Save: ${title}` : confirmLabel}
          </Button>
          <Button variant="secondary" size="sm" className={TARGET} onClick={() => void run('cancel')} aria-label={`Cancel: ${title}`}>
            {spin('cancel')}
            Cancel
          </Button>
          {fillTo && (
            <Button variant="secondary" size="sm" className={TARGET} onClick={fillForm} aria-label={`Put these in the form: ${title}`}>
              Put these in the form
            </Button>
          )}
          {form && (
            // F9: what the address must not hold (start, owner, interval, an "Other" name) goes in router state.
            <TextLink to={form} state={formState} className={LINK_TARGET} onClick={() => kind && track({ event: 'action_edited', kind })}>
              Edit in the form
            </TextLink>
          )}
        </div>
      )}
      {action.status === 'done' && action.canUndo && asking && (
        // H3: one confirmation names every entry, as the Log page's LoggedPanel asks.
        <div
          role="group"
          aria-labelledby={`${id}-remove`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing || sending) return
            // The confirmation's own, so the widget stays open.
            e.preventDefault()
            ask(false)
          }}
          className="mt-3 border-l-3 border-caution bg-caution-tint px-4 py-3 motion-drop"
        >
          <p id={`${id}-remove`} className="break-words text-sm font-semibold text-ink">
            Remove {joinWords(removing)}, {title}?
          </p>
          <p id={`${id}-means`} className="mt-1 text-pretty text-sm text-ink">
            {removing.length > 1 ? 'They leave' : 'It leaves'} every list and result, and a record of the removal is kept. Removal is open until the next quarter is added.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button ref={removeConfirm} size="sm" className={TARGET} onClick={() => void run('undo')} aria-describedby={`${id}-means`}>
              {spin('undo')}
              {removing.length > 1 ? `Remove ${removing.length} logs` : `Remove ${removing[0]}`}
            </Button>
            <Button variant="secondary" size="sm" className={TARGET} onClick={() => ask(false)} disabled={sending === 'undo'}>
              Keep it
            </Button>
          </div>
        </div>
      )}
      {action.status === 'done' && action.canUndo && !asking && (
        // Framed, as the card's other buttons are: a ghost on the settled card's white reads as loose text (7b).
        <Button ref={removeButton} variant="secondary" size="sm" className={`mt-2 ${TARGET}`} onClick={() => (removing.length ? ask(true) : void run('undo'))} aria-label={`${undoLabel}: ${title}`}>
          {spin('undo')}
          {undoLabel}
        </Button>
      )}
      {log && onMore && (action.status === 'done' || action.status === 'undone') && <SameForAnotherTeam action={action} onMore={onMore} />}
      {/* I5: while reviewers pause Loopy's actions, another answer would be refused too; the alert links the page instead. */}
      {decided && onDismiss && !paused && (
        <Button variant="secondary" size="sm" className={`mt-3 ${TARGET}`} onClick={() => onDismiss(false)} aria-label={`Choose an answer again: ${title}`}>
          Choose an answer again
        </Button>
      )}
      {action.status === 'done' && categorize && !filed && (
        <Button variant="secondary" size="sm" className={`mt-3 ${TARGET}`} onClick={() => void fileUnder()}>
          Categorize {categorize.interventionId}
        </Button>
      )}
      {fileRefusal && categorize && <CardAlert refusal={fileRefusal} form="/menu" title={`Categorize ${categorize.interventionId}`} onRetry={() => void fileUnder()} />}
      {filed && (
        <div className="mt-3">
          <ProposalCard key={filed.id} action={filed} takeFocus />
        </div>
      )}
      {/* G4: last, after the card's own buttons: the draft beside the last approved summary for the same units, a wording card's while it is open or saved, a request's once made. */}
      {(pending || action.status === 'done') && compareWith !== null && <SummaryCompare id={compareWith} />}
    </div>
  )
}

/** A card opened with its conversation: inert (F18), a line saying how it ended. */
function InertCard({ preview, outcome }: { preview: ActionPreview; outcome: { status: ActionStatus; message: string | null } }) {
  const id = useId()
  // Whatever was still open reads as expired: the reader left it, and only a new card can act.
  const status = ENDED[outcome.status] ? outcome.status : 'expired'
  return (
    <div role="group" aria-labelledby={`${id}-question`} className={frame(status)}>
      {/* Settled, as a decided ProposalCard: the question names the group, the title shows (ask-10, D193). */}
      <p id={`${id}-question`} className="sr-only">
        {preview.question}
      </p>
      <p className="break-words text-sm font-semibold text-ink">{preview.title}</p>
      <Ended status={status} message={status === outcome.status ? outcome.message : null} />
    </div>
  )
}

/** The card a stored answer carries: live while its answer is on screen, inert once its conversation is reopened. */
export function AnswerCard({ proposal }: { proposal: AnswerProposal }) {
  const [inert] = useState(!!proposal.outcome)
  const list = useApi<{ actions: PendingActionDto[] }>(inert ? null : '/ask/actions', { recall: false })
  if (inert) return <InertCard preview={proposal.preview} outcome={proposal.outcome!} />
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />
  if (!list.data) return <LoadingState label="Loading the card" className="py-4" />
  const action = list.data.actions.find((a) => a.id === proposal.actionId)
  return action ? <ProposalCard action={action} /> : <InertCard preview={proposal.preview} outcome={{ status: 'expired', message: null }} />
}
