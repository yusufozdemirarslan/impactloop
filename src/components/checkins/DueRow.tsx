import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { daysBetween } from '../../../shared/dates'
import { CHECK_IN_RESPONSES, type CheckInResponse, type CheckInRowDto } from '../../types'
import { formatDate, plural } from '../../lib/format'
import { Button, Chip, cx, moveFocus } from '../ui/primitives'

/** A check-in recorded on this visit: its row stays in place with Undo until the page is left (R-02). */
export interface Recorded {
  response: CheckInResponse
  late: boolean
}

/** What each one-tap answer means (PRD FR-03). */
export const MEANING: Record<CheckInResponse, string> = {
  'Done as planned': '80% or more of the plan',
  'Partly done': '50% to 79%',
  'Not done': 'under 50%',
}

// The page lays this row out by the screen. Inside Loopy (the @container/ask window, D168) the window's width decides:
// from md a 400 px window would otherwise get the page's side-by-side row. These classes only ever apply inside it.
const IN_NARROW_WINDOW = 'md:@max-[40rem]/ask:flex-col md:@max-[40rem]/ask:items-stretch md:@max-[40rem]/ask:gap-3'

/** One check-in to answer, on the Check-ins page and in Loopy's answers (F6). `card` takes the place of the three answers. */
export function DueRow({
  row,
  currentDate,
  sending,
  recorded,
  highlighted,
  onRecord,
  onUndo,
  card,
  note,
  receipt,
}: {
  row: CheckInRowDto
  currentDate: string
  sending?: CheckInResponse | 'undo'
  recorded?: Recorded
  highlighted: boolean
  onRecord: (response: CheckInResponse) => void
  onUndo?: () => void
  card?: ReactNode
  /** Said after the due date: the quarter briefing's on-time state (C2). */
  note?: string
  /** Loopy's receipt after an Undo or a Cancel on the row's card (X9), under the due date; the Check-ins page and TeamBrief pass none. */
  receipt?: ReactNode
}) {
  const { intervention: iv } = row
  const busy = sending !== undefined
  // The tapped control disappears, so focus moves to its replacement instead of falling to the page: Undo after
  // an answer, the answers group (not an answer, which one key press would record) after Undo. A card sees to its own.
  const undoRef = useRef<HTMLButtonElement>(null)
  const recordedRef = useRef<HTMLParagraphElement>(null)
  const answersRef = useRef<HTMLDivElement>(null)
  const replaced = !!recorded || !!card
  const shown = useRef(replaced)
  useEffect(() => {
    if (shown.current === replaced) return
    shown.current = replaced
    // With no Undo (the review meeting once its results show, E2), focus goes to what was recorded.
    if (recorded) moveFocus(undoRef.current ?? recordedRef.current)
    else if (!card) answersRef.current?.focus()
  }, [replaced, recorded, card])
  return (
    <li
      data-highlight={highlighted || undefined}
      aria-current={highlighted || undefined}
      // A marked row gets the brand bar used for next steps; the tint alone is too faint to find.
      className={cx(
        'flex flex-col gap-4 py-5 @min-[0px]/ask:px-0 @min-[0px]/ask:py-3',
        card ? 'md:gap-3' : cx('md:flex-row md:items-center md:justify-between md:gap-6', IN_NARROW_WINDOW),
        highlighted ? 'border-l-3 border-l-brand bg-brand-tint pl-5.25 pr-6' : 'px-6',
      )}
    >
      <div className="min-w-0">
        {/* The overdue count always takes its own line, so every row has the same shape. */}
        <p className="grid grid-cols-[auto_1fr] items-baseline gap-x-1 gap-y-1">
          <Link to={`/interventions/${iv.id}`} className="min-w-0 break-words text-base font-semibold @max-[40rem]/ask:text-sm">
            {iv.typeLabel}
          </Link>
          {/* On one line: where the name wraps on a narrow phone, the team keeps its own width beside it (E2E-10). */}
          <span className="whitespace-nowrap text-sm text-ink-soft">· {iv.teamName}</span>
          {row.overdue && !recorded && (
            <Chip tone="caution" className="col-span-2 justify-self-start">
              {plural(daysBetween(row.dueDate, currentDate), 'day')} overdue
            </Chip>
          )}
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          Due {formatDate(row.dueDate)}
          {note && `: ${note}`}
        </p>
        {receipt}
      </div>
      {card ? (
        card
      ) : recorded ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 md:shrink-0 md:justify-end">
          <p ref={recordedRef} className="inline-flex items-center gap-1.5 text-sm text-ink">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
            Recorded: <span className="font-semibold">{recorded.response}</span>
          </p>
          {recorded.late && (
            <Chip tone="caution">
              Late
            </Chip>
          )}
          {onUndo && (
            <Button ref={undoRef} variant="ghost" size="sm" disabled={busy} onClick={onUndo} aria-label={`Undo the check-in due ${formatDate(row.dueDate)} for ${iv.typeLabel}, ${iv.teamName}`}>
              {sending === 'undo' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Undo
            </Button>
          )}
        </div>
      ) : (
        // The three answers look alike, so none is nudged (R-02); phones show them side by side, wrapping long labels.
        <div
          ref={answersRef}
          tabIndex={-1}
          role="group"
          // One intervention can have several check-ins due, so each name carries its due date.
          aria-label={`Record the check-in due ${formatDate(row.dueDate)} for ${iv.typeLabel}, ${iv.teamName}`}
          aria-busy={busy}
          className="grid grid-cols-3 gap-2 outline-offset-4 md:flex md:shrink-0 md:@max-[40rem]/ask:grid"
        >
          {CHECK_IN_RESPONSES.map((r) => (
            <Button
              key={r}
              variant="secondary"
              disabled={busy}
              onClick={() => onRecord(r)}
              className="max-md:h-auto max-md:min-h-11 max-md:whitespace-normal max-md:px-2 max-md:leading-tight md:h-8 md:px-3 md:@max-[40rem]/ask:h-auto md:@max-[40rem]/ask:min-h-8 md:@max-[40rem]/ask:py-1.5 md:@max-[40rem]/ask:whitespace-normal md:@max-[40rem]/ask:px-2 md:@max-[40rem]/ask:leading-tight"
            >
              {sending === r && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
              {r}
            </Button>
          ))}
        </div>
      )}
    </li>
  )
}
