import { useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { AlertTriangle, Flag, ThumbsDown, ThumbsUp } from 'lucide-react'
import type { AnswerDto, Confidence, DiscussionDto, ResultLine, ReviewOutcome, ShownAssessment } from '../../types'
import { api, ApiError } from '../../lib/api'
import { formatChange, formatDate, formatRange, quarterLabel } from '../../lib/format'
import { useUnsavedChanges } from '../../lib/unsaved'
import { wholeDates } from '../../lib/wholeDates'
import { FieldError, invalidProps, useFocusAfterRender } from './fields'
import { Button, buttonColors, Chip, cx, Eyebrow, TOGGLE_ON, useFocusHandoff } from './primitives'
import { useToast } from './Toast'

/** A verdict or state as Gallup labels it: the words on a flat tint, no icon. Callers may still pass a size. */
export function VerdictBadge({ a }: { a: ShownAssessment; size?: 'sm' | 'md' }) {
  if (a.state === 'verdict' && a.label) {
    const tone = ({ 'Meaningful improvement': 'brand', 'No meaningful change': 'neutral', 'Mixed result': 'caution', Decline: 'danger' } as const)[a.label]
    return <Chip tone={tone}>{a.label}</Chip>
  }
  const tone = ({ verdict: 'outline', descriptive: 'outline', 'not-reportable': 'outline', unreliable: 'outline', 'not-carried-out': 'caution', 'completion-unknown': 'caution', stopped: 'outline' } as const)[a.state]
  return <Chip tone={tone}>{a.stateLabel}</Chip>
}

export function TierBadge({ a }: { a: ShownAssessment }) {
  return (
    <span className="whitespace-nowrap text-xs font-semibold text-ink-soft">
      Tier {a.tier} <span className="font-normal text-muted">· {a.tierName}</span>
    </span>
  )
}

const LEVELS: Confidence[] = ['Low', 'Moderate', 'High']
/** The meter's three bars, rising 4 px a step from 10 px. */
const BAR_HEIGHTS = ['h-2.5', 'h-3.5', 'h-4.5']
/** `sm` keeps the label below the verdict's weight in result rows. */
export function ConfidenceMeter({ confidence, showLabel = true, size = 'md' }: { confidence?: Confidence; showLabel?: boolean; size?: 'sm' | 'md' }) {
  if (!confidence) return <span className="text-xs text-muted">No confidence level: no verdict</span>
  const n = LEVELS.indexOf(confidence) + 1
  return (
    <span className="inline-flex items-center gap-2" aria-label={`${confidence} confidence`}>
      <span className="flex items-end gap-0.75" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cx('w-1.25', BAR_HEIGHTS[i - 1], i <= n ? 'bg-ink' : 'bg-line-strong')} />
        ))}
      </span>
      {showLabel && <span className={cx('whitespace-nowrap font-semibold', size === 'sm' ? 'text-xs text-ink-soft' : 'text-sm text-ink')}>{confidence} confidence</span>}
    </span>
  )
}

export function ResultLineRow({ line, descriptive }: { line: ResultLine; descriptive: boolean }) {
  return (
    // On phones the figure sits under its description instead of squeezing it into a narrow column.
    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-1 py-3 sm:grid-cols-[1fr_auto] @max-[40rem]/ask:grid-cols-1">
      <div>
        <Eyebrow>{line.role}</Eyebrow>
        <p className="mt-0.5 text-base font-semibold text-ink @max-[40rem]/ask:text-sm">{line.measureName}</p>
        {/* A verdict's tier line names what it is compared with, so its lines give only the range (ask-05, D193). */}
        <p className="mt-0.5 text-sm text-ink-soft">
          {descriptive && 'Change since the baseline · '}
          <span className="whitespace-nowrap">
            {descriptive ? 'likely range' : 'Likely range'} <span className="tabular">{formatRange(line.low, line.high, line.decimals)}</span>
          </span>
        </p>
        {(line.matchedSimilarTeams || line.matchedBroaderTrend) && (
          <p className="mt-1 text-sm text-caution">
            Before/after alone: <span className="tabular">{formatChange(line.beforeAfter, line.decimals, line.unit)}</span>. {line.matchedSimilarTeams ? 'The change matched similar teams.' : 'Other teams moved the same way.'}
          </p>
        )}
      </div>
      <div className="sm:text-right @max-[40rem]/ask:text-left">
        <p className="tabular font-serif text-2xl font-semibold leading-none text-ink @max-[40rem]/ask:text-xl">{formatChange(line.estimate, line.decimals, line.unit)}</p>
        {!descriptive && (
          <p className="mt-1 text-xs font-semibold text-ink-soft">
            {line.direction === 'no meaningful change' ? 'No meaningful change' : line.direction === 'improved' ? 'Meaningful improvement' : 'Meaningful decline'}
          </p>
        )}
      </div>
    </div>
  )
}

/** Who phrased an explanation of the fixed results: the AI (checked), the rules, or a reviewer's correction (FR-21, FR-23). */
export function explanationSourceLabel(source: AnswerDto['explanationSource']) {
  if (source === 'ai') return 'AI-written · passed the answer check'
  if (source === 'reviewer') return 'Reviewer-corrected explanation'
  return 'Rule-based explanation'
}

/**
 * `source={null}` leaves out the source line, where every explanation is the rules' own (the intervention page); `kicker`
 * replaces the Verdict or Result pre-title, as Ask names the team and intervention there (D193).
 */
export function VerdictCard({ a, source = 'rule-based', kicker, ref }: { a: ShownAssessment; source?: AnswerDto['explanationSource'] | null; kicker?: string; ref?: Ref<HTMLDivElement> }) {
  const descriptive = a.state !== 'verdict' || !!a.paused
  // A focus item or outcome corrected more than 14 days after logging is shown beside the assessed ones, as exploratory:
  // its range, no label (FR-03, home-6). The engagement score and Q00, exploratory for most results, stay on Team results.
  const corrected = (a.exploratory ?? []).filter((l) => l.measure !== 'engagement' && l.measure !== 'Q00')
  return (
    // In Ask's narrow window the card opens onto the chat column, under the 3 px rule its result block starts with, never a
    // box inside the window's frame (D168); everywhere else it is the bordered card.
    <div ref={ref} className="border border-line bg-canvas @max-[40rem]/ask:border-0">
      <div className="px-6 py-5 @max-[40rem]/ask:p-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-xs font-semibold text-muted">{kicker ?? (a.state === 'verdict' && !a.paused ? 'Verdict' : 'Result')}</p>
          <TierBadge a={a} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-serif text-3xl leading-tight @max-[40rem]/ask:text-2xl">{a.stateLabel}</h2>
          {a.confidence && <ConfidenceMeter confidence={a.confidence} />}
        </div>
        {a.matchedSimilarTeams && <p className="mt-2 text-sm font-semibold text-caution">Change matched similar teams.</p>}
        {a.matchedBroaderTrend && <p className="mt-2 text-sm font-semibold text-caution">Change matched the broader trend.</p>}
        {/* An empty explanation (a not-reportable result on the intervention page, whose panel states why) draws no text (D193). */}
        {a.explanation && <p className="mt-3 max-w-xl text-pretty text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{wholeDates(a.explanation)}</p>}
        {a.explanation && source && <p className="mt-2 text-xs text-muted">{explanationSourceLabel(source)}</p>}
      </div>
      {(a.lines.length > 0 || corrected.length > 0) && (
        <div className="divide-y divide-line border-t border-line px-6 @max-[40rem]/ask:mt-3 @max-[40rem]/ask:px-0">
          {a.lines.map((l) => (
            <ResultLineRow key={l.measure} line={l} descriptive={descriptive} />
          ))}
          {corrected.map((l) => (
            <ResultLineRow key={`exploratory-${l.measure}`} line={l} descriptive />
          ))}
        </div>
      )}
      {/* When both gray footers show, a 1 px white seam parts them: a rule between two panels, not a line on a filled one. */}
      {a.confidenceReasons.length > 0 && (
        <div className="bg-surface px-6 py-4 [&+&]:border-t [&+&]:border-canvas @max-[40rem]/ask:mt-3 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3">
          <p className="mb-2 text-xs font-semibold text-muted">Why confidence was lowered</p>
          <ul className="space-y-1 text-pretty text-sm text-ink-soft">
            {a.confidenceReasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {a.missing.length > 0 && (
        <div className="bg-surface px-6 py-4 [&+&]:border-t [&+&]:border-canvas @max-[40rem]/ask:mt-3 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3">
          <p className="mb-2 text-xs font-semibold text-muted">What is missing</p>
          <ul className="space-y-1 text-pretty text-sm text-ink-soft">
            {a.missing.map((m) => (
              <li key={m}>{wholeDates(m)}</li>
            ))}
          </ul>
          {a.earliestVerdictDate && (
            <p className="mt-2 text-sm font-semibold text-ink">
              Earliest verdict date: <span className="whitespace-nowrap">{formatDate(a.earliestVerdictDate)}</span>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** FR-08: the rules' next step, with an optional way to act on it (the step's own links from shared/links.ts, R-12, A2). */
export function NextStepCard({ a, action }: { a: Pick<ShownAssessment, 'nextStep' | 'nextStepReason'>; action?: ReactNode }) {
  return (
    <div className="border-l-3 border-brand bg-brand-tint px-5 py-4 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3">
      <p className="text-xs font-semibold text-muted">Recommended next step</p>
      <p className="mt-1 text-balance font-serif text-xl font-semibold leading-snug text-ink @max-[40rem]/ask:text-lg">{a.nextStep}</p>
      <p className="mt-1 max-w-xl text-pretty text-sm text-ink-soft">{wholeDates(a.nextStepReason)} The manager and team decide.</p>
      {action && <div className="no-print mt-3">{action}</div>}
    </div>
  )
}

export function CaveatsList({ a }: { a: ShownAssessment }) {
  return (
    <ul className="space-y-2 text-sm leading-relaxed text-ink-soft">
      {a.caveats.map((c) => (
        <li key={c} className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
          {c}
        </li>
      ))}
    </ul>
  )
}

/** FR-14: the two review questions and the first three Gallup discussion-question paragraphs for the focus item, in order, attributed. */
export function DiscussionQuestions({ discussion, reviewQuestions, notice }: { discussion: DiscussionDto; reviewQuestions: string[]; notice: string }) {
  return (
    <div>
      <p className="text-sm leading-relaxed text-ink-soft">
        For the team review on <span translate="no">{discussion.item.id}</span> {discussion.item.name}, start with the two review questions:
      </p>
      <ol className="mt-3 space-y-2">
        {reviewQuestions.map((q, i) => (
          <li key={q} className="flex gap-3 text-base text-ink @max-[40rem]/ask:text-sm">
            <span className="font-serif text-lg font-semibold leading-6 text-ink-soft @max-[40rem]/ask:text-base">{i + 1}</span>
            <span className="font-serif italic">&ldquo;{q}&rdquo;</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-sm font-semibold text-ink">
        Then discuss <span translate="no">{discussion.item.id}</span>:
      </p>
      <ul className="mt-2 space-y-2 text-sm leading-relaxed text-ink-soft">
        {discussion.paragraphs.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-muted">{notice}</p>
    </div>
  )
}

/** The shortest flag reason the server takes. */
const FLAG_REASON_MIN = 3

/** A flag's outcome once a reviewer has looked at the answer, in the words of the notice that leads here. */
const REVIEWED: Record<ReviewOutcome, string> = { Confirmed: 'A reviewer confirmed this answer', Corrected: 'A reviewer corrected its explanation', Retracted: 'A reviewer retracted this answer' }

/**
 * Rate or flag an answer (FR-22). A reopened answer starts from the asker's earlier rating and flag, and a flagged one
 * shows the review's outcome and the reviewer's note once the review is made, so the flagger sees it on the answer too.
 */
export function RateFlag({ answerId, rating = null, flagged: wasFlagged = false, review = null }: { answerId: number; rating?: 'helpful' | 'not-helpful' | null; flagged?: boolean; review?: AnswerDto['review'] }) {
  const toast = useToast()
  const [rated, setRated] = useState<'up' | 'down' | null>(rating === 'helpful' ? 'up' : rating === 'not-helpful' ? 'down' : null)
  const [flagging, setFlagging] = useState(false)
  const [reason, setReason] = useState('')
  // A reason typed into the open flag form asks before the page changes, until the flag is sent (UX-03).
  useUnsavedChanges(flagging && reason.trim() !== '')
  const [flagged, setFlagged] = useState(wasFlagged)
  // Set while a rating or flag request runs, so a second tap or click is ignored instead of sent again (UX-12). The
  // pressed button stays enabled, so keyboard focus stays on it.
  const sending = useRef(false)
  const [sendingFlag, setSendingFlag] = useState(false)
  // Send flag is disabled only while the reason is empty; a shorter reason than the server takes is explained under the
  // box until it is long enough (UX-06).
  const [reasonChecked, setReasonChecked] = useState(false)
  const reasonField = useRef<HTMLInputElement>(null)
  const focusAfterRender = useFocusAfterRender()
  const fieldId = `flag-${answerId}`
  const reasonProblem = reasonChecked && reason.trim().length < FLAG_REASON_MIN ? `Give a reason of at least ${FLAG_REASON_MIN} characters.` : null
  const flagButton = useRef<HTMLButtonElement>(null)
  const flaggedNote = useRef<HTMLSpanElement>(null)
  // A sent flag replaces Flag with a reason and its form with "Flagged for review", which takes focus (A11Y-01).
  useFocusHandoff(flagging, { onClose: () => flaggedNote.current ?? flagButton.current })
  // The form opens afresh each time, as the library editor does: no reason, and no message until Send flag (K3).
  const toggleFlagging = () => {
    if (!flagging) {
      setReason('')
      setReasonChecked(false)
    }
    setFlagging(!flagging)
  }

  const rate = async (helpful: boolean) => {
    if (sending.current) return
    sending.current = true
    try {
      await api(`/answers/${answerId}/rate`, { body: { helpful } })
      setRated(helpful ? 'up' : 'down')
      toast('Thanks for the rating.')
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The rating could not be saved. Try again.', 'error')
    } finally {
      sending.current = false
    }
  }
  const flag = async (e: FormEvent) => {
    e.preventDefault()
    if (sending.current || !reason.trim()) return
    if (reason.trim().length < FLAG_REASON_MIN) {
      setReasonChecked(true)
      focusAfterRender(() => reasonField.current)
      return
    }
    sending.current = true
    setSendingFlag(true)
    try {
      const r = await api<{ message: string }>(`/answers/${answerId}/flag`, { body: { reason } })
      setFlagged(true)
      setFlagging(false)
      toast(r.message)
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'The flag could not be saved. Try again.', 'error')
    } finally {
      sending.current = false
      setSendingFlag(false)
    }
  }
  return (
    <div className="no-print text-sm text-ink-soft">
      <div className="flex flex-wrap items-center gap-2">
        <span>Was this answer helpful?</span>
        <button onClick={() => rate(true)} aria-pressed={rated === 'up'} className={cx('inline-flex h-8 w-8 items-center justify-center rounded-sm border transition-colors max-sm:size-11', rated === 'up' ? TOGGLE_ON : 'border-line-strong hover:border-ink-soft active:border-ink-soft active:bg-surface')} aria-label="Helpful">
          <ThumbsUp className="h-4 w-4" />
        </button>
        <button onClick={() => rate(false)} aria-pressed={rated === 'down'} className={cx('inline-flex h-8 w-8 items-center justify-center rounded-sm border transition-colors max-sm:size-11', rated === 'down' ? TOGGLE_ON : 'border-line-strong hover:border-ink-soft active:border-ink-soft active:bg-surface')} aria-label="Not helpful">
          <ThumbsDown className="h-4 w-4" />
        </button>
        {flagged ? (
          <span ref={flaggedNote} className="ml-1 inline-flex items-center gap-1.5 font-semibold text-ink">
            <Flag className="h-3.5 w-3.5" /> {review ? REVIEWED[review.status] : 'Flagged for review'}
          </span>
        ) : (
          <button
            ref={flagButton}
            onClick={toggleFlagging}
            className={cx('inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 max-sm:h-11 text-2xs font-medium uppercase tracking-kicker transition-colors aria-expanded:bg-brand-tint sm:ml-1', buttonColors('ghost'))}
            aria-expanded={flagging}
          >
            <Flag className="h-3.5 w-3.5" /> Flag with a reason
          </button>
        )}
      </div>
      {flagged && review?.note && (
        <p className="mt-2 break-words leading-relaxed">
          <span className="font-semibold text-ink">Reviewer’s note:</span> {review.note}
        </p>
      )}
      {flagging && (
        // A form, so Enter in the reason sends the flag.
        <form onSubmit={flag} noValidate className="mt-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={fieldId}>
              Reason for the flag
            </label>
            <input
              ref={reasonField}
              id={fieldId}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              required
              autoComplete="off"
              placeholder="What looks wrong?"
              className="h-8 min-w-60 flex-1 max-sm:h-11 rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-2 text-base text-ink transition-colors placeholder:text-muted focus:border-focus aria-[invalid=true]:border-danger sm:text-sm"
              {...invalidProps(fieldId, 'reason', reasonProblem)}
            />
            <Button type="submit" size="sm" className="max-sm:h-11" disabled={!reason.trim()}>
              {sendingFlag ? 'Sending…' : 'Send flag'}
            </Button>
          </div>
          <FieldError prefix={fieldId} field="reason" message={reasonProblem} alert />
        </form>
      )}
    </div>
  )
}

/** FR-10: show-your-work view. Every number on the verdict traces to this list. */
export function ShowYourWork({ a }: { a: ShownAssessment }) {
  const w = a.showYourWork
  const rows: [string, string][] = [
    ['Data', w.data.join(' ')],
    ['Baseline', w.baseline],
    ['After quarters', w.afterQuarters],
    ['Season pairing', a.plan.after.map((x) => `${quarterLabel(x)} vs ${quarterLabel(a.plan.pairs[x] ?? '')}`).join('; ') || 'Not applicable yet'],
    ['Comparison group', w.comparison],
    ['Method', w.method],
    ['Completion', a.completion],
    ['Confidence reasons', w.confidenceReasons.length ? w.confidenceReasons.join('; ') : a.confidence ? 'No caution flags' : 'Not applicable'],
    ['Overlaps', w.overlaps.length ? w.overlaps.join('; ') : 'None'],
    ['Rule version', w.ruleVersion],
    // The rules give no sentence for a result that can never get a verdict (stopped, not reportable, dates unreliable), so
    // the fallback names the final verdict only for one (home-2).
    ['What would change the result', w.whatWouldChange.join(' ') || (a.isFinal ? 'This is the final verdict; it changes only if the underlying data is corrected.' : 'Nothing: no verdict is possible for this result.')],
  ]
  return (
    <dl className="divide-y divide-line text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[200px_1fr] sm:gap-4 @max-[40rem]/ask:grid-cols-1 @max-[40rem]/ask:gap-1">
          <dt className="font-semibold text-ink">{k}</dt>
          <dd className="text-ink-soft">{wholeDates(v)}</dd>
        </div>
      ))}
    </dl>
  )
}
