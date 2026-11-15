import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { AlertCircle, CalendarClock, CheckCircle2, ChevronDown, Info, Loader2, PauseCircle, Search } from 'lucide-react'
import { LOG_LIMIT_DAYS, MAX_FUTURE_START_DAYS, MAX_LOG_TEAMS, MAX_PAST_START_DAYS, OTHER_NAME_PATTERN, OWNERS, type MetaDto, type PreviewDto, type TeamResultsDto } from '../types'
import { useAiPause } from '../lib/aiPause'
import { api, ApiError, dataChanged, useApi } from '../lib/api'
import { formatDate, joinWords, plural } from '../lib/format'
import { logPrefill, logStatePrefill } from '../lib/logLink'
import { deviceKind, useTrack } from '../lib/metrics'
import { TEAM_SEARCH_ABOVE, teamMatches } from '../lib/search'
import { teamGroups, type TeamGroup } from '../lib/teamGroups'
import { usePageHandler } from '../lib/pageBridge'
import { useUnsavedChanges } from '../lib/unsaved'
import { FILL_PAUSED } from '../../shared/ai'
import { loggedLateNote } from '../../shared/corrections'
import { addDays, daysBetween, isIsoDate } from '../../shared/dates'
import { teamNote } from '../../shared/teamNote'
import { CopyNote } from '../components/ui/CopyNote'
import { useAskWidget } from '../components/ask/AskWidget'
import { useAuth } from '../components/layout/AuthContext'
import { describedByProps, FieldError, goToField, invalidProps, useFocusAfterRender } from '../components/ui/fields'
import { Button, Card, Container, cx, moveFocus, PageHeader, RAIL_GRID, TextLink, TOGGLE_ON, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

type Team = MetaDto['teams'][number]
type Owner = (typeof OWNERS)[number]

// Response shapes of the logging endpoints (server/routes/write.ts and ask.ts) not yet in shared/api.ts.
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
  /** Why no entry gets a verdict date, when none does and the rules say why (the preview's reason). */
  reason?: string | null
}
/** `late`: the caution line for an entry logged more than a week after its start, said after Save (H1). */
type Logged = CreatedDto & { typeLabel: string; late: string | null }
type PreviewState = { data?: PreviewDto; loading: boolean; error?: string }

const OTHER = 'Other'
const WEEKS = [2, 3, 4, 5, 6, 7, 8]
const DEFAULT_WEEKS = 4
const DEFAULT_OWNER: Owner = 'Manager'
// Gallup's field: the label in tracked capitals over a gray field with a 2 px rule (red while it has a problem).
const labelCls = 'block text-2xs font-semibold uppercase tracking-kicker text-ink-soft'
const hintCls = 'mt-1 block text-xs text-muted'
const control = 'mt-1 h-11 w-full rounded-t-sm border-0 border-b-2 bg-surface px-3 text-base text-ink placeholder:text-muted transition-colors sm:h-10 sm:text-sm'
/** A control's classes; while its field has a problem it keeps a danger rule, focused or not (R-05). */
const controlCls = (invalid: boolean) => cx(control, invalid ? 'border-danger' : 'border-line-strong focus:border-focus')
const summaryCls = 'cursor-pointer list-none [&::-webkit-details-marker]:hidden'
/** A disclosure drawn as a text link: Definition of done, Why this date. */
const linkSummaryCls = cx(summaryCls, 'inline-flex min-h-6 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:text-brand-hover hover:underline active:text-brand-hover active:underline')
const legendCls = 'text-balance font-serif text-2xl font-semibold text-ink'

const byName = (a: Team, b: Team) => a.name.localeCompare(b.name, 'en', { numeric: true })
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

/** The summary by Save, kept to about 80 characters a line. One that holds the server's answer can take focus (`focusable`), as after a refused save. */
function Alert({ children, focusable = false, ref }: { children: ReactNode; focusable?: boolean; ref?: Ref<HTMLParagraphElement> }) {
  return (
    <p ref={ref} role="alert" tabIndex={focusable ? -1 : undefined} className="flex max-w-xl items-start gap-2 text-pretty border-l-3 border-danger px-4 py-3 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

/** The fields Save checks, in the order they appear on the form (R-05). */
const FIELDS = ['type', 'other', 'teams', 'start', 'focus', 'outcome'] as const
type Field = (typeof FIELDS)[number]
type Problems = Partial<Record<Field, string>>

/** Each message's id is `log-error-<field>` (fields.tsx). */
const LOG = 'log'
/** The rule "Fill the form" checks before it sends a description (UX-06). */
const DESCRIBE_MIN = 10
/** Asked before Loopy's card fills a form that holds input not saved (B3). */
const REPLACE_MESSAGE = 'Replace what is in the Log form with the card’s fields? Changes you have not saved will be lost.'
/** A follow-up sentence that changed no field of the Log form beside Loopy (B3). */
const REFINE_NONE = 'Nothing in the Log form changed. Say which field to change and how, or change it in the form.'

/** The control a problem moves focus to: the first option, the team search (or else the first team), or the field itself. */
const FOCUS: Record<Field, string> = { type: 'input[type="radio"]', other: 'input', teams: 'input[type="search"], [aria-labelledby="log-teams"] button', start: 'input', focus: 'select', outcome: 'select' }

export default function LogInterventionPage() {
  const { user, meta } = useAuth()
  const teams = useMemo(() => [...meta.teams].sort(byName), [meta.teams])
  const [logged, setLogged] = useState<Logged | null>(null)
  const show = (next: Logged | null) => {
    setLogged(next)
    window.scrollTo(0, 0)
  }
  const form = useRef<HTMLFormElement>(null)
  const loggedTitle = useRef<HTMLHeadingElement>(null)
  // A save replaces the form with what was logged, whose title takes focus; Log another intervention brings the form back,
  // and its first control takes focus (A11Y-01).
  useFocusHandoff(logged !== null, { onOpen: loggedTitle, onClose: () => form.current?.querySelector<HTMLElement>('summary, input, select, textarea, button') })
  // F9: a link bringing fields in router state while the page is open (Loopy's Edit in the form) opens the form afresh with
  // them, once the blocker has asked about unsaved input (unsaved.tsx). The form's own clearing of that state, and a link
  // without any, leave the form as it is.
  const { key, state } = useLocation()
  const [seen, setSeen] = useState(key)
  const [formKey, setFormKey] = useState(key)
  if (key !== seen) {
    setSeen(key)
    if (state != null) {
      setFormKey(key)
      setLogged(null)
    }
  }

  return (
    <Container>
      <PageHeader eyebrow="Log intervention" title="Log what your team committed to" />
      {teams.length === 0 ? (
        <EmptyState
          title="No teams to log for"
          text="Your account has no teams assigned yet, so there is nothing to log against. Ask your ImpactLoop administrator to add your teams."
        />
      ) : logged ? (
        <LoggedPanel logged={logged} teams={teams} onAnother={() => show(null)} titleRef={loggedTitle} />
      ) : (
        <LogForm key={formKey} ref={form} teams={teams} multi={user.role === 'hrbp'} onLogged={show} />
      )}
    </Container>
  )
}

function LogForm({ teams, multi, onLogged, ref }: { teams: Team[]; multi: boolean; onLogged: (logged: Logged) => void; ref?: Ref<HTMLFormElement> }) {
  const { meta, user, reloadMeta } = useAuth()
  const toast = useToast()
  const [params] = useSearchParams()
  const { state: linkState, pathname, search } = useLocation()
  const navigate = useNavigate()
  const menu = useMemo(() => meta.menu.filter((m) => m.status === 'Active'), [meta.menu])
  const items = useMemo(() => meta.items.filter((i) => i.id !== 'Q00'), [meta.items])
  const today = meta.currentDate
  const maxStart = addDays(today, MAX_FUTURE_START_DAYS)
  const minStart = addDays(today, -MAX_PAST_START_DAYS)

  // R-11: the form opened; the server times the save from here (log_saved). The device is read once, so a rotated phone does not restart the clock.
  const [device] = useState(deviceKind)
  useTrack({ event: 'log_form_opened', device })

  // A link from Team results, a verdict or the playbook fills some fields (R-12). Read once, when the form opens,
  // so a later change of address never overwrites what the user chose. logPrefill gets the whole menu and keeps only
  // active options itself; an "Other" name comes in the link's router state (UX-23).
  const [prefill] = useState(() => logPrefill(params, { teams, menu: meta.menu, items, outcomes: meta.outcomes, multi }, linkState))
  // Loopy's Edit in the form also fills the start date, owner and interval (F9), kept out of the address as the name is.
  const [opened] = useState(() => {
    const s = logStatePrefill(linkState)
    return { start: s.start ?? today, owner: s.owner ?? DEFAULT_OWNER, weeks: s.weeks ?? DEFAULT_WEEKS }
  })
  // The router state fills the form once: Back, Forward, a reload and Log another intervention find it gone (F9).
  useEffect(() => {
    if (linkState != null) void navigate({ pathname, search }, { replace: true, state: null, preventScrollReset: true })
  }, [])
  const [type, setType] = useState(prefill.type)
  const [otherName, setOtherName] = useState(prefill.otherName)
  const [teamIds, setTeamIds] = useState<string[]>(prefill.teamIds)
  const [teamQuery, setTeamQuery] = useState('')
  // D193: a long team list waits behind the search or Show all; a team tapped there stays listed, so unticking it keeps
  // it, and focus, in place.
  const [allTeams, setAllTeams] = useState(false)
  const [tapped, setTapped] = useState<string[]>([])
  const [start, setStart] = useState(opened.start)
  const [focus, setFocus] = useState(prefill.focus)
  const [outcome, setOutcome] = useState(prefill.outcome)
  const [owner, setOwner] = useState<Owner>(opened.owner)
  const [weeks, setWeeks] = useState(opened.weeks)
  const [description, setDescription] = useState('')
  const [filling, setFilling] = useState(false)
  const [fillNote, setFillNote] = useState<string | null>(null)
  // Why the AI fill is paused (the AI service is unavailable, rejects our credentials or is at the spending limit).
  const [fillPaused, setFillPaused] = useState<string | null>(null)
  // Why it is paused as the form opens, from what the server knows without calling the model (B17): said where a fill's
  // pause is (D85) until a description is sent, whose own outcome takes its place. Fill the form stays enabled for a retry.
  const pausedOnOpen = useAiPause()
  const [describedHere, setDescribedHere] = useState(false)
  const pauseNote = fillPaused ?? (pausedOnOpen && !describedHere ? FILL_PAUSED[pausedOnOpen] : null)
  // After "Fill the form" finds the description too short, its message stays until the description is long enough.
  const [describeChecked, setDescribeChecked] = useState(false)
  const describeRef = useRef<HTMLTextAreaElement>(null)
  const focusAfterRender = useFocusAfterRender()
  const fillButton = useRef<HTMLButtonElement>(null)
  const fillNoteRef = useRef<HTMLParagraphElement>(null)
  const fillPausedRef = useRef<HTMLParagraphElement>(null)
  // Fill the form is disabled while it works, and stays so once a fill empties the description: focus goes to what it
  // says, the fields it filled or why the AI fill is paused, or back to Fill the form after a passing error (A11Y-01).
  useFocusHandoff(true, { busy: filling, onFail: () => fillNoteRef.current ?? fillPausedRef.current ?? fillButton.current })
  // After a Save finds a problem, every change re-checks the form, so a message clears as soon as its field is fixed (R-05).
  const [showProblems, setShowProblems] = useState(false)
  // What the server said about the last Save, and for a duplicate the entry it duplicates (B22). Only another Save can
  // re-check it.
  const [saveError, setSaveError] = useState<{ message: string; duplicateOf: string | null } | null>(null)
  const alertRef = useRef<HTMLParagraphElement>(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<PreviewState>({ loading: false })
  const otherRef = useRef<HTMLInputElement>(null)
  const focusOther = useRef(false)
  const linkedRef = useRef<HTMLLabelElement>(null)

  // Until it is saved, a field changed from what the form opened with (a link's values or the defaults) asks before the
  // page changes (UX-03). The team search and Show all only change which teams are listed.
  const dirty =
    type !== prefill.type ||
    otherName.trim() !== prefill.otherName ||
    [...teamIds].sort().join() !== [...prefill.teamIds].sort().join() ||
    start !== opened.start ||
    focus !== prefill.focus ||
    outcome !== prefill.outcome ||
    owner !== opened.owner ||
    weeks !== opened.weeks ||
    description.trim() !== ''
  useUnsavedChanges(dirty)
  // F17: docked beside Loopy the page is narrower than the screen, so the form keeps its one column and the preview by Save.
  const docked = !!useAskWidget()?.dock

  const option = menu.find((m) => m.type === type)
  const listAll = teams.length <= TEAM_SEARCH_ABOVE || allTeams || teamQuery.trim() !== ''
  // Chosen teams stay in view whatever is typed, so a selection never seems to disappear.
  const shownTeams = teams.filter((t) => teamIds.includes(t.id) || (listAll ? teamMatches(t.name, teamQuery) : tapped.includes(t.id)))
  // Show all leaves the list it sits in: focus goes to the first team now listed (A11Y-01).
  const teamGroup = useRef<HTMLDivElement>(null)
  useFocusHandoff(allTeams, { onOpen: () => teamGroup.current?.querySelector('button') })
  const validStart = isIsoDate(start)
  const loggedLate = validStart && daysBetween(start, today) > LOG_LIMIT_DAYS
  const canPreview = focus !== '' && validStart

  // Live preview of when a verdict could arrive, computed on the server from the start date, focus item, outcome and
  // teams, by the rule the saved entries get theirs (B03).
  useEffect(() => {
    if (!canPreview) return
    let live = true
    setPreview((p) => ({ data: p.data, loading: true }))
    const timer = window.setTimeout(() => {
      // The server previews at most MAX_LOG_TEAMS teams; more is a problem Save reports at the team field.
      // The type and an Other entry's name let the save's duplicate check run before Save too (H1).
      const named = type === OTHER ? otherName.trim() : ''
      api<PreviewDto>('/interventions/preview', {
        body: { startDate: start, focusItem: focus, ...(outcome ? { outcome } : {}), teamIds: teamIds.slice(0, MAX_LOG_TEAMS), ...(type && (type !== OTHER || named) ? { type, ...(named ? { otherName: named.slice(0, 60) } : {}) } : {}) },
      })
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
  }, [canPreview, start, focus, outcome, teamIds, type, otherName])

  // Typing a name is the next step after tapping "Other", so move the cursor there.
  useEffect(() => {
    if (type === OTHER && focusOther.current) otherRef.current?.focus()
    focusOther.current = false
  }, [type])

  // A link that chose a type brings that option into view when it opens below the fold, as on a phone, where the options
  // stack (UX-23). On the next frame, so after the shell has taken a newly opened page to its top.
  useEffect(() => {
    if (!prefill.type) return
    const frame = window.requestAnimationFrame(() => {
      const option = linkedRef.current
      if (!option) return
      const box = option.getBoundingClientRect()
      if (box.top >= 0 && box.bottom <= window.innerHeight) return
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      option.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [prefill.type])

  const chooseType = (t: string) => {
    setType(t)
    const m = menu.find((x) => x.type === t)
    if (m) {
      // E2: the focus item a link chose on its own (the review meeting's, the team's choice) stays as each type is picked.
      if (!prefill.focus || prefill.type) setFocus(m.focusItem)
      setOutcome(m.outcome)
    }
  }

  const toggleTeam = (id: string) => {
    setTapped((t) => (t.includes(id) ? t : [...t, id]))
    setTeamIds((ids) => (multi ? (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]) : [id]))
  }
  // B4: an HR business partner ticks a unit's teams in one function in one tap, or unticks them once all are ticked.
  const groups = useMemo(() => (multi ? teamGroups(teams, meta.units) : []), [multi, teams, meta.units])
  const toggleGroup = (g: TeamGroup) =>
    setTeamIds((ids) => (g.teamIds.every((id) => ids.includes(id)) ? ids.filter((id) => !g.teamIds.includes(id)) : [...ids, ...g.teamIds.filter((id) => !ids.includes(id))]))

  const describeProblem = describeChecked && description.trim().length < DESCRIBE_MIN ? `Describe it in at least ${DESCRIBE_MIN} characters.` : null

  /** Puts each filled value the form offers into its field, as unsaved input; returns the fields it filled. */
  const applyFill = (f: ParseDto['fields']) => {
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
    return done
  }

  // B3: Loopy's card fills this form through the page bridge (F10) with the fields its Edit in the form carries, only when
  // the reader taps Fill the form there. Input the reader has entered is replaced only once they agree; nothing is saved.
  usePageHandler('fillLog', ({ form, state }) => {
    if (dirty && !window.confirm(REPLACE_MESSAGE)) return null
    const q = new URL(form, window.location.origin).searchParams
    setSaveError(null)
    return applyFill({
      type: q.get('type') ?? '',
      other_name: state?.name ?? null,
      team_ids: q.getAll('team'),
      start_date: state?.startDate ?? null,
      focus_item: q.get('focus'),
      intended_outcome: q.get('outcome'),
      owner: state?.owner ?? null,
      check_in_weeks: state?.checkInWeeks ?? null,
    })
  })

  // B3: a sentence typed in Loopy beside the filled form ("Make it every 4 weeks") goes to the no-store fill with the form's
  // current values only, never earlier words; the server checks them as it checks its own reply. Only what the reply
  // changes is put in, as unsaved input, and Loopy says which fields changed. Nothing is saved.
  usePageHandler('refineLog', async (sentence) => {
    const now: ParseDto['fields'] = { type, other_name: type === OTHER ? otherName.trim() || null : null, team_ids: [...teamIds], start_date: start || null, focus_item: focus || null, intended_outcome: outcome || null, owner, check_in_weeks: weeks }
    try {
      const { fields: f } = await api<ParseDto>('/interventions/parse', { body: { description: sentence, current: now } })
      const same = <K extends keyof ParseDto['fields']>(k: K) => JSON.stringify(k === 'team_ids' ? [...f.team_ids].sort() : f[k]) === JSON.stringify(k === 'team_ids' ? [...now.team_ids].sort() : now[k])
      const done = applyFill({
        type: same('type') && same('other_name') ? '' : f.type,
        other_name: f.other_name,
        team_ids: same('team_ids') ? [] : f.team_ids,
        start_date: same('start_date') ? null : f.start_date,
        focus_item: same('focus_item') ? null : f.focus_item,
        intended_outcome: same('intended_outcome') ? null : f.intended_outcome,
        owner: same('owner') ? null : f.owner,
        check_in_weeks: same('check_in_weeks') ? null : f.check_in_weeks,
      })
      setSaveError(null)
      return done.length ? `Changed the ${joinWords(done.map((d) => d.replace(/^the /, '')))} in the Log form.` : REFINE_NONE
    } catch (e) {
      return errorText(e, 'The form could not be filled. Fill it in directly.')
    }
  })

  const fill = async () => {
    const text = description.trim()
    // The button is disabled while the box is empty; a description that is too short is explained at the box (UX-06).
    if (text.length < DESCRIBE_MIN) {
      setDescribeChecked(true)
      focusAfterRender(() => describeRef.current)
      return
    }
    setDescribeChecked(false)
    setFilling(true)
    setFillNote(null)
    setFillPaused(null)
    setDescribedHere(true)
    try {
      const { fields: f, note } = await api<ParseDto>('/interventions/parse', { body: { description: text } })
      const done = applyFill(f)
      setDescription('')
      setFillNote(done.length ? `Filled ${joinWords(done)}. ${note}` : 'Nothing could be filled from that description. Fill in the form below instead.')
    } catch (e) {
      // A paused AI fill stays said beside the box, as Ask's pause does (AI_UNAVAILABLE); anything else is a passing error.
      if (e instanceof ApiError && e.body.code === 'AI_UNAVAILABLE') setFillPaused(e.message)
      else toast(errorText(e, 'The form could not be filled. Fill it in below instead.'), 'error')
    } finally {
      setFilling(false)
    }
  }

  /** Every problem with the form, by field. */
  const problems = (): Problems => {
    const p: Problems = {}
    const name = otherName.trim()
    if (!type) p.type = 'Choose an intervention.'
    // An option retired since the form opened, which the menu loaded again after the server refused it no longer offers (B12).
    else if (type !== OTHER && !menu.some((m) => m.type === type)) p.type = `${type} can no longer be logged. Choose another option or Other.`
    else if (type === OTHER && (name.length < 2 || name.length > 60)) p.other = 'Give the “Other” entry a short name of 2 to 60 characters.'
    else if (type === OTHER && !OTHER_NAME_PATTERN.test(name)) p.other = 'Use letters, numbers and simple punctuation only.'
    if (!teamIds.length) p.teams = multi ? 'Choose at least one team.' : 'Choose a team.'
    else if (teamIds.length > MAX_LOG_TEAMS) p.teams = `Choose up to ${MAX_LOG_TEAMS} teams at a time.`
    if (!validStart) p.start = 'Choose a start date.'
    else if (start > maxStart) p.start = `The start date can be at most ${MAX_FUTURE_START_DAYS} days ahead.`
    else if (start < minStart) p.start = 'The start date can be at most a year in the past.'
    // Choosing a menu option fills both, so until an intervention is chosen its problem stands for theirs (D193).
    if (!focus && type) p.focus = 'Choose a focus item.'
    if (!outcome && type) p.outcome = 'Choose an intended outcome.'
    return p
  }
  const errors: Problems = showProblems ? problems() : {}
  const messages = FIELDS.flatMap((f) => errors[f] ?? [])
  // The summary by Save lists what is left to fix, in form order, or else what the server said.
  const summary = messages.length > 1 ? `Check the form: ${messages.join(' ')}` : (messages[0] ?? saveError?.message ?? null)
  const duplicateOf = messages.length ? null : (saveError?.duplicateOf ?? null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaveError(null)
    const issues = problems()
    const first = FIELDS.find((f) => issues[f])
    if (first) {
      setShowProblems(true)
      goToField(document.getElementById(`log-field-${first}`), FOCUS[first])
      return
    }
    setSaving(true)
    const name = otherName.trim()
    const ids = teams.filter((t) => teamIds.includes(t.id)).map((t) => t.id)
    try {
      const res = await api<CreatedDto>('/interventions', {
        body: { teamIds: ids, type, ...(type === OTHER ? { otherName: name } : {}), focusItem: focus, outcome, startDate: start, owner, checkInWeeks: weeks },
      })
      onLogged({ created: res.created, reason: res.reason ?? null, typeLabel: type === OTHER ? `Other: ${name}` : type, late: loggedLateNote(start, today) })
    } catch (err) {
      const body: Record<string, unknown> = err instanceof ApiError ? err.body : {}
      setSaveError({
        message: errorText(err, 'The server could not be reached. Check your connection and try again.'),
        duplicateOf: body.code === 'DUPLICATE' && typeof body.interventionId === 'string' ? body.interventionId : null,
      })
      // The option was retired meanwhile: the menu is loaded again, so the form stops offering it and keeps the rest (B12).
      if (body.code === 'OPTION_INACTIVE') reloadMeta()
      setSaving(false)
      // Save was busy, so focus fell to the page: the server's message takes it, with a duplicate's link next (A11Y-07, B22).
      focusAfterRender(() => alertRef.current)
    }
  }

  const copy = previewCopy(preview, canPreview, type, focus)
  // H1: what the rules will flag on these entries (F13), in the server's fixed sentences, before Save and never blocking it:
  // first what every chosen team shares, then each team's own, with the reason a team gets no verdict date when the others
  // do. A sentence several teams have is said once, after their names in name order (the server lists teams by name).
  const shared = canPreview ? preview.data : undefined
  const teamsOf = new Map<string, string[]>()
  for (const t of shared?.teams ?? [])
    for (const w of [...(t.reason && t.reason !== shared!.reason ? [t.reason] : []), ...t.warnings]) teamsOf.set(w, [...(teamsOf.get(w) ?? []), t.teamName])
  const warnings = shared ? [...shared.warnings, ...[...teamsOf].map(([w, names]) => `${joinWords(names)}: ${w}`)] : []

  return (
    <form ref={ref} onSubmit={submit} noValidate className={cx('grid grid-cols-1 gap-8', !docked && RAIL_GRID)}>
      <div className="min-w-0 space-y-10">
        <details className="group border border-line bg-canvas">
          <summary className={cx(summaryCls, 'flex items-center gap-3 px-6 py-4 transition-colors hover:bg-surface active:bg-surface')}>
            <span className="min-w-0 flex-1 text-sm font-semibold text-ink">Prefer to describe it?</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-3 border-t border-line px-6 py-4">
            <div>
              <label className="block">
                <span className={labelCls}>Describe it in a sentence</span>
                <textarea
                  ref={describeRef}
                  rows={2}
                  maxLength={600}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="For example: starting weekly one-on-ones next Monday to help with turnover"
                  className={cx('mt-1 w-full rounded-t-sm border-0 border-b-2 bg-surface px-3 py-2 text-base text-ink placeholder:text-muted transition-colors sm:text-sm', describeProblem ? 'border-danger' : 'border-line-strong focus:border-focus')}
                  {...invalidProps(LOG, 'describe', describeProblem)}
                />
              </label>
              <FieldError prefix={LOG} field="describe" message={describeProblem} alert />
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button ref={fillButton} variant="secondary" onClick={fill} disabled={filling || !description.trim()}>
                {filling && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Fill the form
              </Button>
              <span className="text-xs text-muted">Leave out names. The text is used once and never stored.</span>
            </div>
            {fillNote && (
              <p ref={fillNoteRef} role="status" className="flex items-start gap-2 text-sm text-ink-soft">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
                {fillNote}
              </p>
            )}
            {pauseNote && (
              <p ref={fillPausedRef} role="status" className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
                <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
                {pauseNote}
              </p>
            )}
          </div>
        </details>

        <fieldset id="log-field-type" className="min-w-0" {...invalidProps(LOG, 'type', errors.type)}>
          <legend className={legendCls}>1. Intervention</legend>
          {/* With every menu option retired, only Other is left: say so, and who can restore one (UX-14). */}
          {menu.length === 0 && (
            <EmptyState
              className="mt-4"
              title="No menu options are active right now"
              text={user.screens.includes('menu') ? 'Choose Other, or restore an option on Menu.' : 'Choose Other, or ask an HR business partner to restore an option on Menu.'}
              action={user.screens.includes('menu') ? <TextLink to="/menu">Open Menu</TextLink> : undefined}
            />
          )}
          {/* While it has a problem the option grid takes the Teams picker's danger rule in the gutter. */}
          <div className={cx('mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2', errors.type && '-ml-3.75 border-l-3 border-danger pl-3')}>
            {[...menu.map((m) => ({ type: m.type, text: m.description })), { type: OTHER, text: 'Something not on the menu.' }].map((o) => {
              const active = type === o.type
              return (
                <label
                  key={o.type}
                  ref={o.type === prefill.type ? linkedRef : undefined}
                  // The focus ring goes around the whole option, not only its small radio.
                  className={cx('flex cursor-pointer items-start gap-3 rounded-sm border px-4 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus', active ? 'border-on-brand-tint bg-brand-tint' : 'border-line hover:border-line-strong active:border-line-strong active:bg-surface')}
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
                    className="mt-1 h-4 w-4 shrink-0 accent-brand-strong focus-visible:outline-none"
                    {...describedByProps(LOG, 'type', errors.type)}
                  />
                  <span className="min-w-0">
                    <span className="block text-base font-semibold text-ink">{o.type}</span>
                    <span className="mt-0.5 block text-pretty text-sm leading-snug text-ink-soft">{o.text}</span>
                  </span>
                </label>
              )
            })}
          </div>
          <FieldError prefix={LOG} field="type" message={errors.type} />
          {type === OTHER && (
            <div id="log-field-other" className="mt-4">
              <label className="block">
                <span className={labelCls}>Short name</span>
                <input
                  ref={otherRef}
                  value={otherName}
                  onChange={(e) => setOtherName(e.target.value)}
                  required
                  maxLength={60}
                  // A name for this entry, not one the browser should offer from earlier forms or mark as misspelled (UX-19).
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="For example: Peer buddy program"
                  className={controlCls(!!errors.other)}
                  {...invalidProps(LOG, 'other', errors.other)}
                />
                <span className={hintCls}>2 to 60 characters.</span>
              </label>
              <FieldError prefix={LOG} field="other" message={errors.other} />
            </div>
          )}
          {option && (
            <details className="group mt-3">
              <summary className={linkSummaryCls}>
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                Definition of done
                <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-1.5 pl-5.5 text-sm leading-relaxed text-ink-soft">{option.definitionOfDone}</p>
            </details>
          )}
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={legendCls}>2. Team and timing</legend>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            {/* A long team list spans both columns instead of leaving a hole beside it. */}
            <div id="log-field-teams" className={cx(teams.length > TEAM_SEARCH_ABOVE && 'sm:col-span-2')}>
              <p id="log-teams" className={labelCls}>
                {multi ? 'Teams' : 'Team'}
              </p>
              {/* Under the label, not the picker: an HR business partner's full list is taller than a phone screen. */}
              <FieldError prefix={LOG} field="teams" message={errors.teams} />
              <div className={cx('mt-1', errors.teams && '-ml-3.75 border-l-3 border-danger pl-3')}>
                {groups.length > 0 && (
                  <div role="group" aria-labelledby="log-groups" className="mb-3">
                    <p id="log-groups" className="text-xs font-semibold text-muted">
                      Groups
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {groups.map((g) => {
                        const on = g.teamIds.every((id) => teamIds.includes(id))
                        return (
                          <button
                            key={g.key}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleGroup(g)}
                            className={cx('min-h-9 rounded-sm border px-3 py-1.5 text-left text-sm font-semibold leading-snug transition-colors sm:min-h-10', on ? TOGGLE_ON : 'border-line-strong text-ink hover:border-ink-soft active:border-ink-soft active:bg-surface')}
                          >
                            {g.label} <span className="font-normal">· {plural(g.teamIds.length, 'team')}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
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
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect="off"
                      placeholder="Find a team"
                      className="h-11 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface pl-9 pr-3 text-base text-ink placeholder:text-muted transition-colors focus:border-focus sm:h-10 sm:text-sm"
                      {...describedByProps(LOG, 'teams', errors.teams)}
                    />
                  </span>
                )}
                <div ref={teamGroup} role="group" aria-labelledby="log-teams" {...invalidProps(LOG, 'teams', errors.teams)} className="flex flex-wrap gap-2">
                  {shownTeams.map((t) => {
                    const on = teamIds.includes(t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleTeam(t.id)}
                        {...describedByProps(LOG, 'teams', errors.teams)}
                        className={cx('h-9 rounded-sm border px-3 text-sm font-semibold transition-colors sm:h-10', on ? TOGGLE_ON : 'border-line-strong text-ink hover:border-ink-soft active:border-ink-soft active:bg-surface')}
                      >
                        {t.name}
                      </button>
                    )
                  })}
                  {teamQuery.trim() !== '' && shownTeams.length === 0 && <p className="px-1 py-2 text-sm text-muted">No team matches &ldquo;{teamQuery.trim()}&rdquo;.</p>}
                  {/* D193: bordered like the app's other Show all buttons, so it never reads as one more field label. */}
                  {!listAll && (
                    <Button variant="secondary" size="sm" className="self-center max-sm:h-11" onClick={() => setAllTeams(true)}>
                      Show all {teams.length} teams
                    </Button>
                  )}
                </div>
              </div>
              {multi && teamIds.length > 0 && <span className={hintCls}>{teamIds.length} selected</span>}
            </div>
            <div id="log-field-start">
              <label className="block">
                <span className={labelCls}>Start date</span>
                <input type="date" value={start} min={minStart} max={maxStart} onChange={(e) => setStart(e.target.value)} required className={controlCls(!!errors.start)} {...invalidProps(LOG, 'start', errors.start)} />
                {loggedLate && (
                  <span className="mt-1 block text-xs font-semibold text-caution">
                    More than {LOG_LIMIT_DAYS} days ago. Logged this late, it can get a descriptive result but no verdict.
                  </span>
                )}
              </label>
              <FieldError prefix={LOG} field="start" message={errors.start} />
            </div>
            <label className="block">
              <span className={labelCls}>Check-in interval</span>
              <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={controlCls(false)}>
                {WEEKS.map((w) => (
                  <option key={w} value={w}>
                    Every {w} weeks{w === DEFAULT_WEEKS ? ' (default)' : ''}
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
                    className={cx('h-11 flex-1 rounded-sm border text-sm font-semibold transition-colors sm:h-10', owner === o ? TOGGLE_ON : 'border-line-strong text-ink hover:border-ink-soft active:border-ink-soft active:bg-surface')}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={legendCls}>3. Focus item and intended outcome</legend>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div id="log-field-focus">
              <label className="block">
                <span className={labelCls}>Focus item</span>
                <select value={focus} onChange={(e) => setFocus(e.target.value)} required className={controlCls(!!errors.focus)} {...invalidProps(LOG, 'focus', errors.focus)}>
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
              <FieldError prefix={LOG} field="focus" message={errors.focus} />
            </div>
            <div id="log-field-outcome">
              <label className="block">
                <span className={labelCls}>Intended outcome</span>
                <select value={outcome} onChange={(e) => setOutcome(e.target.value)} required className={controlCls(!!errors.outcome)} {...invalidProps(LOG, 'outcome', errors.outcome)}>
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
              <FieldError prefix={LOG} field="outcome" message={errors.outcome} />
            </div>
          </div>
        </fieldset>

        <div className="space-y-4 border-t border-line pt-6">
          {/* The box shows once there are dates to work out; until then its prompt is for screen readers only (D193). */}
          <div aria-live="polite" className={cx(canPreview ? 'flex items-start gap-3 border-l-3 border-brand bg-brand-tint px-4 py-3 transition-opacity' : 'sr-only', !docked && 'lg:hidden', copy.loading && 'opacity-85')}>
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
          {copy.calendar.length > 0 && <CalendarFacts facts={copy.calendar} className={cx('max-w-xl', !docked && 'lg:hidden')} />}
          {warnings.length > 0 && (
            <div className="flex max-w-xl items-start gap-3 bg-surface p-4">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-muted">Rule checks</p>
                <ul className="mt-1 space-y-1 text-pretty text-sm leading-snug text-ink-soft">
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {summary && (
            <Alert ref={alertRef} focusable={!!saveError}>
              {duplicateOf ? (
                // The entry it duplicates, to open and correct instead (B22).
                <span>
                  {summary} <TextLink to={`/interventions/${duplicateOf}`}>Open {duplicateOf}</TextLink>
                </span>
              ) : (
                summary
              )}
            </Alert>
          )}
          <div className="flex">
            <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {teamIds.length > 1 ? `Save ${teamIds.length} interventions` : 'Save intervention'}
            </Button>
          </div>
        </div>
      </div>

      <aside className={docked ? 'hidden' : 'hidden lg:block'}>
        <div className="sticky top-19">
          <Card as="div" className="p-6">
            <p className="text-xs font-semibold text-muted">When you&rsquo;ll get a verdict</p>
            <div aria-live="polite" className={cx('mt-3 flex items-start gap-3 transition-opacity', copy.loading && 'opacity-85')}>
              {copy.date ? (
                <div>
                  <p className="font-serif text-2xl font-semibold leading-tight text-ink">{copy.date}</p>
                  <p className="text-sm text-ink-soft">
                    Earliest verdict date{copy.note && ` · ${copy.note}`}
                  </p>
                </div>
              ) : (
                <p className="text-pretty text-sm leading-relaxed text-ink-soft">{copy.note}</p>
              )}
            </div>
            {copy.date && (
              <dl className="mt-5 flex justify-between gap-4 border-t border-line pt-4 text-sm">
                <dt className="text-muted">First after quarter</dt>
                <dd className="text-right text-ink">{copy.firstAfter ?? 'Not yet known'}</dd>
              </dl>
            )}
            {copy.calendar.length > 0 && <CalendarFacts facts={copy.calendar} className="mt-4 border-t border-line pt-4" />}
          </Card>
        </div>
      </aside>
    </form>
  )
}

/** What the verdict-date preview says, from the server's preview response. */
function previewCopy(p: PreviewState, canPreview: boolean, type: string, focus: string): { date: string | null; firstAfter?: string | null; note: string | null; loading: boolean; calendar: string[] } {
  if (!focus) return { date: null, note: `Choose ${type ? 'a focus item' : 'an intervention'} to see when a verdict could arrive.`, loading: false, calendar: [] }
  if (!canPreview) return { date: null, note: 'Choose a start date to see when a verdict could arrive.', loading: false, calendar: [] }
  if (p.error && !p.loading) return { date: null, note: p.error, loading: false, calendar: [] }
  if (!p.data) return { date: null, note: 'Working out the dates…', loading: true, calendar: [] }
  return {
    date: verdictDateText(p.data.earliestVerdictDate, p.data.reason),
    firstAfter: p.data.firstAfter,
    note: p.data.reason ?? (focus === 'Q12' ? 'Q12 needs four after quarters' : null),
    loading: p.loading,
    // E3: the evidence calendar's facts, under the date behind Why this date (D193).
    calendar: p.data.calendar,
  }
}

/** E3: the evidence calendar's facts, in a closed disclosure under the earliest verdict date (D193). */
function CalendarFacts({ facts, className }: { facts: string[]; className?: string }) {
  return (
    <details className={cx('group', className)}>
      <summary className={linkSummaryCls}>
        Why this date
        <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="mt-1.5 space-y-2 text-pretty text-sm leading-snug text-ink-soft">
        {facts.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </details>
  )
}

/**
 * E5: a plan note for one team, from its stored entries (GET /api/teams/:id): every active entry on the saved entry's
 * focus item, each of which can be left out, with owner roles and dates only. Read once it is opened; copied, never sent.
 */
function PlanNote({ id, teamId, team }: { id: string; teamId: string; team: string }) {
  const [open, setOpen] = useState(false)
  const state = useApi<TeamResultsDto>(open ? `/teams/${encodeURIComponent(teamId)}` : null, { recall: false })
  const [left, setLeft] = useState<string[]>([])
  const focus = state.data?.interventions.find((iv) => iv.id === id)?.focusItem
  const actions = state.data?.interventions.filter((iv) => iv.status === 'Active' && iv.focusItem === focus) ?? []
  const kept = actions.filter((a) => !left.includes(a.id))
  return (
    <details className="group mt-6 border-b border-line pb-4" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-6 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-brand-strong hover:text-brand-hover active:text-brand-hover [&::-webkit-details-marker]:hidden">
        A plan note for {team}
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3 space-y-4">
        {state.error ? (
          <ErrorState error={state.error} onRetry={state.reload} />
        ) : !state.data ? (
          <LoadingState label="Loading the team’s plan" className="py-2" />
        ) : (
          <>
            <fieldset>
              <legend className="text-xs font-semibold text-muted">Include</legend>
              <div className="mt-1 flex flex-col gap-1">
                {actions.map((a) => (
                  <label key={a.id} className="inline-flex min-h-6 items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={!left.includes(a.id)} onChange={() => setLeft((l) => (l.includes(a.id) ? l.filter((x) => x !== a.id) : [...l, a.id]))} className="h-4 w-4 accent-brand-strong" />
                    {a.typeLabel} ({a.id})
                  </label>
                ))}
              </div>
            </fieldset>
            {kept.length > 0 && focus && <CopyNote label={`Plan note for ${team}`} text={teamNote(team, focus, kept)} />}
          </>
        )}
      </div>
    </details>
  )
}

/** The earliest verdict date, "None" when the rules give a reason none applies, or "Not yet known". */
const verdictDateText = (date: string | null, reason: string | null | undefined) => (date ? formatDate(date) : reason ? 'None' : 'Not yet known')

function LoggedPanel({ logged, teams, onAnother, titleRef }: { logged: Logged; teams: Team[]; onAnother: () => void; titleRef?: Ref<HTMLHeadingElement> }) {
  const { created, typeLabel } = logged
  const date = created.find((c) => c.earliestVerdictDate)?.earliestVerdictDate ?? null
  const reason = date ? null : (logged.reason ?? null)
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? id
  const rows = [...created].sort((a, b) => teamName(a.teamId).localeCompare(teamName(b.teamId), 'en', { numeric: true }))
  const ids = rows.map((c) => c.id)
  const id = useId()
  // H3: what this save logged can be removed on the same app date, after one confirmation naming every entry
  // (POST /interventions/remove, every rule on the server). Open pages and Loopy follow the removal (F11).
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [removed, setRemoved] = useState<string | null>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const removedNote = useRef<HTMLParagraphElement>(null)
  // The control a step takes away hands focus on, once the next render has drawn where it goes (A11Y-01).
  const focusNext = useRef<'remove' | 'confirm' | 'removed' | null>(null)
  useEffect(() => {
    const to = focusNext.current
    focusNext.current = null
    moveFocus(to === 'remove' ? removeButton.current : to === 'confirm' ? confirmButton.current : to === 'removed' ? removedNote.current : null)
  }, [asking, removing])
  const ask = () => {
    setAsking(true)
    focusNext.current = 'confirm'
  }
  const keep = () => {
    if (removing) return
    setAsking(false)
    setRemoveError(null)
    focusNext.current = 'remove'
  }
  const remove = async () => {
    if (removing) return
    setRemoving(true)
    setRemoveError(null)
    try {
      const res = await api<{ message: string }>('/interventions/remove', { body: { ids, device: deviceKind() } })
      setRemoved(res.message)
      dataChanged()
      focusNext.current = 'removed'
    } catch (e) {
      setRemoveError(errorText(e, 'The server could not be reached. Check your connection and try again.'))
      focusNext.current = 'confirm'
    } finally {
      setRemoving(false)
    }
  }
  if (removed)
    return (
      <Card as="div" className="max-w-3xl p-6 sm:p-8">
        <div role="status" className="flex items-start gap-3">
          <CheckCircle2 className="mt-1.5 h-6 w-6 shrink-0 text-brand-strong" aria-hidden />
          <div className="min-w-0">
            <h2 className="font-serif text-3xl leading-tight">{ids.length === 1 ? 'Log removed' : `${ids.length} logs removed`}</h2>
            <p ref={removedNote} className="mt-1 break-words text-base text-ink-soft">
              {removed}
            </p>
          </div>
        </div>
        <Button className="mt-6 w-full sm:w-auto" onClick={onAnother}>
          Log another intervention
        </Button>
      </Card>
    )
  return (
    <Card as="div" className="max-w-3xl p-6 sm:p-8">
      <div role="status" className="flex items-start gap-3">
        <CheckCircle2 className="mt-1.5 h-6 w-6 shrink-0 text-brand-strong" aria-hidden />
        <div className="min-w-0">
          <h2 ref={titleRef} className="font-serif text-3xl leading-tight">
            {created.length === 1 ? 'Intervention logged' : `${created.length} interventions logged`}
          </h2>
          <p className="mt-1 break-words text-base text-ink-soft">
            {typeLabel}
            {created.length > 1 ? ', one separate entry per team' : ''}.
          </p>
        </div>
      </div>
      <div className="mt-6 flex items-start gap-3 border-l-3 border-brand bg-brand-tint px-5 py-4">
        <CalendarClock className="mt-1 h-6 w-6 shrink-0 text-brand-strong" aria-hidden />
        <div>
          <p className="font-serif text-2xl font-semibold leading-tight text-ink">{verdictDateText(date, reason)}</p>
          <p className="text-sm text-ink-soft">
            Earliest verdict date{reason && ` · ${reason}`}
          </p>
          {date && logged.late && <p className="mt-2 text-pretty text-sm text-ink-soft">{logged.late}</p>}
        </div>
      </div>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {rows.map((c) => (
          <li key={c.id} className="py-3">
            {/* Breaks inside a word only when the word alone is wider than the card, as a long one-word "Other" name on a
                phone: an inline-block's width never drops below its longest word otherwise (log-4). */}
            <TextLink to={`/interventions/${c.id}`} className="wrap-anywhere">
              {teamName(c.teamId)} · {typeLabel}
            </TextLink>
          </li>
        ))}
      </ul>
      {rows.length === 1 && <PlanNote id={rows[0].id} teamId={rows[0].teamId} team={teamName(rows[0].teamId)} />}
      {asking && (
        <div
          role="group"
          aria-labelledby={`${id}-question`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
            e.preventDefault()
            keep()
          }}
          className="mt-6 border-l-3 border-caution bg-caution-tint px-5 py-4 motion-drop"
        >
          <p id={`${id}-question`} className="break-words text-sm font-semibold text-ink">
            {ids.length === 1 ? `Remove ${ids[0]}, ${typeLabel} on ${teamName(rows[0].teamId)}?` : `Remove ${joinWords(ids)}, ${typeLabel} on ${joinWords(rows.map((c) => teamName(c.teamId)))}?`}
          </p>
          <p id={`${id}-means`} className="mt-1 max-w-xl text-pretty text-sm leading-relaxed text-ink">
            {ids.length === 1 ? 'It leaves' : 'They leave'} every list and result, and a record of the removal is kept. Removal is open until the next quarter is added.
          </p>
          {removeError && (
            <p role="alert" className="mt-3 flex items-start gap-2 border-l-3 border-danger bg-canvas px-3 py-2.5 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {removeError}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-3">
            <Button ref={confirmButton} size="sm" onClick={() => void remove()} disabled={removing} aria-describedby={`${id}-means`}>
              {removing ? 'Removing…' : ids.length === 1 ? `Remove ${ids[0]}` : `Remove ${ids.length} logs`}
            </Button>
            <Button variant="secondary" size="sm" onClick={keep} disabled={removing}>
              Keep it
            </Button>
          </div>
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button className="w-full sm:w-auto" onClick={onAnother}>
          Log another intervention
        </Button>
        {!asking && (
          <Button ref={removeButton} variant="secondary" className="w-full sm:w-auto" onClick={ask}>
            {ids.length === 1 ? 'Remove this log' : 'Remove these logs'}
          </Button>
        )}
      </div>
    </Card>
  )
}
