import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import type { PendingActionDto } from '../../types'
import { api, ApiError } from '../../lib/api'
import { loggedLateNote } from '../../../shared/corrections'
import { formatLongDate } from '../../../shared/dates'
import { useAuth } from '../layout/AuthContext'
import { Button, Select, TextLink } from '../ui/primitives'

// What a log card says once saved (B1, H3): the route's own reply, as the Log page's LoggedPanel says it, and B1's "Same
// for another team". The card's Remove this log is its Undo (ProposalCard).

/** POST /interventions's reply, which Confirm passes on for a log card (ActionKind.receipt). */
export interface LogSaved {
  created: { id: string; teamId: string; earliestVerdictDate: string | null }[]
  reason: string | null
}

const TARGET = 'max-sm:h-11 max-sm:w-full'
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true })
/** The card's Log link holds its teams, type, focus item and outcome (F9, D48); its router state the rest. */
const linkOf = (action: PendingActionDto) => new URLSearchParams((action.preview.form ?? '').split('?')[1] ?? '')

export function LogReceipt({ action, saved, ref }: { action: PendingActionDto; saved: LogSaved; ref?: Ref<HTMLParagraphElement> }) {
  const { meta } = useAuth()
  const { created } = saved
  const teamName = (id: string) => meta.teams.find((t) => t.id === id)?.name ?? `Team ${id}`
  const date = created.find((c) => c.earliestVerdictDate)?.earliestVerdictDate ?? null
  const reason = date ? null : saved.reason
  const start = action.preview.formState?.startDate
  const late = date && start ? loggedLateNote(start, meta.currentDate) : null
  return (
    <div className="mt-2 max-w-xl text-sm">
      <p ref={ref} className="flex items-start gap-1.5 text-ink">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
        <span className="min-w-0 break-words">
          {created.length === 1 ? 'Intervention logged' : `${created.length} interventions logged, one separate entry per team`}: {action.preview.title}.
        </span>
      </p>
      <p className="mt-1 text-ink-soft">
        Earliest verdict date: {date ? formatLongDate(date) : reason ? `None · ${reason}` : 'Not yet known'}
      </p>
      {late && <p className="mt-1 text-pretty text-ink-soft">{late}</p>}
      <ul className="mt-1">
        {[...created]
          .sort((a, b) => teamName(a.teamId).localeCompare(teamName(b.teamId), 'en', { numeric: true }))
          .map((c) => (
            <li key={c.id}>
              <TextLink to={`/interventions/${c.id}`} className="max-sm:block max-sm:py-3">
                Open {c.id}
                {created.length > 1 ? ` (${teamName(c.teamId)})` : ''}
              </TextLink>
            </li>
          ))}
      </ul>
    </div>
  )
}

/**
 * B1's "Same for another team": the card's fields with one team chosen from a list built by code (no model call), made
 * into a new card through POST /api/ask/actions, which checks them as a form's save is checked. Only teams in the asker's
 * scope that the card did not log are listed; with none, nothing is offered.
 */
export function SameForAnotherTeam({ action, onMore }: { action: PendingActionDto; onMore: (made: PendingActionDto) => void }) {
  const { meta } = useAuth()
  const id = useId()
  const link = linkOf(action)
  const others = meta.teams.filter((t) => !link.getAll('team').includes(t.id)).sort(byName)
  const [open, setOpen] = useState(false)
  const [team, setTeam] = useState(others[0]?.id ?? '')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  // Cancel takes the picker away, so focus goes back to the button that opened it; a card made goes to the new card.
  const backToButton = useRef(false)
  useEffect(() => {
    if (open || !backToButton.current) return
    backToButton.current = false
    button.current?.focus()
  }, [open])
  const close = () => {
    backToButton.current = true
    setOpen(false)
    setError(null)
  }
  if (!others.length) return null
  if (!open)
    return (
      <Button ref={button} variant="secondary" size="sm" className={`mt-3 ${TARGET}`} onClick={() => setOpen(true)} aria-label={`Same for another team: ${action.preview.title}`}>
        Same for another team
      </Button>
    )
  const make = async () => {
    if (sending) return
    setSending(true)
    setError(null)
    const s = action.preview.formState ?? {}
    const input = { teamIds: [team], type: link.get('type'), focusItem: link.get('focus'), outcome: link.get('outcome'), startDate: s.startDate, owner: s.owner, checkInWeeks: s.checkInWeeks, ...(s.name ? { otherName: s.name } : {}) }
    try {
      const res = await api<{ action: PendingActionDto }>('/ask/actions', { body: { kind: 'log', input } })
      setOpen(false)
      onMore(res.action)
    } catch (e) {
      setError(e instanceof ApiError && e.status ? e.message : 'The server could not be reached. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }
  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || sending) return
        // The picker's own, so the widget stays open.
        e.preventDefault()
        close()
      }}
      className="mt-3 border-t border-line pt-3"
    >
      <p id={`${id}-title`} className="text-xs font-semibold text-muted">
        Same for another team
      </p>
      <Select label="Team" value={team} onChange={setTeam} options={others.map((t) => ({ value: t.id, label: t.name }))} className="mt-2" autoFocus />
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 border-l-3 border-danger bg-canvas px-3 py-2.5 text-sm text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" className={TARGET} onClick={() => void make()}>
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Prepare the card
        </Button>
        <Button variant="secondary" size="sm" className={TARGET} onClick={close} disabled={sending}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
