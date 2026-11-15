// Review queue (FR-22 to FR-24), reviewers only: answers to confirm, correct or retract; the risk
// register; reviewer modes; and playbook withdrawals. The server saves, logs and notifies.
import { Fragment, useEffect, useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode, type Ref } from 'react'
import { ChevronRight } from 'lucide-react'
import type { ActionReviewDto, MetaDto, PlaybookDto, ReviewItemDto, RiskDto } from '../types'
import { ACTION_KIND_LABELS } from '../../shared/actions'
import { ROLE_LABELS } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { formatShortDate, shortDay } from '../lib/format'
import { riskDateProblems } from '../../shared/risks'
import { useUnsavedChanges } from '../lib/unsaved'
import { useUrlChoice } from '../lib/urlState'
import { wholeDates } from '../lib/wholeDates'
import { useAuth } from '../components/layout/AuthContext'
import { FieldError, FormError, invalidProps, useFocusAfterRender } from '../components/ui/fields'
import { Button, Card, CardHeader, Chip, Container, cx, PageHeader, RAIL_GRID, ScrollRegion, Select, tabPanelProps, Tabs, TEXT_ACTION, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, ErrorState, Loadable, LoadingState } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

type Tab = 'queue' | 'risks' | 'actions'
type Tone = ComponentProps<typeof Chip>['tone']
type Action = 'confirm' | 'correct' | 'retract'
type Modes = MetaDto['modes']
type ModeConfirm = { title: string; text: string; submit: string }

const REASON_TONE: Record<string, Tone> = { Flagged: 'caution', Withheld: 'danger', 'Rule-based only': 'info', 'Random spot-check': 'neutral' }
const STATUS_TONE: Record<ReviewItemDto['status'], Tone> = { Open: 'outline', Confirmed: 'brand', Corrected: 'brand', Retracted: 'neutral' }
const CHECK_LABEL: Record<string, string> = {
  passed: 'Passed the answer check',
  rewritten: 'Rewritten once by the answer check',
  'rule-based-only': 'Rule-based explanation only',
  withheld: 'Withheld by the answer check',
}
/** How a model's card ended (F3), in the words the asker's card uses where it has them (ProposalCard). */
const CARD_STATUS: Record<NonNullable<ReviewItemDto['query']['proposal']>['status'], string> = {
  pending: 'Waiting for the asker’s Confirm',
  running: 'Saving',
  done: 'Confirmed',
  failed: 'Not saved',
  unknown: 'May have saved',
  cancelled: 'Cancelled',
  expired: 'Expired',
  undoing: 'Undoing',
  undone: 'Undone',
  reset: 'Removed by Reset demo data',
}
const ACTION_TEXT: Record<Action, { hint: string; submit: string }> = {
  confirm: { hint: 'The answer stays as it is, and the asker is notified.', submit: 'Confirm answer' },
  correct: { hint: 'The new explanation must pass the answer check: only this answer’s figures and teams, and no causal wording.', submit: 'Save correction' },
  retract: { hint: 'The asker sees the answer as retracted and is notified.', submit: 'Retract answer' },
}
/**
 * Each mode changes what every user sees, so the reviewer confirms it first, turning it on or off (R-16). Limiting
 * applies to reopened answers as well as new ones (R-13).
 */
const MODE_CONFIRM: Record<keyof Modes, { on: ModeConfirm; off: ModeConfirm }> = {
  limitToDescriptions: {
    on: { title: 'Limit answers to descriptions?', text: 'Answers, for every user, show changes with likely ranges and no verdict label until a reviewer turns this off.', submit: 'Limit for everyone' },
    off: { title: 'Let answers show verdicts again?', text: 'Answers, for every user, can show verdict labels, tiers and confidence again.', submit: 'Turn off for everyone' },
  },
  pauseVerdicts: {
    on: { title: 'Pause verdicts?', text: 'Every screen and answer, for every user, shows changes without verdict labels until a reviewer resumes them.', submit: 'Pause for everyone' },
    off: { title: 'Resume verdicts?', text: 'Verdict labels, tiers and confidence return to every screen and answer, for every user.', submit: 'Resume for everyone' },
  },
  // I5: a recorded departure from FR-24's list of modes (Q12b).
  pauseActions: {
    on: { title: 'Pause Loopy’s actions?', text: 'For every user, Loopy prepares no changes and cards already shown cannot be saved until a reviewer resumes them. Answers and every page keep working.', submit: 'Pause for everyone' },
    off: { title: 'Resume Loopy’s actions?', text: 'For every user, Loopy can prepare changes again, each saved only when its asker confirms it.', submit: 'Resume for everyone' },
  },
}
const LEVELS: RiskDto['likelihood'][] = ['Low', 'Medium', 'High']
const RISK_STATUSES = ['Monitored', 'Correction active', 'Closed']
const LEVEL_STYLE: Record<string, string> = { High: 'text-danger', Medium: 'text-caution', Low: 'text-ink-soft' }
// Gallup's field: a gray fill with a 2 px rule that turns the focus blue on focus (red while it has a problem).
const INPUT = 'rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base font-normal normal-case tracking-normal text-ink transition-colors placeholder:text-muted focus:border-focus aria-[invalid=true]:border-danger sm:text-sm'
/** The server's shortest corrected explanation and withdrawal reason. */
const CORRECTION_MIN = 10
const REASON_MIN = 3

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

export default function ReviewQueuePage() {
  // The tab lives in the address (UX-07), so a reload, Back and a shared link keep it.
  const [tab, setTab] = useUrlChoice<Tab>('tab', 'queue', ['queue', 'risks', 'actions'])
  const panelId = useId()
  const review = useApi<{ items: ReviewItemDto[] }>('/review')
  const risks = useApi<{ risks: RiskDto[] }>('/risks')
  const loopy = useApi<ActionReviewDto>('/loopy-actions')
  return (
    <Container>
      {/* No lede: the empty state says what the queue holds, and each answer its due date (RQ-1, D193). */}
      <PageHeader eyebrow="Review queue · all units" title="Keep answers accurate and safe" />
      <Tabs
        label="Review sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'queue', label: 'Answers to review', count: review.data?.items.filter((i) => i.status === 'Open').length },
          { value: 'risks', label: 'Risk register', count: risks.data?.risks.length },
          { value: 'actions', label: 'Loopy actions', count: loopy.data?.signals.length },
        ]}
        panelId={panelId}
      />
      {/* One panel at a time, named by the chosen tab. */}
      {tab === 'queue' ? (
        <div {...tabPanelProps(panelId, tab)} className={cx('mt-8 grid grid-cols-1 items-start gap-8', RAIL_GRID)}>
          <div className="min-w-0 [&>.max-w-page]:px-0">
            <Loadable state={review} label="Loading the review queue">
              {(d) => <Queue items={d.items} reload={review.reload} onOpenRisks={() => setTab('risks')} />}
            </Loadable>
          </div>
          <ModesCard />
        </div>
      ) : tab === 'risks' ? (
        <div {...tabPanelProps(panelId, tab)} className="mt-8 [&>.max-w-page]:px-0">
          <Loadable state={risks} label="Loading the risk register">
            {(d) => <RiskRegister risks={d.risks} reload={risks.reload} />}
          </Loadable>
        </div>
      ) : (
        // The pause for Loopy's actions beside the cards it governs, as the answers' modes sit beside the queue (X13).
        <div {...tabPanelProps(panelId, tab)} className={cx('mt-8 grid grid-cols-1 items-start gap-8', RAIL_GRID)}>
          <div className="min-w-0">
            <Loadable state={loopy} label="Loading Loopy’s actions">
              {(d) => <LoopyActions data={d} reload={loopy.reload} />}
            </Loadable>
          </div>
          <ModesCard only="pauseActions" />
        </div>
      )}
    </Container>
  )
}

// ---------------------------------------------------------------- answers to review (FR-23)

function Queue({ items, reload, onOpenRisks }: { items: ReviewItemDto[]; reload: () => void; onOpenRisks: () => void }) {
  // Open items first, soonest due first (server order); reviewed items after, newest review first.
  const open = items.filter((i) => i.status === 'Open')
  const reviewed = items.filter((i) => i.status !== 'Open').sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''))
  const list = useRef<HTMLUListElement>(null)
  const emptyAction = useRef<HTMLButtonElement>(null)
  // The answer whose review was just saved, and its place in the list: it leaves the list once the queue reloads.
  const [saved, setSaved] = useState<{ id: number; at: number } | null>(null)
  const listed = saved !== null && open.some((i) => i.id === saved.id)
  // Its buttons leave with it, so focus goes to the first button of the open answer now in its place (or the last one),
  // or to the empty state's button once none is left.
  useFocusHandoff(listed, {
    onClose: () => (saved ? list.current?.querySelectorAll(':scope > li')[Math.min(saved.at, open.length - 1)]?.querySelector('button') : null),
    fallback: emptyAction,
  })
  const onSaved = (id: number) => {
    setSaved({ id, at: open.findIndex((i) => i.id === id) })
    reload()
  }
  return (
    <div className="space-y-6">
      {/* Headings for screen readers: the open list (or that none is open) and the reviewed answers, whose summary is read as
          one button (A11Y-05). */}
      <h2 className="sr-only">Open answers</h2>
      {open.length > 0 ? (
        <Card>
          <ul ref={list} className="divide-y divide-line">
            {open.map((i) => (
              <OpenItem key={i.id} item={i} onSaved={() => onSaved(i.id)} />
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState
          title="No answers need review"
          text={
            <>
              Flagged, withheld and <span className="whitespace-nowrap">rule-based-only</span> answers, plus 1 in 10 of the others, appear here.
            </>
          }
          action={
            <Button ref={emptyAction} variant="secondary" size="sm" onClick={onOpenRisks}>
              Check the risk register
            </Button>
          }
        />
      )}
      {reviewed.length > 0 && (
        <>
          <h2 className="sr-only">Reviewed answers</h2>
          <details className="group border border-line bg-canvas">
            <BlockSummary>
              Reviewed answers <span className="font-normal text-muted">{reviewed.length}</span>
            </BlockSummary>
            <ul className="divide-y divide-line border-t border-line">
              {reviewed.map((i) => (
                <ReviewedItem key={i.id} item={i} />
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  )
}

function OpenItem({ item, onSaved }: { item: ReviewItemDto; onSaved: () => void }) {
  const { meta } = useAuth()
  const [action, setAction] = useState<Action | null>(null)
  const q = item.query
  const overdue = item.dueBy < meta.currentDate
  // Each action's button, and the action last chosen: Cancel closes its form, and focus goes back to that button (A11Y-01).
  const actionButtons = useRef(new Map<Action, HTMLButtonElement>())
  const chosen = useRef<Action>('confirm')
  useFocusHandoff(action !== null, { onClose: () => actionButtons.current.get(chosen.current) })
  const choose = (a: Action) => {
    chosen.current = a
    setAction(a)
  }
  return (
    <li className="break-words px-6 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
          <Chip tone={REASON_TONE[item.reason] ?? 'neutral'}>{item.reason}</Chip>
          <span className="text-xs text-muted">
            {ROLE_LABELS[q.askerRole]} · received {shortDay(item.receivedAt)} ·{' '}
            <span className={overdue ? 'font-semibold text-danger' : undefined}>
              due {formatShortDate(item.dueBy)}
              {overdue ? ', overdue' : ''}
            </span>
          </span>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Review this answer">
          {(['confirm', 'correct', 'retract'] as const).map((a) => (
            <Button
              key={a}
              ref={(el) => {
                if (el) actionButtons.current.set(a, el)
                else actionButtons.current.delete(a)
              }}
              size="sm"
              variant="secondary"
              aria-pressed={action === a}
              onClick={() => choose(a)}
              // TOGGLE_ON, made to win over the secondary button's own colors, under forced colors too (a11y-1).
              className={cx(
                action === a &&
                  'border-ink! bg-brand-tint! text-on-brand-tint! hover:border-on-brand-tint! active:border-on-brand-tint! forced-colors:forced-color-adjust-none forced-colors:border-[Highlight]! forced-colors:hover:border-[Highlight]! forced-colors:active:border-[Highlight]! forced-colors:bg-[Highlight]! forced-colors:text-[HighlightText]! forced-colors:outline-[CanvasText]',
              )}
            >
              {a === 'confirm' ? 'Confirm' : a === 'correct' ? 'Correct' : 'Retract'}
            </Button>
          ))}
        </div>
      </div>
      <p className="mt-3 font-serif text-xl leading-snug text-ink">&ldquo;{q.question}&rdquo;</p>
      {q.viewing && (
        <p className="mt-2 text-sm text-ink-soft">
          <span className="font-semibold text-ink">Viewing:</span> {q.viewing}
        </p>
      )}
      {q.flagReason && (
        <p className="mt-2 text-sm text-ink-soft">
          <span className="font-semibold text-ink">Flag reason:</span> {q.flagReason}
        </p>
      )}
      <AnswerBox q={q} />
      {action && <ReviewForm key={action} item={item} action={action} onCancel={() => setAction(null)} onSaved={onSaved} />}
    </li>
  )
}

function AnswerBox({ q }: { q: ReviewItemDto['query'] }) {
  return (
    <div className="mt-4 break-words bg-surface px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {/* The quiet label, as for Check notes below, not a second kicker inside the panel. */}
        <p className="text-xs font-semibold text-muted">{['Answer', q.answerType].filter(Boolean).join(' · ')}</p>
        <span className="text-xs text-muted">{CHECK_LABEL[q.checkStatus] ?? q.checkStatus}</span>
      </div>
      {q.restatement && <p className="mt-2 text-sm italic leading-relaxed text-ink-soft">{q.restatement}</p>}
      {/* A retracted answer reaches no browser again (UX-01): say so instead of implying it had no explanation. */}
      <p className="mt-2 text-sm leading-relaxed text-ink">{q.retracted ? 'A reviewer retracted this answer, so its content is no longer shown.' : q.explanation ? wholeDates(q.explanation) : 'No explanation was shown with this answer.'}</p>
      {q.proposal && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-1 text-xs font-semibold text-muted">Card</p>
          <p className="text-sm leading-relaxed text-ink-soft">
            <span className="font-semibold text-ink">{q.proposal.title}</span> · {CARD_STATUS[q.proposal.status]}
          </p>
        </div>
      )}
      {q.checkNotes.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-1 text-xs font-semibold text-muted">Check notes</p>
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-soft">
            {q.checkNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      {q.verdicts.length > 0 && (
        <details className="group mt-3 border-t border-line pt-3">
          <InlineSummary>
            Verdicts in this answer <span className="font-normal text-muted">{q.verdicts.length}</span>
          </InlineSummary>
          <ul className="mt-2 space-y-1.5 pl-5.5 text-sm text-ink-soft">
            {q.verdicts.map((v) => (
              <li key={v.interventionId}>
                <span className="font-semibold text-ink">{v.teamName}</span> · {v.typeLabel} · {v.stateLabel} · Tier {v.tier}
                {v.confidence ? ` · ${v.confidence} confidence` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function ReviewForm({ item, action, onCancel, onSaved }: { item: ReviewItemDto; action: Action; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [note, setNote] = useState('')
  const [text, setText] = useState(item.query.explanation ?? '')
  // What the answer check said about the last correction.
  const [error, setError] = useState<string | null>(null)
  // A correction too short to send keeps its message until it is long enough (UX-06).
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  // Set once the review is saved: the answer then leaves the queue when it reloads, and its form holds nothing unsaved.
  const [sent, setSent] = useState(false)
  const id = `review-${item.id}`
  const t = ACTION_TEXT[action]
  const correcting = action === 'correct'
  // A note, or a corrected explanation changed from the answer's own, asks before the page changes until it is sent (UX-03).
  useUnsavedChanges(!sent && (note.trim() !== '' || (correcting && text.trim() !== (item.query.explanation ?? '').trim())))
  const short = correcting && checked && text.trim().length < CORRECTION_MIN ? `Write the corrected explanation in at least ${CORRECTION_MIN} characters.` : null
  const textProblem = short ?? error
  const textField = useRef<HTMLTextAreaElement>(null)
  const focusAfterRender = useFocusAfterRender()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (correcting && text.trim().length < CORRECTION_MIN) {
      setChecked(true)
      setError(null)
      focusAfterRender(() => textField.current)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ status: string }>(`/review/${item.id}`, {
        body: { action, explanation: action === 'correct' ? text.trim() : undefined, note: note.trim() || undefined },
      })
      toast(`${r.status}. The asker has a notice.`)
      setSent(true)
      onSaved()
    } catch (err) {
      // A correction that fails the answer check comes back as a 400: it is shown under the text, which takes focus.
      if (correcting && err instanceof ApiError && err.status === 400) {
        setError(err.message)
        focusAfterRender(() => textField.current)
      } else if (err instanceof ApiError && err.status === 409) {
        // Reviewed meanwhile, in another tab or by someone else (govern-3): the answer leaves the open list once the queue
        // loads again, and focus goes on to the next open answer, as after a review saved here.
        toast(err.message, 'error')
        setSent(true)
        onSaved()
      } else toast(errorText(err, 'The review could not be saved. Try again.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    // A form, so Enter in the note sends the review.
    <form onSubmit={submit} noValidate className="mt-4 border-t border-line pt-4">
      <p className="text-sm leading-relaxed text-ink-soft">{t.hint}</p>
      {correcting && (
        <>
          <label htmlFor={`${id}-text`} className="mt-3 block text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
            Corrected explanation
          </label>
          <textarea
            ref={textField}
            id={`${id}-text`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={700}
            required
            aria-invalid={!!textProblem}
            aria-describedby={textProblem ? `${id}-error` : undefined}
            className={cx(INPUT, 'mt-1.5 w-full py-2 leading-relaxed')}
          />
          {textProblem && (
            <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-danger">
              {textProblem}
            </p>
          )}
        </>
      )}
      <label htmlFor={`${id}-note`} className="mt-3 block text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
        Note to the asker <span className="font-normal text-muted">(optional)</span>
      </label>
      <input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} autoComplete="off" className={cx(INPUT, 'mt-1.5 h-11 w-full sm:h-10')} />
      <div className="mt-4 flex flex-wrap gap-2">
        {/* Disabled only while sending, or while a correction is empty; a short one is explained under the text (UX-06). */}
        <Button type="submit" size="sm" disabled={busy || (correcting && !text.trim())}>
          {busy ? 'Saving…' : t.submit}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function ReviewedItem({ item }: { item: ReviewItemDto }) {
  const q = item.query
  return (
    <li className="break-words px-6 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Chip tone={REASON_TONE[item.reason] ?? 'neutral'}>{item.reason}</Chip>
          <span className="text-xs text-muted">
            received {shortDay(item.receivedAt)}
            {item.reviewedAt ? ` · reviewed ${shortDay(item.reviewedAt)}` : ''}
          </span>
        </div>
        <Chip tone={STATUS_TONE[item.status]}>{item.status}</Chip>
      </div>
      <p className="mt-2 font-serif text-lg leading-snug text-ink">&ldquo;{q.question}&rdquo;</p>
      {item.status === 'Corrected' && q.explanation && (
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Corrected explanation:</span> {wholeDates(q.explanation)}
        </p>
      )}
      {item.reviewNote && (
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Note to the asker:</span> {item.reviewNote}
        </p>
      )}
    </li>
  )
}

// ---------------------------------------------------------------- Loopy's cards as review signals (I4)

/** What became of a card that may have been wrong (the section says why once, RQ-5), never who saved or cancelled it. */
const signalText = (x: ActionReviewDto['signals'][number]) =>
  x.signal === 'told'
    ? 'Cancelled and sent to reviewers.'
    : x.signal === 'undone'
      ? 'Saved, then undone the same day.'
      : `Its ${x.field?.toLowerCase()} field, read from the words, was corrected after the save.`

/** Loopy's cards by kind, a column for each count (RQ-7). */
const COUNT_COLUMNS = [
  ['made', 'Made'],
  ['open', 'Open'],
  ['saved', 'Saved'],
  ['undone', 'Undone'],
  ['cancelled', 'Cancelled'],
  ['refused', 'Refused'],
  ['expired', 'Expired'],
] as const

function LoopyActions({ data, reload }: { data: ActionReviewDto; reload: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const note = async (id: string) => {
    setBusy(id)
    try {
      await api(`/loopy-actions/${id}/noted`, { body: {} })
      toast('Noted. Add it as a test case.')
      reload()
    } catch (e) {
      toast(errorText(e, 'It could not be noted. Try again.'), 'error')
    } finally {
      setBusy(null)
    }
  }
  return (
    // What needs a look leads; the counts follow it (RQ-5, D193).
    <div className="space-y-10">
      <section aria-labelledby="loopy-signals">
        <h2 id="loopy-signals" className="font-serif text-2xl">
          Needs a look
        </h2>
        <p className="mt-1 max-w-xl text-pretty text-sm text-ink-soft">Cards that may not have matched what was meant. Check-in answers are counted, never listed.</p>
        {data.signals.length ? (
          <ul className="mt-3 max-w-3xl divide-y divide-line border-y border-line">
            {data.signals.map((x) => (
              <li key={x.id} className="py-4">
                <p className="text-xs font-semibold text-muted">
                  {formatShortDate(x.date)} · {ACTION_KIND_LABELS[x.kind]} card
                </p>
                <p className="mt-1 max-w-xl text-pretty text-sm text-ink">{signalText(x)}</p>
                <Button variant="secondary" size="sm" className="mt-2 max-sm:h-11 max-sm:w-full" onClick={() => void note(x.id)} disabled={!!busy} aria-label={`Noted; add as a test case: ${ACTION_KIND_LABELS[x.kind]} card, ${formatShortDate(x.date)}`}>
                  {busy === x.id ? 'Saving…' : 'Noted; add as a test case'}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          // No text: the intro above already says which cards show here (D193).
          <EmptyState className="mt-3" title="Nothing needs a look" />
        )}
      </section>
      <section aria-labelledby="loopy-counts">
        <h2 id="loopy-counts" className="font-serif text-2xl">
          Loopy’s cards since the last reset or new quarter
        </h2>
        {data.counts.length ? (
          <ScrollRegion label="Loopy’s cards by kind" frame="mt-3 max-w-3xl">
            <table className="w-full min-w-150 text-left text-sm">
              <caption className="sr-only">Loopy’s cards by kind</caption>
              <thead className="border-b border-ink text-xs text-ink">
                <tr>
                  <th scope="col" className="py-2.5 pr-4 font-semibold">
                    Kind
                  </th>
                  {COUNT_COLUMNS.map(([key, label]) => (
                    <th key={key} scope="col" className="py-2.5 pl-3 text-right font-semibold">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.counts.map((c) => (
                  <tr key={c.kind}>
                    <th scope="row" className="py-2.5 pr-4 text-left font-semibold text-ink">
                      {ACTION_KIND_LABELS[c.kind]}
                    </th>
                    {COUNT_COLUMNS.map(([key]) => (
                      <td key={key} className="tabular py-2.5 pl-3 text-right text-ink-soft">
                        {c[key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <EmptyState className="mt-3" title="No cards yet" text="Counts start with the first card Loopy makes." />
        )}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- reviewer modes and withdrawals (FR-24)

/** `only`: the one mode a tab governs, without the others or the withdrawals. */
function ModesCard({ only }: { only?: keyof Modes }) {
  const { meta, reloadMeta } = useAuth()
  const toast = useToast()
  // Show the saved modes right away; the reloaded metadata replaces them.
  const [modes, setModes] = useState<Modes>(meta.modes)
  const [shown, setShown] = useState(meta.modes)
  if (meta.modes !== shown) {
    setShown(meta.modes)
    setModes(meta.modes)
  }
  const [busy, setBusy] = useState<keyof Modes | null>(null)
  // The mode waiting for the reviewer to confirm it (R-16).
  const [confirming, setConfirming] = useState<keyof Modes | null>(null)

  const toggle = async (key: keyof Modes) => {
    setBusy(key)
    try {
      const next = await api<Modes>('/reviewer-modes', { method: 'PATCH', body: { [key]: !modes[key] } })
      setModes(next)
      // Closes this mode's confirmation, never one the reviewer opened for the other mode meanwhile.
      setConfirming((c) => (c === key ? null : c))
      const on = next[key]
      toast(
        key === 'limitToDescriptions'
          ? on
            ? 'Answers are now limited to descriptions.'
            : 'Answers can show verdicts again.'
          : key === 'pauseActions'
            ? on
              ? 'Loopy’s actions are paused for everyone.'
              : 'Loopy can prepare changes again.'
            : on
              ? 'Verdicts are paused everywhere in ImpactLoop.'
              : 'Verdicts are shown again.',
      )
      reloadMeta()
    } catch (e) {
      toast(errorText(e, 'The mode could not be changed. Try again.'), 'error')
    } finally {
      setBusy(null)
    }
  }
  // A switch opens its mode's confirmation, or closes it again; the wording follows the change it would make.
  const toggleConfirm = (key: keyof Modes) => setConfirming((c) => (c === key ? null : key))
  const confirmFor = (key: keyof Modes) => (confirming === key ? MODE_CONFIRM[key][modes[key] ? 'off' : 'on'] : null)

  return (
    <Card>
      {/* One heading, FR-24's name; each switch says its effect in one line, and its confirmation in full (RQ-2, D193). */}
      <CardHeader title="Reviewer modes" />
      <ul className="divide-y divide-line">
        {!only && (
          <>
            <ModeSwitch
              label="Limit answers to descriptions"
              text="Answers show changes, no verdict labels."
              on={modes.limitToDescriptions}
              busy={busy === 'limitToDescriptions'}
              confirm={confirmFor('limitToDescriptions')}
              onToggle={() => toggleConfirm('limitToDescriptions')}
              onConfirm={() => toggle('limitToDescriptions')}
              onCancel={() => setConfirming(null)}
            />
            <ModeSwitch
              label="Pause verdicts"
              text="Every screen shows changes, no verdict labels."
              on={modes.pauseVerdicts}
              busy={busy === 'pauseVerdicts'}
              confirm={confirmFor('pauseVerdicts')}
              onToggle={() => toggleConfirm('pauseVerdicts')}
              onConfirm={() => toggle('pauseVerdicts')}
              onCancel={() => setConfirming(null)}
            />
          </>
        )}
        <ModeSwitch
          label="Pause Loopy’s actions"
          text="Loopy prepares and saves no changes."
          on={modes.pauseActions}
          busy={busy === 'pauseActions'}
          confirm={confirmFor('pauseActions')}
          onToggle={() => toggleConfirm('pauseActions')}
          onConfirm={() => toggle('pauseActions')}
          onCancel={() => setConfirming(null)}
        />
        {!only && (
          <li className="px-6 py-4">
            <Withdrawals />
          </li>
        )}
      </ul>
    </Card>
  )
}

function ModeSwitch({
  label,
  text,
  on,
  busy,
  confirm,
  onToggle,
  onConfirm,
  onCancel,
}: {
  label: string
  text: string
  on: boolean
  busy: boolean
  confirm: ModeConfirm | null
  onToggle: () => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const id = useId()
  const switchRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  // Once the reviewer confirms or cancels, focus that fell to the page goes to the switch when the confirmation closes,
  // or back to the confirm button after a change that failed, so keyboard users keep their place. Focus the reviewer
  // moved elsewhere meanwhile stays there.
  const decided = useRef(false)
  useEffect(() => {
    if (busy || !decided.current) return
    decided.current = false
    if (document.activeElement === document.body) (confirm ? confirmRef : switchRef).current?.focus()
  }, [confirm, busy])
  const decide = (action: () => void) => () => {
    decided.current = true
    action()
  }
  return (
    <li className="px-6 py-4">
      {/* Capped, so on the wide card below 1024 px the switch stays beside its label's text, not at the far edge. */}
      <div className="flex max-w-xl items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-ink">{label}</p>
          <p className="mt-0.5 text-pretty text-sm leading-relaxed text-ink-soft">{text}</p>
        </div>
        {/* The switch shows the mode in force: it changes only once the confirmed change is saved. */}
        <button
          ref={switchRef}
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          onClick={onToggle}
          disabled={busy}
          // Forced colors drop the fills it shows itself and its state by, so there it takes an edge, and the system's
          // selected color while on (a11y-1); the 3 px insets keep the thumb centred inside the 1 px edge.
          className={cx(
            'relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:cursor-wait disabled:opacity-60 forced-colors:border forced-colors:border-[ButtonText]',
            on ? 'bg-brand not-disabled:hover:bg-primary-hover not-disabled:active:bg-primary-active forced-colors:bg-[Highlight]!' : 'bg-subtle not-disabled:hover:bg-muted not-disabled:active:bg-muted',
          )}
        >
          <span
            className={cx(
              'absolute left-1 top-1 h-4 w-4 rounded-full bg-canvas transition-transform forced-colors:left-0.75 forced-colors:top-0.75',
              on ? 'translate-x-4 forced-colors:bg-[HighlightText]' : 'forced-colors:bg-[ButtonText]',
            )}
          />
        </button>
      </div>
      {confirm && (
        // The confirm style of "Add next quarter" and "Reset demo data", which also change every user's screens. The question
        // names the group, and the sentence describes the confirm button.
        <div role="group" aria-labelledby={`${id}-ask`} className="mt-3 border-l-3 border-caution bg-caution-tint px-4 py-3 motion-drop">
          <p id={`${id}-ask`} className="text-sm font-semibold text-ink">{confirm.title}</p>
          <p id={`${id}-means`} className="mt-1 text-sm leading-relaxed text-ink">{confirm.text}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button ref={confirmRef} size="sm" autoFocus onClick={decide(onConfirm)} disabled={busy} aria-describedby={`${id}-means`}>
              {busy ? 'Saving…' : confirm.submit}
            </Button>
            <Button size="sm" variant="secondary" onClick={decide(onCancel)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

function Withdrawals() {
  const toast = useToast()
  const pb = useApi<PlaybookDto>('/playbook')
  const [adding, setAdding] = useState(false)
  const [type, setType] = useState('')
  const [fn, setFn] = useState('')
  const [reason, setReason] = useState('')
  // The type and function the form opened with: the last ones chosen stay chosen after a withdrawal, and are not a change.
  const [opened, setOpened] = useState({ type: '', fn: '' })
  // A withdrawal being sent, and apart from it a restore: neither is sent while the other is, and a restore made while the
  // form is open is not the form's own save, so the form neither reads "Saving…" nor takes focus after it (D180).
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  // A reason too short to send keeps its message until it is long enough (UX-06).
  const [checked, setChecked] = useState(false)
  const reasonProblem = checked && reason.trim().length < REASON_MIN ? `Give a reason of at least ${REASON_MIN} characters.` : null
  const id = useId()
  const reasonField = useRef<HTMLInputElement>(null)
  const focusAfterRender = useFocusAfterRender()
  const withdrawButton = useRef<HTMLButtonElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  // Withdraw an entry gives way to its form, whose Intervention type takes focus; Withdraw an entry gets it back on Cancel
  // or once the entry is withdrawn, and a withdrawal that fails returns it to Withdraw entry.
  useFocusHandoff(adding, { onClose: withdrawButton, busy, onFail: submitButton })
  // The entries restored here, once the server confirms each or finds it restored already (D180), and the last one's
  // place in the list. Each leaves the list once the playbook reloads, Restore with it, and its Restore stays disabled
  // until then, so it is never sent twice (client-b-1). Focus then goes to the Restore of the entry now in that place (or
  // the last one), or to Withdraw an entry once none is left (govern-8, as the queue does above), or while its form is
  // open to the form's first field; a restore that fails otherwise gives focus back to its own Restore.
  const list = useRef<HTMLUListElement>(null)
  const [restored, setRestored] = useState<{ ids: number[]; at: number } | null>(null)
  const remaining = pb.data?.withdrawals.length ?? 0
  const restoreAt = (at: number) => list.current?.querySelectorAll(':scope > li')[at]?.querySelector('button')
  useFocusHandoff(restored !== null && !!pb.data?.withdrawals.some((w) => w.id !== undefined && restored.ids.includes(w.id)), {
    onClose: () => (restored ? restoreAt(Math.min(restored.at, remaining - 1)) : null),
    fallback: () => withdrawButton.current ?? form.current?.querySelector('select'),
  })

  const types = [...new Set(pb.data?.cells.map((c) => c.type) ?? [])]
  const functions = [...new Set(pb.data?.cells.map((c) => c.function) ?? [])]
  const pickedType = type || types[0] || ''
  const pickedFn = fn || functions[0] || ''
  // An open form with a reason, or another type or function than it opened with, asks before the page changes until the
  // entry is withdrawn (UX-03).
  useUnsavedChanges(adding && (reason.trim() !== '' || pickedType !== opened.type || pickedFn !== opened.fn))
  const open = () => {
    setOpened({ type: pickedType, fn: pickedFn })
    // The form opens afresh, as the library editor does: no reason, and no message until Withdraw entry (K3).
    setReason('')
    setChecked(false)
    setAdding(true)
  }

  const withdraw = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || restoring || !pickedType || !pickedFn || !reason.trim()) return
    if (reason.trim().length < REASON_MIN) {
      setChecked(true)
      focusAfterRender(() => reasonField.current)
      return
    }
    setBusy(true)
    try {
      await api('/playbook/withdrawals', { body: { type: pickedType, function: pickedFn, reason: reason.trim() } })
      toast(`${pickedType} for ${pickedFn.toLowerCase()} teams is withdrawn from the playbook.`)
      setAdding(false)
      setReason('')
      setChecked(false)
      pb.reload()
    } catch (err) {
      toast(errorText(err, 'The entry could not be withdrawn. Try again.'), 'error')
    } finally {
      setBusy(false)
    }
  }
  const restore = async (id: number, at: number, label: string) => {
    // The entry is no longer withdrawn: it waits, its Restore disabled, until the playbook loads again without it.
    const left = () => {
      setRestored((r) => ({ ids: [...(r?.ids ?? []), id], at }))
      pb.reload()
    }
    setRestoring(true)
    try {
      await api(`/playbook/withdrawals/${id}`, { method: 'DELETE' })
      toast(`${label} is back in the playbook.`)
      // Counted as restored only once the server confirms it, never before (client-b-1).
      left()
    } catch (e) {
      toast(errorText(e, 'The entry could not be restored. Try again.'), 'error')
      // A 404: restored meanwhile, in another tab or by someone else. The entry has left, so it goes as after a restore
      // made here, and focus goes on with it (D180, as a review refused as made meanwhile does, govern-3).
      if (e instanceof ApiError && e.status === 404) left()
      // Focus that fell to the page while Restore was disabled goes back to it; focus put elsewhere stays (client-b-1).
      else focusAfterRender(() => (document.activeElement === document.body ? restoreAt(at) : null))
    } finally {
      setRestoring(false)
    }
  }

  let body: ReactNode
  if (pb.error) body = <ErrorState error={pb.error} onRetry={pb.reload} className="mt-3" />
  else if (!pb.data) body = <LoadingState label="Loading playbook entries" className="py-4" />
  else
    body = (
      <>
        {pb.data.withdrawals.length > 0 ? (
          <ul ref={list} className="mt-3 space-y-2">
            {pb.data.withdrawals.map((w, i) => (
              <li key={`${w.type}|${w.function}`} className="flex items-start justify-between gap-3 bg-surface px-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-ink">
                    {w.type} · {w.function}
                  </p>
                  {w.reason && <p className="text-ink-soft">{w.reason}</p>}
                </div>
                {w.id !== undefined && (
                  <Button size="sm" variant="ghost" onClick={() => restore(w.id!, i, `${w.type} for ${w.function.toLowerCase()} teams`)} disabled={busy || restoring || !!restored?.ids.includes(w.id)}>
                    Restore
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-0.5 text-sm text-muted">No entries withdrawn.</p>
        )}
        {adding ? (
          // A form, so Enter in the reason withdraws the entry.
          <form ref={form} onSubmit={withdraw} noValidate className="mt-3 space-y-3 border-t border-line pt-3">
            {/* What a withdrawal does, shown once the reviewer acts (RQ-3, D193). */}
            <p className="text-sm leading-relaxed text-ink-soft">Hides one intervention type for one function from the playbook and its answers.</p>
            <Select label="Intervention type" value={pickedType} onChange={setType} options={types.map((t) => ({ value: t, label: t }))} autoFocus />
            <Select label="Function" value={pickedFn} onChange={setFn} options={functions.map((f) => ({ value: f, label: f }))} />
            <div>
              <label className="flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
                Reason
                <input
                  ref={reasonField}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={300}
                  required
                  autoComplete="off"
                  placeholder="What the reviewers found"
                  className={cx(INPUT, 'h-11 sm:h-10')}
                  {...invalidProps(id, 'reason', reasonProblem)}
                />
              </label>
              <FieldError prefix={id} field="reason" message={reasonProblem} alert />
            </div>
            <div className="flex flex-wrap gap-2">
              {/* Disabled only while sending or while the reason is empty; a short one is explained under it (UX-06). */}
              <Button ref={submitButton} type="submit" size="sm" disabled={busy || restoring || !pickedType || !pickedFn || !reason.trim()}>
                {busy ? 'Saving…' : 'Withdraw entry'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button ref={withdrawButton} size="sm" variant="secondary" className="mt-3" onClick={open} disabled={types.length === 0}>
            Withdraw an entry
          </Button>
        )}
      </>
    )

  return (
    <div>
      <p className="text-sm font-semibold text-ink">Withdrawn playbook entries</p>
      {body}
    </div>
  )
}

// ---------------------------------------------------------------- risk register (FR-24)

function RiskRegister({ risks, reload }: { risks: RiskDto[]; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  // Each risk's Edit by risk id, and the risk last opened for editing.
  const editButtons = useRef(new Map<string, HTMLButtonElement>())
  const edited = useRef<string | null>(null)
  const edit = (id: string) => {
    edited.current = id
    setEditing(id)
  }
  // A risk's Edit hides while its edit row is open, whose Likelihood takes focus; that risk's Edit gets it back on Cancel
  // or once the change is saved.
  useFocusHandoff(editing !== null, { onClose: () => (edited.current === null ? null : editButtons.current.get(edited.current)) })
  if (!risks.length) return <EmptyState title="The risk register is empty" text="It is seeded from the risk table in the product requirements when ImpactLoop is set up. Ask an administrator to run the setup again." />
  return (
    <Card>
      {/* The edge fade is off while a risk's edit row is open, so it never crosses the pinned form. */}
      <ScrollRegion label="Risk register table" fade={editing === null}>
        <table className="w-full min-w-176 text-left text-sm">
          <caption className="sr-only">Risk register</caption>
          <thead className="border-b border-ink text-xs text-ink">
            <tr>
              <th className="px-6 py-3 font-semibold">Risk</th>
              <th className="px-3 py-3 font-semibold">Likelihood</th>
              <th className="px-3 py-3 font-semibold">Harm</th>
              <th className="px-3 py-3 font-semibold">Owner</th>
              <th className="px-6 py-3 font-semibold">Status · review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {risks.map((r) => (
              <Fragment key={r.id}>
                <tr className={cx('align-top', editing === r.id && 'bg-brand-tint')}>
                  <td className="px-6 py-3">
                    <span className="font-semibold text-ink">{r.description}</span>
                    <span className="mt-0.5 block text-balance text-muted">
                      <span translate="no">{r.id}</span> · last correction test {formatShortDate(r.lastTest)}
                    </span>
                    {/* The FR-24 fields the editor never changes, one tap away, so the table is narrower on a phone (RQ-4, D193). */}
                    <details className="group mt-1">
                      <InlineSummary>
                        Details<span className="sr-only"> for {r.id}</span>
                      </InlineSummary>
                      <dl className="mt-1 max-w-md space-y-1.5 text-ink-soft">
                        <div>
                          <dt className="text-xs font-semibold text-muted">Who could be harmed</dt>
                          <dd>{r.harmed}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold text-muted">Warning signal</dt>
                          <dd>{r.signal}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold text-muted">Correction</dt>
                          <dd>{r.correction}</dd>
                        </div>
                      </dl>
                    </details>
                    {editing !== r.id && (
                      <button
                        ref={(el) => {
                          if (el) editButtons.current.set(r.id, el)
                          else editButtons.current.delete(r.id)
                        }}
                        type="button"
                        onClick={() => edit(r.id)}
                        aria-label={`Edit ${r.id}, ${r.description}`}
                        className={cx('mt-1 inline-flex min-h-6 items-center gap-1', TEXT_ACTION)}
                      >
                        Edit
                      </button>
                    )}
                  </td>
                  <td className={cx('px-3 py-3 font-semibold', LEVEL_STYLE[r.likelihood])}>{r.likelihood}</td>
                  <td className={cx('px-3 py-3 font-semibold', LEVEL_STYLE[r.harm])}>{r.harm}</td>
                  <td className="px-3 py-3 text-ink-soft">{r.owner}</td>
                  <td className="whitespace-nowrap px-6 py-3 text-ink-soft">
                    {r.status}
                    <span className="block text-muted">review {formatShortDate(r.reviewDate)}</span>
                  </td>
                </tr>
                {editing === r.id && (
                  <tr className="bg-brand-tint">
                    <td colSpan={5}>
                      <RiskForm
                        risk={r}
                        onCancel={() => setEditing(null)}
                        onSaved={() => {
                          setEditing(null)
                          reload()
                        }}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </Card>
  )
}

type RiskEdit = Pick<RiskDto, 'likelihood' | 'harm' | 'status' | 'lastTest' | 'reviewDate'>

function RiskForm({ risk, onCancel, onSaved }: { risk: RiskDto; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast()
  const { meta } = useAuth()
  const [v, setV] = useState<RiskEdit>({ likelihood: risk.likelihood, harm: risk.harm, status: risk.status, lastTest: risk.lastTest, reviewDate: risk.reviewDate })
  const [busy, setBusy] = useState(false)
  const changes = Object.fromEntries((Object.keys(v) as (keyof RiskEdit)[]).filter((k) => v[k] !== risk[k]).map((k) => [k, v[k]]))
  // A change not yet saved asks before the page changes (UX-03).
  useUnsavedChanges(Object.keys(changes).length > 0)
  const statuses = RISK_STATUSES.includes(risk.status) ? RISK_STATUSES : [risk.status, ...RISK_STATUSES]
  const set = (k: keyof RiskEdit) => (value: string) => setV((x) => ({ ...x, [k]: value }))
  const saveButton = useRef<HTMLButtonElement>(null)
  // A save that fails keeps the edit row open, and focus that fell to the page while it was busy goes back to Save changes.
  useFocusHandoff(true, { busy, onFail: saveButton })
  // Save changes stays enabled unless it is busy: once pressed, a missing or impossible date shows at its field and a form
  // that changes nothing says so, each checked again as the form changes (UX-06). A date is impossible by the server's
  // own rule: a correction test after the current date, or a review before the last test (B11).
  const [checked, setChecked] = useState(false)
  const id = useId()
  const dateFields = { lastTest: useRef<HTMLInputElement>(null), reviewDate: useRef<HTMLInputElement>(null) }
  const focusAfterRender = useFocusAfterRender()
  const rule = v.lastTest && v.reviewDate ? riskDateProblems({ lastTest: v.lastTest, reviewDate: v.reviewDate }, risk, meta.currentDate) : { lastTest: null, reviewDate: null }
  const problems = { lastTest: v.lastTest ? rule.lastTest : 'Choose a date.', reviewDate: v.reviewDate ? rule.reviewDate : 'Choose a date.' }
  const shown = checked ? problems : { lastTest: null, reviewDate: null }
  const nothing = checked && !problems.lastTest && !problems.reviewDate && Object.keys(changes).length === 0 ? 'Nothing to save yet: change at least one field.' : null

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setChecked(true)
    const first = problems.lastTest ? 'lastTest' : problems.reviewDate ? 'reviewDate' : null
    if (first) {
      focusAfterRender(() => dateFields[first].current)
      return
    }
    if (Object.keys(changes).length === 0) return
    setBusy(true)
    try {
      await api(`/risks/${risk.id}`, { method: 'PATCH', body: changes })
      toast(`${risk.id} updated.`)
      onSaved()
    } catch (err) {
      toast(errorText(err, 'The risk could not be saved. Try again.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    // Pinned to the left edge so it stays in view when the table scrolls sideways on a phone. Save changes submits the
    // form, so Enter in a date saves the edit (with two date fields the browser submits only through a submit button).
    <form onSubmit={save} noValidate className="sticky left-0 w-[calc(100vw-3rem)] max-w-5xl px-6 py-4">
      <p className="text-sm font-semibold text-ink">Edit {risk.id}</p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Select label="Likelihood" value={v.likelihood} onChange={set('likelihood')} options={LEVELS.map((l) => ({ value: l, label: l }))} autoFocus />
        <Select label="Harm" value={v.harm} onChange={set('harm')} options={LEVELS.map((l) => ({ value: l, label: l }))} />
        <Select label="Status" value={v.status} onChange={set('status')} options={statuses.map((s) => ({ value: s, label: s }))} />
        <DateField ref={dateFields.lastTest} label="Last correction test" value={v.lastTest} max={meta.currentDate} onChange={set('lastTest')} prefix={id} field="lastTest" message={shown.lastTest} />
        <DateField ref={dateFields.reviewDate} label="Review date" value={v.reviewDate} min={v.lastTest || undefined} onChange={set('reviewDate')} prefix={id} field="reviewDate" message={shown.reviewDate} />
      </div>
      <FormError message={nothing} className="mt-4" />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button ref={saveButton} type="submit" size="sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** A required date in the risk editor, with its message under it while it is missing or impossible. */
function DateField({
  label,
  value,
  min,
  max,
  onChange,
  prefix,
  field,
  message,
  ref,
}: {
  label: string
  value: string
  min?: string
  max?: string
  onChange: (v: string) => void
  prefix: string
  field: string
  message: string | null
  ref?: Ref<HTMLInputElement>
}) {
  return (
    // The field and its message share a grid cell.
    <div>
      <label className="flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
        {label}
        <input ref={ref} type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} required className={cx(INPUT, 'h-11 sm:h-10')} {...invalidProps(prefix, field, message)} />
      </label>
      <FieldError prefix={prefix} field={field} message={message} alert />
    </div>
  )
}

// ---------------------------------------------------------------- disclosure summaries

function BlockSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="flex cursor-pointer list-none items-center gap-2 px-6 py-4 text-sm font-semibold text-ink transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
      <ChevronRight className="h-4 w-4 text-muted transition-transform group-open:rotate-90" aria-hidden />
      {children}
    </summary>
  )
}

function InlineSummary({ children }: { children: ReactNode }) {
  return (
    <summary className={cx('inline-flex min-h-6 cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden', TEXT_ACTION)}>
      <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden />
      {children}
    </summary>
  )
}
