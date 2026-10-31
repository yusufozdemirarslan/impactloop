import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, CalendarClock, CheckCircle2, ChevronDown, Loader2, Search, Sparkles } from 'lucide-react'
import { LOCK_DAYS, LOG_LIMIT_DAYS, MAX_FUTURE_START_DAYS, OWNERS, type MetaDto } from '../types'
import { api, ApiError } from '../lib/api'
import { formatDate } from '../lib/format'
import { TEAM_SEARCH_ABOVE, teamMatches } from '../lib/search'
import { addDays, daysBetween, isIsoDate } from '../../shared/dates'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, Container, cx, Eyebrow, PageHeader, TextLink } from '../components/ui/primitives'
import { EmptyState } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

type Team = MetaDto['teams'][number]
type Owner = (typeof OWNERS)[number]

// Response shapes of the logging endpoints (server/routes/write.ts and ask.ts); not yet in shared/api.ts.
interface PreviewDto {
  reason: string | null
  baseline: string[]
  skipped: string[]
  firstAfter: string | null
  earliestVerdictDate: string | null
  currentDate: string
}
interface ParseDto {
  fields: {
    type: string
    other_name: string | null
    team_ids: string[]
    start_date: string | null
    focus_item: string | null
    intended_outcome: string | null
    owner: string | null
    check_in_weeks: number | null
  }
  note: string
}
interface CreatedDto {
  created: { id: string; teamId: string; earliestVerdictDate: string | null }[]
}
type Logged = CreatedDto & { typeLabel: string }
type PreviewState = { data?: PreviewDto; loading: boolean; error?: string }

const OTHER = 'Other'
const WEEKS = [2, 3, 4, 5, 6, 7, 8]
const labelCls = 'block text-[13px] font-semibold text-ink-soft'
const hintCls = 'mt-1 block text-[12px] text-muted'
const control = 'mt-1 h-11 w-full rounded-sm border border-line-strong bg-canvas px-3 text-base text-ink focus:border-brand-strong sm:h-10 sm:text-sm'
const summaryCls = 'cursor-pointer list-none [&::-webkit-details-marker]:hidden'
const legendCls = 'font-serif text-[22px] text-ink'

const byName = (a: Team, b: Team) => a.name.localeCompare(b.name, 'en', { numeric: true })
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)
const joinWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-sm bg-danger-tint px-3 py-2.5 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

export default function LogInterventionPage() {
  const { user, meta } = useAuth()
  const teams = useMemo(() => [...meta.teams].sort(byName), [meta.teams])
  const [logged, setLogged] = useState<Logged | null>(null)
  const show = (next: Logged | null) => {
    setLogged(next)
    window.scrollTo(0, 0)
  }

  return (
    <Container>
      <PageHeader eyebrow="Log intervention" title="Log what your team committed to" description="Pick an option, confirm the details, and save. It takes under two minutes, on a phone too." />
      {teams.length === 0 ? (
        <EmptyState
          title="No teams to log for"
          text="Your account has no teams assigned yet, so there is nothing to log against. Ask your ImpactLoop administrator to add your teams."
        />
      ) : logged ? (
        <LoggedPanel logged={logged} teams={teams} onAnother={() => show(null)} />
      ) : (
        <LogForm teams={teams} multi={user.role === 'hrbp'} onLogged={show} />
      )}
    </Container>
  )
}

function LogForm({ teams, multi, onLogged }: { teams: Team[]; multi: boolean; onLogged: (logged: Logged) => void }) {
  const { meta } = useAuth()
  const toast = useToast()
  const menu = useMemo(() => meta.menu.filter((m) => m.status === 'Active'), [meta.menu])
  const items = useMemo(() => meta.items.filter((i) => i.id !== 'Q00'), [meta.items])
  const today = meta.currentDate
  const maxStart = addDays(today, MAX_FUTURE_START_DAYS)
  const minStart = addDays(today, -365)

  const [type, setType] = useState('')
  const [otherName, setOtherName] = useState('')
  const [teamIds, setTeamIds] = useState<string[]>(teams.length === 1 ? [teams[0].id] : [])
  const [teamQuery, setTeamQuery] = useState('')
  const [start, setStart] = useState(today)
  const [focus, setFocus] = useState('')
  const [outcome, setOutcome] = useState('')
  const [owner, setOwner] = useState<Owner>('Manager')
  const [weeks, setWeeks] = useState(4)
  const [description, setDescription] = useState('')
  const [filling, setFilling] = useState(false)
  const [fillNote, setFillNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<PreviewState>({ loading: false })
  const otherRef = useRef<HTMLInputElement>(null)
  const focusOther = useRef(false)

  const option = menu.find((m) => m.type === type)
  // Chosen teams stay in view whatever is typed, so a selection never seems to disappear.
  const shownTeams = teams.filter((t) => teamIds.includes(t.id) || teamMatches(t.name, teamQuery))
  const validStart = isIsoDate(start)
  const loggedLate = validStart && daysBetween(start, today) > LOG_LIMIT_DAYS
  const canPreview = focus !== '' && validStart

  // Live preview of when a verdict could arrive, computed on the server from the start date and focus item.
  useEffect(() => {
    if (!canPreview) return
    let live = true
    setPreview((p) => ({ data: p.data, loading: true }))
    const timer = window.setTimeout(() => {
      api<PreviewDto>('/interventions/preview', { body: { startDate: start, focusItem: focus, teamIds } })
        .then((data) => {
          if (live) setPreview({ data, loading: false })
        })
        .catch((e: unknown) => {
          if (live) setPreview({ loading: false, error: errorText(e, 'The dates could not be worked out right now. You can still save.') })
        })
    }, 250)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [canPreview, start, focus, teamIds])

  // Typing a name is the next step after tapping "Other", so move the cursor there.
  useEffect(() => {
    if (type === OTHER && focusOther.current) otherRef.current?.focus()
    focusOther.current = false
  }, [type])

  const chooseType = (t: string) => {
    setType(t)
    const m = menu.find((x) => x.type === t)
    if (m) {
      setFocus(m.focusItem)
      setOutcome(m.outcome)
    }
  }

  const toggleTeam = (id: string) => setTeamIds((ids) => (multi ? (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]) : [id]))

  const fill = async () => {
    const text = description.trim()
    if (text.length < 10) return toast('Describe the intervention in a sentence or two.', 'error')
    setFilling(true)
    setFillNote(null)
    try {
      const { fields: f, note } = await api<ParseDto>('/interventions/parse', { body: { description: text } })
      const done: string[] = []
      if (f.type === OTHER) {
        setType(OTHER)
        if (f.other_name) setOtherName(f.other_name.trim().slice(0, 60))
        done.push('the intervention')
      } else if (menu.some((m) => m.type === f.type)) {
        chooseType(f.type)
        done.push('the intervention')
      }
      const ids = teams.filter((t) => f.team_ids.includes(t.id)).map((t) => t.id)
      if (ids.length) {
        setTeamIds(multi ? ids : [ids[0]])
        done.push(multi && ids.length > 1 ? 'teams' : 'team')
      }
      if (f.start_date && isIsoDate(f.start_date)) {
        setStart(f.start_date)
        done.push('start date')
      }
      if (f.focus_item && items.some((i) => i.id === f.focus_item)) {
        setFocus(f.focus_item)
        done.push('focus item')
      }
      if (f.intended_outcome && meta.outcomes.some((o) => o.id === f.intended_outcome)) {
        setOutcome(f.intended_outcome)
        done.push('intended outcome')
      }
      const ownerValue = OWNERS.find((o) => o === f.owner)
      if (ownerValue) {
        setOwner(ownerValue)
        done.push('owner')
      }
      if (f.check_in_weeks !== null && WEEKS.includes(f.check_in_weeks)) {
        setWeeks(f.check_in_weeks)
        done.push('check-in interval')
      }
      setDescription('')
      setFillNote(done.length ? `Filled ${joinWords(done)}. ${note}` : 'Nothing could be filled from that description. Fill in the form below instead.')
    } catch (e) {
      toast(errorText(e, 'The form could not be filled. Fill it in below instead.'), 'error')
    } finally {
      setFilling(false)
    }
  }

  const problem = () => {
    if (!type) return 'Choose an intervention.'
    const name = otherName.trim()
    if (type === OTHER && (name.length < 2 || name.length > 60)) return 'Give the “Other” entry a short name of 2 to 60 characters.'
    if (!teamIds.length) return multi ? 'Choose at least one team.' : 'Choose a team.'
    if (!validStart) return 'Choose a start date.'
    if (start > maxStart) return `The start date can be at most ${MAX_FUTURE_START_DAYS} days ahead.`
    if (start < minStart) return 'The start date can be at most a year in the past.'
    if (!focus) return 'Choose a focus item.'
    if (!outcome) return 'Choose an intended outcome.'
    return null
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const issue = problem()
    setError(issue)
    if (issue) return
    setSaving(true)
    const name = otherName.trim()
    const ids = teams.filter((t) => teamIds.includes(t.id)).map((t) => t.id)
    try {
      const res = await api<CreatedDto>('/interventions', {
        body: { teamIds: ids, type, ...(type === OTHER ? { otherName: name } : {}), focusItem: focus, outcome, startDate: start, owner, checkInWeeks: weeks },
      })
      onLogged({ created: res.created, typeLabel: type === OTHER ? `Other: ${name}` : type })
    } catch (err) {
      setError(errorText(err, 'The server could not be reached. Check your connection and try again.'))
      setSaving(false)
    }
  }

  const copy = previewCopy(preview, canPreview, type, focus)

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-10">
        <details className="group rounded-sm border border-line bg-canvas">
          <summary className={cx(summaryCls, 'flex items-center gap-3 px-5 py-4')}>
            <Sparkles className="h-5 w-5 shrink-0 text-brand-strong" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">Prefer to describe it?</span>
              <span className="block text-[13px] text-ink-soft">Write a sentence and ImpactLoop fills the form for you to check.</span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-3 border-t border-line px-5 py-4">
            <label className="block">
              <span className={labelCls}>Describe it in a sentence</span>
              <textarea
                rows={2}
                maxLength={600}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="For example: starting weekly one-on-ones next Monday to help with turnover"
                className="mt-1 w-full rounded-sm border border-line-strong bg-canvas px-3 py-2 text-base text-ink focus:border-brand-strong sm:text-sm"
              />
            </label>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button variant="secondary" onClick={fill} disabled={filling || !description.trim()}>
                {filling && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Fill the form
              </Button>
              <span className="text-[12px] text-muted">Leave out names. The text is used once and never stored.</span>
            </div>
            {fillNote && (
              <p role="status" className="flex items-start gap-2 text-[13px] text-ink-soft">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
                {fillNote}
              </p>
            )}
          </div>
        </details>

        <fieldset className="min-w-0">
          <legend className={legendCls}>1. Intervention</legend>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[...menu.map((m) => ({ type: m.type, text: m.description })), { type: OTHER, text: 'Something not on the menu. Give it a short name.' }].map((o) => {
              const active = type === o.type
              return (
                <label
                  key={o.type}
                  className={cx('flex cursor-pointer items-start gap-3 rounded-sm border px-4 py-3 transition-colors', active ? 'border-brand-strong bg-brand-tint' : 'border-line hover:border-line-strong')}
                >
                  <input
                    type="radio"
                    name="type"
                    value={o.type}
                    checked={active}
                    onChange={() => {
                      focusOther.current = o.type === OTHER
                      chooseType(o.type)
                    }}
                    className="mt-1 h-4 w-4 shrink-0 accent-brand-strong"
                  />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-ink">{o.type}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-ink-soft">{o.text}</span>
                  </span>
                </label>
              )
            })}
          </div>
          {type === OTHER && (
            <label className="mt-4 block">
              <span className={labelCls}>Short name</span>
              <input ref={otherRef} value={otherName} onChange={(e) => setOtherName(e.target.value)} maxLength={60} placeholder="For example: Peer buddy program" className={control} />
              <span className={hintCls}>2 to 60 characters. An HR business partner categorizes it before it joins the playbook.</span>
            </label>
          )}
          {option && (
            <details className="group mt-3">
              <summary className={cx(summaryCls, 'inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-strong')}>
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                Definition of done
                <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-1.5 pl-[22px] text-[13px] leading-relaxed text-ink-soft">{option.definitionOfDone}</p>
            </details>
          )}
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={legendCls}>2. Team and timing</legend>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <p id="log-teams" className={labelCls}>
                {multi ? 'Teams (each becomes a separate entry)' : 'Team'}
              </p>
              <div className="mt-1 rounded-sm border border-line-strong p-2">
                {teams.length > TEAM_SEARCH_ABOVE && (
                  <span className="relative mb-2 block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
                    <input
                      type="search"
                      aria-label="Find a team"
                      value={teamQuery}
                      onChange={(e) => setTeamQuery(e.target.value)}
                      // Enter here only searches; it must not submit the whole form.
                      onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                      placeholder="Find a team, for example Team C"
                      className="h-11 w-full rounded-sm border border-line bg-canvas pl-9 pr-3 text-base text-ink placeholder:text-muted focus:border-brand-strong sm:h-9 sm:text-sm"
                    />
                  </span>
                )}
                <div role="group" aria-labelledby="log-teams" className="flex flex-wrap gap-2">
                  {shownTeams.map((t) => {
                    const on = teamIds.includes(t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleTeam(t.id)}
                        className={cx('h-9 rounded-sm border px-3 text-[13px] font-semibold', on ? 'border-brand-strong bg-brand-tint text-brand-strong' : 'border-line text-ink-soft hover:border-line-strong')}
                      >
                        {t.name}
                      </button>
                    )
                  })}
                  {shownTeams.length === 0 && <p className="px-1 py-2 text-[13px] text-muted">No team matches &ldquo;{teamQuery.trim()}&rdquo;.</p>}
                </div>
              </div>
              {multi && teamIds.length > 0 && <span className={hintCls}>{teamIds.length} selected</span>}
            </div>
            <label className="block">
              <span className={labelCls}>Start date</span>
              <input type="date" value={start} min={minStart} max={maxStart} onChange={(e) => setStart(e.target.value)} className={control} />
              <span className={hintCls}>
                Up to {MAX_FUTURE_START_DAYS} days ahead ({formatDate(maxStart)}).
              </span>
              {loggedLate && (
                <span className="mt-1 block text-[12px] font-semibold text-caution">
                  More than {LOG_LIMIT_DAYS} days ago. Logged this late, it can get a descriptive result but no verdict.
                </span>
              )}
            </label>
            <label className="block">
              <span className={labelCls}>Check-in interval</span>
              <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={control}>
                {WEEKS.map((w) => (
                  <option key={w} value={w}>
                    Every {w} weeks{w === 4 ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <p id="log-owner" className={labelCls}>
                Owner
              </p>
              <div role="group" aria-labelledby="log-owner" className="mt-1 flex gap-2">
                {OWNERS.map((o) => (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={owner === o}
                    onClick={() => setOwner(o)}
                    className={cx('h-11 flex-1 rounded-sm border text-sm font-semibold sm:h-10', owner === o ? 'border-brand-strong bg-brand-tint text-brand-strong' : 'border-line-strong text-ink-soft hover:border-ink-soft')}
                  >
                    {o}
                  </button>
                ))}
              </div>
              <span className={hintCls}>A role, never a name.</span>
            </div>
          </div>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={legendCls}>3. Focus item and intended outcome</legend>
          <p className="mt-1 text-[13px] text-ink-soft">
            {type === OTHER ? 'Choose what the team is working on.' : 'Pre-filled from the menu. Edit them to match the team’s State of the Team conversation.'}
          </p>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            <label className="block">
              <span className={labelCls}>Focus item</span>
              <select value={focus} onChange={(e) => setFocus(e.target.value)} className={control}>
                {!focus && (
                  <option value="" disabled>
                    Choose a focus item
                  </option>
                )}
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.id} {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelCls}>Intended outcome</span>
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)} className={control}>
                {!outcome && (
                  <option value="" disabled>
                    Choose an outcome
                  </option>
                )}
                {meta.outcomes.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.intendedOutcome}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>

        <div className="space-y-4 border-t border-line pt-6">
          <div aria-live="polite" className={cx('flex items-start gap-3 rounded-sm bg-brand-tint px-4 py-3 transition-opacity lg:hidden', copy.loading && 'opacity-60')}>
            <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden />
            <p className="text-sm text-ink-soft">
              {copy.date ? (
                <>
                  Earliest verdict date: <strong className="font-semibold text-ink">{copy.date}</strong>
                  {copy.firstAfter && <> · first after quarter {copy.firstAfter}</>}
                  {copy.note && <> · {copy.note}</>}
                </>
              ) : (
                copy.note
              )}
            </p>
          </div>
          {error && <Alert>{error}</Alert>}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {teamIds.length > 1 ? `Save ${teamIds.length} interventions` : 'Save intervention'}
            </Button>
            <span className="text-[13px] text-muted">After {LOCK_DAYS} days, changes to the start date, focus item, or outcome no longer alter what is assessed.</span>
          </div>
        </div>
      </div>

      <aside className="hidden lg:block">
        <div className="sticky top-[92px]">
          <Card as="div" className="p-6">
            <Eyebrow tone="brand">When you&rsquo;ll get a verdict</Eyebrow>
            <div aria-live="polite" className={cx('mt-3 flex items-start gap-3 transition-opacity', copy.loading && 'opacity-60')}>
              <CalendarClock className="mt-1 h-6 w-6 shrink-0 text-brand-strong" aria-hidden />
              {copy.date ? (
                <div>
                  <p className="font-serif text-[26px] leading-tight text-ink">{copy.date}</p>
                  <p className="text-[13px] text-ink-soft">
                    Earliest verdict date{copy.note && ` · ${copy.note}`}
                  </p>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-ink-soft">{copy.note}</p>
              )}
            </div>
            {copy.date && (
              <dl className="mt-5 flex justify-between gap-4 border-t border-line pt-4 text-[13px]">
                <dt className="text-muted">First after quarter</dt>
                <dd className="text-right text-ink">{copy.firstAfter ?? 'Not yet known'}</dd>
              </dl>
            )}
          </Card>
        </div>
      </aside>
    </form>
  )
}

/** What the verdict-date preview says, from the server's preview response. */
function previewCopy(p: PreviewState, canPreview: boolean, type: string, focus: string): { date: string | null; firstAfter?: string | null; note: string | null; loading: boolean } {
  if (!focus) return { date: null, note: `Choose ${type ? 'a focus item' : 'an intervention'} to see when a verdict could arrive.`, loading: false }
  if (!canPreview) return { date: null, note: 'Choose a start date to see when a verdict could arrive.', loading: false }
  if (p.error && !p.loading) return { date: null, note: p.error, loading: false }
  if (!p.data) return { date: null, note: 'Working out the dates…', loading: true }
  return {
    date: p.data.earliestVerdictDate ? formatDate(p.data.earliestVerdictDate) : 'Not yet known',
    firstAfter: p.data.firstAfter,
    note: p.data.reason ?? (focus === 'Q12' ? 'Q12 needs four after quarters' : null),
    loading: p.loading,
  }
}

function LoggedPanel({ logged, teams, onAnother }: { logged: Logged; teams: Team[]; onAnother: () => void }) {
  const { created, typeLabel } = logged
  const date = created.find((c) => c.earliestVerdictDate)?.earliestVerdictDate ?? null
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? id
  const rows = [...created].sort((a, b) => teamName(a.teamId).localeCompare(teamName(b.teamId), 'en', { numeric: true }))
  return (
    <Card as="div" className="max-w-3xl p-6 sm:p-8">
      <div role="status" className="flex items-start gap-3">
        <CheckCircle2 className="mt-1.5 h-6 w-6 shrink-0 text-brand-strong" aria-hidden />
        <div className="min-w-0">
          <h2 className="font-serif text-[28px] leading-tight">{created.length === 1 ? 'Intervention logged' : `${created.length} interventions logged`}</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            {typeLabel}
            {created.length > 1 ? ', one separate entry per team' : ''}.
          </p>
        </div>
      </div>
      <div className="mt-6 flex items-start gap-3 rounded-sm bg-brand-tint px-5 py-4">
        <CalendarClock className="mt-1 h-6 w-6 shrink-0 text-brand-strong" aria-hidden />
        <div>
          <p className="font-serif text-[26px] leading-tight text-ink">{date ? formatDate(date) : 'Not yet known'}</p>
          <p className="text-[13px] text-ink-soft">Earliest verdict date</p>
        </div>
      </div>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {rows.map((c) => (
          <li key={c.id} className="py-3">
            <TextLink to={`/interventions/${c.id}`}>
              {teamName(c.teamId)} · {typeLabel}
            </TextLink>
          </li>
        ))}
      </ul>
      <Button className="mt-6 w-full sm:w-auto" onClick={onAnother}>
        Log another
      </Button>
    </Card>
  )
}
