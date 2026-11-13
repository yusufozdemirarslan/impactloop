import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Info, PauseCircle } from 'lucide-react'
import { CHECK_IN_RESPONSES, type AnswerVerdict, type CheckInResponse, type CheckInRowDto, type CheckInsDto, type PendingActionDto } from '../../types'
import { api, ApiError, useApi } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { refusalOf, type Refusal } from '../../lib/refusals'
import { ACTIONS_PAUSED } from '../../../shared/actions'
import { byAgendaDue } from '../../../shared/briefing'
import { DueRow, MEANING } from '../checkins/DueRow'
import { useAuth } from '../layout/AuthContext'
import { Button, moveFocus, TextLink } from '../ui/primitives'
import { CardAlert, LINK_TARGET, ProposalCard } from './ProposalCard'

// A1: an answer's open check-ins, answered inside Loopy. Rows come live from the Check-ins page's route, never from a
// stored answer. A tap only makes a card (POST /api/ask/actions); that card's Confirm records the one check-in.

/** What this visit has done with one check-in under one answer: its card and its note belong to the answer that tapped it. */
interface Slot {
  row: CheckInRowDto
  answerId: number
  tapped?: CheckInResponse
  answer?: CheckInResponse
  action?: PendingActionDto
  refusal?: Refusal
  recorded?: boolean
  /** The receipt the row shows after an Undo or a Cancel on its card (X9), until its next tap. */
  said?: string
}

/** Which rows a place shows: an answer's card, its own entry's (sameEntry); Loopy's agenda (C1), every due row. */
type RowMatch = (row: CheckInRowDto) => boolean

/** An answer card's own rows. Ids are reused after a reset, so a row must match the answer's intervention, team and type. */
const sameEntry =
  (v: AnswerVerdict): RowMatch =>
  (r) =>
    r.intervention.id === v.interventionId && r.intervention.teamId === v.teamId && r.intervention.typeLabel === v.typeLabel

/** The slots of the agenda's rows (C1): an id no answer has, so its cards and notes stay its own. */
export const AGENDA_ROWS = -1
/** The slots of the quarter briefing's rows (C2), as the agenda's. Loopy's local turns number their own below both. */
export const BRIEFING_ROWS = -2
const everyRow: RowMatch = () => true

interface RowsValue {
  data: CheckInsDto
  rowsFor(match: RowMatch, answerId: number): CheckInRowDto[]
  slots: Record<string, Slot>
  /** The newest receipt (X9), by its slot's key, for the polite line of the block that shows its row. */
  said: { key: string; text: string; n: number } | null
  madeNow(actionId: string): boolean
  tap(row: CheckInRowDto, response: CheckInResponse, answerId: number): void
  /** A3: cards the server made from a sentence, each in its row's place as a tap's card would be. */
  place(placed: Placed[], answerId: number): void
  /** `keep`: the row is still open, so it stays put until the list next loads; `said`: its receipt (X9), kept with it. */
  close(key: string, keep: boolean, said?: string): void
  settle(key: string, action: PendingActionDto): void
  askAgain(question: string): void
}

type Placed = { row: CheckInRowDto; action: PendingActionDto }
const Ctx = createContext<RowsValue | null>(null)
const slotKey = (answerId: number, rowId: number) => `${answerId}:${rowId}`

export function CheckInRowsProvider({ need, visit, onAskAgain, children }: { need: boolean; visit: number; onAskAgain: (question: string) => void; children: ReactNode }) {
  const { user } = useAuth()
  const state = useApi<CheckInsDto>(need ? '/check-ins' : null, { recall: false, live: true })
  const { data, reload } = state
  const [slots, setSlots] = useState<Record<string, Slot>>({})
  // `n` makes each receipt a new node, so the same words twice are announced twice (A2).
  const [said, setSaid] = useState<{ key: string; text: string; n: number } | null>(null)
  const receipts = useRef(0)
  // Once heard, the polite line empties; the row keeps the visible receipt, so browsing, a reveal or a remount never reads it again (A1).
  useEffect(() => {
    if (!said) return
    const t = window.setTimeout(() => setSaid(null), 5000)
    return () => window.clearTimeout(t)
  }, [said])
  const tapping = useRef(new Set<string>())
  // The card a tap has just made takes focus as it appears, never when it mounts again later.
  const justMade = useRef<string | null>(null)
  useEffect(() => {
    justMade.current = null
  }, [slots])

  const seenVisit = useRef(visit)
  useEffect(() => {
    if (visit === seenVisit.current) return
    seenVisit.current = visit
    if (need) reload()
  }, [visit])

  // A row kept for a moment by close(id, true) has served its turn once the list has loaded, unless it holds a receipt
  // and is still due (X9).
  useEffect(() => setSlots((s) => Object.fromEntries(Object.entries(s).filter(([, x]) => x.action || x.refusal || x.tapped || (x.said && data?.due.some((r) => r.id === x.row.id))))), [data])

  const value = useMemo<RowsValue | null>(() => {
    if (!data) return null
    const put = (key: string, slot: Slot | null) =>
      setSlots((s) => {
        const next = { ...s }
        if (slot) next[key] = slot
        else delete next[key]
        return next
      })
    return {
      data,
      slots,
      said,
      madeNow: (actionId) => justMade.current === actionId,
      rowsFor(same, answerId) {
        const byId = new Map<number, CheckInRowDto>()
        for (const s of Object.values(slots)) if (s.answerId === answerId && same(s.row)) byId.set(s.row.id, s.row)
        // A row recorded on this visit stays only under the answer that recorded it, even while the list still holds it.
        const recorded = new Set(Object.values(slots).filter((s) => s.recorded).map((s) => s.row.id))
        for (const r of data.due) if (same(r) && !recorded.has(r.id)) byId.set(r.id, r)
        return [...byId.values()].sort(answerId === AGENDA_ROWS ? byAgendaDue : (a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)
      },
      tap(row, response, answerId) {
        const key = slotKey(answerId, row.id)
        if (tapping.current.has(key)) return
        tapping.current.add(key)
        // The next answer clears the receipt.
        setSaid(null)
        put(key, { row, answerId, tapped: response })
        api<{ action: PendingActionDto }>('/ask/actions', { body: { kind: 'check-in.record', input: { checkInId: row.id, response } } })
          .then(({ action }) => {
            justMade.current = action.id
            put(key, { row, answerId, action })
          })
          .catch((e: unknown) => {
            put(key, { row, answerId, answer: response, refusal: refusalOf(e, user.role) })
            if (e instanceof ApiError && e.status === 409) reload()
          })
          .finally(() => tapping.current.delete(key))
      },
      place: (placed, answerId) => setSlots((s) => ({ ...s, ...Object.fromEntries(placed.map(({ row, action }) => [slotKey(answerId, row.id), { row, answerId, action }])) })),
      close: (key, keep, text) => {
        setSlots((s) => {
          const next = { ...s }
          const slot = next[key]
          if (keep && slot) next[key] = { row: slot.row, answerId: slot.answerId, said: text }
          else delete next[key]
          return next
        })
        if (text) setSaid({ key, text, n: ++receipts.current })
      },
      settle: (key, action) => setSlots((s) => (s[key] ? { ...s, [key]: { ...s[key], action, recorded: action.status === 'done' } } : s)),
      askAgain: onAskAgain,
    }
  }, [data, slots, said, user.role])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** The live rows for one answer's result card, or null until the list has loaded (and whenever it could not). */
export function useCheckInRows(v: AnswerVerdict, answerId: number) {
  const c = useContext(Ctx)
  return c ? { answerable: c.data.answerInLoopy, rows: c.rowsFor(sameEntry(v), answerId) } : null
}

/** How many rows the agenda shows (C1): the due ones and any it has a card or note for, so the last one recorded keeps its receipt. */
export function useAgendaRowCount() {
  const c = useContext(Ctx)
  return c ? c.rowsFor(everyRow, AGENDA_ROWS).length : 0
}

/** A card still on its way (S3) has no answer to keep a check-in's card under, so it shows no rows, only the link. */
export function WithoutCheckInRows({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={null}>{children}</Ctx.Provider>
}

/** The refusal of a tap: no card exists, so it takes the row's place until the reader chooses again. */
function TapRefusal({ refusal, title, form, onRetry, onAgain }: { refusal: Refusal; title: string; form: string; onRetry: () => void; onAgain: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => moveFocus(box.current), [])
  return (
    <div>
      <CardAlert ref={box} refusal={{ ...refusal, step: refusal.step.action === 'again' ? { ...refusal.step, action: null } : refusal.step }} form={form} title={title} onRetry={onRetry} />
      <Button variant="secondary" size="sm" className="mt-3 max-sm:h-11 max-sm:w-full" onClick={onAgain} aria-label={`Choose an answer again: ${title}`}>
        Choose an answer again
      </Button>
    </div>
  )
}

/**
 * `v`: an answer card's own rows, with "Ask again" once one is recorded; `ids`: those rows only, as the briefing (C2) and a
 * typed check-in (N1) name them; neither: every due row, as the agenda shows them (C1). `placed`: cards a catch-up
 * sentence made (A3), shown once in their rows' places.
 */
export function InlineCheckIns({ v, ids, answerId, question, noteOf, placed }: { v?: AnswerVerdict; ids?: number[]; answerId: number; question?: string; noteOf?: (row: CheckInRowDto) => string; placed?: Placed[] }) {
  const c = useContext(Ctx)
  const { meta } = useAuth()
  const place = useRef<HTMLDivElement>(null)
  const seeded = useRef(false)
  useEffect(() => {
    if (!c || !placed?.length || seeded.current) return
    seeded.current = true
    c.place(placed, answerId)
  }, [c])
  const match: RowMatch = v ? sameEntry(v) : ids ? (r) => ids.includes(r.id) : everyRow
  const count = c ? c.rowsFor(match, answerId).length : 0
  // A row that leaves the list with focus in it (recorded elsewhere) hands focus to this block, not the page.
  const lastCount = useRef(count)
  useEffect(() => {
    if (count < lastCount.current && (!document.activeElement || document.activeElement === document.body)) moveFocus(place.current)
    lastCount.current = count
  }, [count])
  if (!c) return null
  // I5: while reviewers pause Loopy's actions, a row offers no answers, whose cards would all be refused; one that holds a
  // card keeps it, and the Check-ins page is the way on.
  const paused = meta.modes.pauseActions
  const all = c.rowsFor(match, answerId)
  const rows = paused ? all.filter((r) => c.slots[slotKey(answerId, r.id)]) : all
  const recordedHere = question !== undefined && rows.some((r) => c.slots[slotKey(answerId, r.id)]?.recorded)
  return (
    <div ref={place} className="space-y-3">
      {/* Mounted empty, so a receipt is heard as it arrives (X9); a div, as an empty p would show in the ARIA tree. */}
      <div className="sr-only" aria-live="polite">
        {c.said && rows.some((r) => slotKey(answerId, r.id) === c.said!.key) && <span key={c.said.n}>{c.said.text}</span>}
      </div>
      {paused && all.length > rows.length && (
        <div className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
          <PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <div className="min-w-0">
            <p>{ACTIONS_PAUSED}</p>
            <TextLink to="/check-ins" className={LINK_TARGET}>
              Go to check-ins
            </TextLink>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted">The two review questions</p>
          <ol className="mt-1 space-y-0.5 text-sm text-ink">
            {c.data.reviewQuestions.map((q, i) => (
              <li key={q}>
                {i + 1}. &ldquo;{q}&rdquo;
              </li>
            ))}
          </ol>
          <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink-soft">
            {CHECK_IN_RESPONSES.map((r) => (
              <div key={r}>
                <dt className="inline font-semibold text-ink">{r}</dt> <dd className="inline whitespace-nowrap">{MEANING[r]}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-1 divide-y divide-line">
            {rows.map((row) => {
              const key = slotKey(answerId, row.id)
              const slot = c.slots[key]
              const title = `Check-in due ${formatDate(row.dueDate)} for ${row.intervention.typeLabel} on ${row.intervention.teamName}`
              return (
                <DueRow
                  key={row.id}
                  // Recorded through its card here: no longer overdue, though the list it came from said so (X6).
                  row={slot?.recorded ? { ...row, overdue: false } : row}
                  currentDate={c.data.currentDate}
                  sending={slot?.tapped}
                  highlighted={false}
                  note={noteOf?.(row)}
                  onRecord={(r) => c.tap(row, r, answerId)}
                  receipt={
                    slot?.said && !slot.action ? (
                      <p className="mt-2 flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
                        {slot.said}
                      </p>
                    ) : undefined
                  }
                  card={
                    slot?.action ? (
                      <ProposalCard key={slot.action.id} action={slot.action} takeFocus={c.madeNow(slot.action.id)} onSettled={(a) => c.settle(key, a)} onDismiss={(keep, said) => c.close(key, keep, said)} />
                    ) : slot?.refusal ? (
                      <TapRefusal refusal={slot.refusal} title={title} form={`/check-ins?intervention=${row.intervention.id}`} onRetry={() => c.tap(row, slot.answer!, answerId)} onAgain={() => c.close(key, false)} />
                    ) : undefined
                  }
                />
              )
            })}
          </ul>
        </div>
      )}
      {recordedHere && (
        <div className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <div className="min-w-0">
            <p>A check-in was recorded after this answer. Ask again for the current result.</p>
            <Button variant="secondary" size="sm" className="mt-2 max-sm:h-11 max-sm:w-full" onClick={() => c.askAgain(question!)}>
              Ask again
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
