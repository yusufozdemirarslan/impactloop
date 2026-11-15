import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { AlertCircle, CheckCircle2, Loader2, Plus } from 'lucide-react'
import { measureName, type MenuDto } from '../types'
import type { MenuOptionState } from '../../shared/api'
import { api, ApiError, useApi } from '../lib/api'
import { formatShortDate } from '../lib/format'
import { useUnsavedChanges } from '../lib/unsaved'
import { categorizeText } from '../../shared/briefing'
import { useAuth } from '../components/layout/AuthContext'
import { FieldError, invalidProps, useFocusAfterRender } from '../components/ui/fields'
import { Button, Card, CardHeader, Chip, Container, cx, PageHeader, ScrollRegion, TEXT_ACTION, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

type Option = MenuDto['menu'][number]
type Entry = MenuDto['uncategorized'][number]

/** Reply to POST /api/interventions/:id/categorize (server/routes/write.ts): the change Undo names (UX-11); not yet in shared/api.ts. */
interface CategorizedDto {
  category: string
  changeId: number
}

/** Reply to POST /api/interventions/:id/categorize/undo (server/routes/write.ts); not yet in shared/api.ts. */
interface UndoneDto {
  category: string | null
  message: string
}

/** The option form's fields, in the order Save checks them (A11Y-07). */
const OPTION_FIELDS = ['name', 'description', 'definitionOfDone', 'focusItem', 'outcome'] as const
type OptionField = (typeof OPTION_FIELDS)[number]

// Gallup's field: the label in tracked capitals over a gray field with a 2 px rule (red while it has a problem).
const labelCls = 'block text-2xs font-semibold uppercase tracking-kicker text-ink-soft'
const control = 'mt-1.5 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base text-ink transition-colors placeholder:text-muted focus:border-focus aria-[invalid=true]:border-danger sm:text-sm'
/** The table's row actions (Edit, Retire, Restore) share one quiet text style, each at least a 24 px target. */
const rowAction = cx('inline-flex min-h-6 min-w-6 items-center disabled:cursor-not-allowed disabled:text-on-disabled', TEXT_ACTION)
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 border-l-3 border-danger px-3 py-2.5 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

/**
 * G7: Loopy's "Make this a menu option" on a waiting "Other" entry: its name, focus item and intended outcome, in router
 * state (UX-23). The page reads it once and opens Add an option with them; the person writes what the team does and the
 * definition of done, and the form's own Add option saves, with every check of a typed option.
 */
export type MenuLinkState = MenuOptionState

export default function MenuPage() {
  const { user, reloadMeta } = useAuth()
  const toast = useToast()
  const state = useApi<MenuDto>('/menu', { live: true })
  const canEdit = user.role === 'hrbp'
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  // Add option hides while its form is open, whose Name takes focus; Add option gets it back on Cancel or once the option
  // is added.
  useFocusHandoff(adding, { onClose: addButton })
  // A link bringing an option opens the form afresh with it, once the blocker has asked about unsaved input (unsaved.tsx);
  // the page's own clearing of that state leaves the form as it is.
  const { key, state: linkState, pathname, search } = useLocation()
  const navigate = useNavigate()
  const [seen, setSeen] = useState<string | null>(null)
  const [prefill, setPrefill] = useState<{ key: string; option?: MenuLinkState['option'] }>({ key })
  if (key !== seen) {
    setSeen(key)
    const option = (linkState as Partial<MenuLinkState> | null)?.option
    if (option && typeof option === 'object') {
      setPrefill({ key, option })
      setAdding(true)
    }
  }
  // Read once: Back, Forward and a reload find the menu as it is.
  useEffect(() => {
    if (linkState != null) void navigate({ pathname, search }, { replace: true, state: null, preventScrollReset: true })
  }, [key])
  // The next Add option starts empty.
  const closeForm = () => {
    setAdding(false)
    setPrefill((p) => ({ key: p.key }))
  }

  // Menu changes also refresh the metadata the logging form reads its options from.
  const menuChanged = (message: string) => {
    toast(message)
    state.reload()
    reloadMeta()
  }

  return (
    <>
      <Container>
        <PageHeader
          eyebrow="Intervention menu"
          title="The options teams log from"
          description="Teams log one of these options or “Other”; changes never alter past entries."
          actions={
            canEdit && state.data && !adding ? (
              <Button ref={addButton} onClick={() => setAdding(true)}>
                <Plus className="h-4 w-4" aria-hidden /> Add option
              </Button>
            ) : null
          }
        />
      </Container>
      <Loadable state={state} label="Loading the menu">
        {(data) => (
          // The side column starts at xl, at the shared rail's 380 px: beside a 320 px rail the four-column table is
          // cramped, so 1024 px stacks as 768 does. Read-only roles have no side column, so the table takes the width.
          <Container className={cx('grid grid-cols-1 items-start gap-8', canEdit && 'xl:grid-cols-[minmax(0,1fr)_380px]')}>
            <div className="min-w-0 space-y-8">
              {canEdit && adding && (
                <Card>
                  <CardHeader title="Add an option" />
                  <div className="p-5 sm:p-6">
                    <OptionForm
                      key={prefill.key}
                      taken={data.menu.map((m) => m.type)}
                      prefill={prefill.option}
                      autoFocus
                      onCancel={closeForm}
                      onSaved={(message) => {
                        closeForm()
                        menuChanged(message)
                      }}
                    />
                  </div>
                </Card>
              )}
              <Options
                menu={data.menu}
                canEdit={canEdit}
                onChanged={menuChanged}
                onStale={() => {
                  state.reload()
                  reloadMeta()
                }}
                onAdd={() => setAdding(true)}
              />
            </div>
            {canEdit && (
              <OtherEntries
                entries={data.uncategorized}
                menu={data.menu}
                onChanged={(message) => {
                  if (message) toast(message)
                  state.reload()
                }}
              />
            )}
          </Container>
        )}
      </Loadable>
    </>
  )
}

function Options({ menu, canEdit, onChanged, onStale, onAdd }: { menu: Option[]; canEdit: boolean; onChanged: (message: string) => void; onStale: () => void; onAdd: () => void }) {
  const { meta } = useAuth()
  const toast = useToast()
  const [editing, setEditing] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const outcomeName = (id: string) => meta.outcomes.find((o) => o.id === id)?.intendedOutcome ?? measureName(id)
  // Each row's Edit by option id, and the option last opened for editing.
  const editButtons = useRef(new Map<number, HTMLButtonElement>())
  const edited = useRef<number | null>(null)
  const edit = (id: number) => {
    edited.current = id
    setEditing(id)
  }
  // A row's Edit gives way to its edit row, whose first field takes focus; that row's Edit gets it back on Cancel or once
  // the change is saved.
  useFocusHandoff(editing !== null, { onClose: () => (edited.current === null ? null : editButtons.current.get(edited.current)) })
  // Each row's Retire or Restore by option id, and the option last retired or restored: its button is disabled while the
  // change is saved, and focus that fell to the page meanwhile goes back to it, now offering the other change (A11Y-01).
  const statusButtons = useRef(new Map<number, HTMLButtonElement>())
  const statusChanged = useRef<number | null>(null)
  useFocusHandoff(true, { busy: busy !== null, onFail: () => (statusChanged.current === null ? null : statusButtons.current.get(statusChanged.current)) })

  const setStatus = async (m: Option) => {
    const status = m.status === 'Retired' ? 'Active' : 'Retired'
    statusChanged.current = m.id
    setBusy(m.id)
    try {
      await api(`/menu/${m.id}`, { method: 'PATCH', body: { status } })
      onChanged(status === 'Retired' ? `${m.type} retired. Teams can no longer log it.` : `${m.type} restored. Teams can log it again.`)
    } catch (e) {
      toast(errorText(e, 'The change could not be saved. Try again.'), 'error')
    } finally {
      setBusy(null)
    }
  }

  if (!menu.length)
    return (
      <EmptyState
        title="No menu options yet"
        text="Teams can still log “Other” entries. Add an option so teams can log from the menu."
        action={
          canEdit && (
            <Button size="sm" onClick={onAdd}>
              Add option
            </Button>
          )
        }
      />
    )

  return (
    <Card>
      {/* The edge fade is off while an option editor is open, so it never crosses the form. */}
      <ScrollRegion label="Menu options" fade={editing === null}>
        {/* Phones show the two middle columns under each option's description, as the accounts table shows its links, so
            nothing scrolls sideways (D193). */}
        <table className="w-full min-w-145 text-left text-sm max-sm:min-w-0">
          <caption className="sr-only">Menu options</caption>
          <thead className="border-b border-ink text-xs text-ink">
            <tr>
              <th scope="col" className="px-6 py-3 font-semibold max-sm:px-4">
                Option
              </th>
              <th scope="col" className="px-3 py-3 font-semibold max-sm:hidden">
                Definition of done
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-3 font-semibold max-sm:hidden">
                Suggested focus · outcome
              </th>
              <th scope="col" className="px-6 py-3 font-semibold max-sm:px-4">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {menu.map((m) =>
              editing === m.id ? (
                <tr key={m.id}>
                  <td colSpan={4} className="bg-brand-tint px-6 py-5 max-sm:px-4">
                    <p className="mb-4 text-base font-semibold text-ink">Edit {m.type}</p>
                    <OptionForm
                      option={m}
                      autoFocus
                      onCancel={() => setEditing(null)}
                      onSaved={(message) => {
                        setEditing(null)
                        onChanged(message)
                      }}
                      onStale={onStale}
                    />
                  </td>
                </tr>
              ) : (
                <tr key={m.id} className="align-top">
                  <td className="px-6 py-4 max-sm:px-4">
                    <span className={cx('font-semibold', m.status === 'Retired' ? 'text-muted' : 'text-ink')}>{m.type}</span>
                    <span className="block text-sm text-ink-soft">{m.description}</span>
                    <span className="mt-1.5 block text-sm text-ink-soft sm:hidden">Definition of done: {m.definitionOfDone}</span>
                    <span className="mt-1 block text-sm text-pretty text-ink sm:hidden">
                      Suggested focus: {measureName(m.focusItem)}
                      <span className="mt-0.5 block text-ink-soft">Outcome: {outcomeName(m.outcome)}</span>
                    </span>
                  </td>
                  <td className="px-3 py-4 text-sm text-ink-soft max-sm:hidden">{m.definitionOfDone}</td>
                  {/* The focus item in ink, its outcome under it in the softer gray, as the interventions list sets them. */}
                  <td className="px-3 py-4 text-sm text-pretty text-ink max-sm:hidden">
                    {measureName(m.focusItem)}
                    <span className="mt-0.5 block text-ink-soft">{outcomeName(m.outcome)}</span>
                  </td>
                  <td className="px-6 py-4 max-sm:px-4">
                    <Chip tone={m.status === 'Retired' ? 'outline' : 'neutral'}>{m.status}</Chip>
                    {/* The row actions stack on a phone and sit side by side from 640 px. */}
                    {canEdit && (
                      <div className="mt-2 flex flex-col items-start gap-1 sm:flex-row sm:gap-4">
                        <button
                          ref={(el) => {
                            if (el) editButtons.current.set(m.id, el)
                            else editButtons.current.delete(m.id)
                          }}
                          type="button"
                          onClick={() => edit(m.id)}
                          aria-label={`Edit ${m.type}`}
                          className={rowAction}
                        >
                          Edit
                        </button>
                        <button
                          ref={(el) => {
                            if (el) statusButtons.current.set(m.id, el)
                            else statusButtons.current.delete(m.id)
                          }}
                          type="button"
                          onClick={() => setStatus(m)}
                          disabled={busy === m.id}
                          aria-label={`${m.status === 'Retired' ? 'Restore' : 'Retire'} ${m.type}`}
                          className={rowAction}
                        >
                          {m.status === 'Retired' ? 'Restore' : 'Retire'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </ScrollRegion>
    </Card>
  )
}

/** The message for an edit that changes nothing (UX-06), as the risk editor and Correct say it. */
const NOTHING_TO_SAVE = 'Nothing to save yet: change at least one field.'
/** G7: what an option made from a waiting "Other" entry starts with, and what adding it means (FR-01, D25). */
const OPTION_FROM_ENTRY = 'Name, focus item and outcome come from the “Other” entry. Add what the team does and the definition of done; the name can’t change later.'
/** The fields an edit can change. */
const EDITABLE = ['description', 'definitionOfDone', 'focusItem', 'outcome'] as const

/**
 * Add a menu option, or edit one (its name stays fixed). With autoFocus, its first field takes focus when it opens.
 * onStale: an edit was refused because the option changed meanwhile.
 */
function OptionForm({
  option,
  prefill,
  taken = [],
  autoFocus = false,
  onCancel,
  onSaved,
  onStale,
}: {
  option?: Option
  /** G7: a waiting "Other" entry's name, focus item and intended outcome for a new option; a value the form does not offer is left out. */
  prefill?: MenuLinkState['option']
  taken?: string[]
  autoFocus?: boolean
  onCancel: () => void
  onSaved: (message: string) => void
  onStale?: () => void
}) {
  const { meta } = useAuth()
  // The option as the form opened it. An edit is compared with it, and saved only while the option still holds it, so an
  // edit from a stale tab never overwrites a change saved meanwhile (B08, as categorizing does, UX-11).
  const [opened] = useState(option)
  const [start] = useState(() => ({
    type: typeof prefill?.name === 'string' ? prefill.name.trim().slice(0, 60) : '',
    description: '',
    definitionOfDone: '',
    focusItem: meta.items.some((i) => i.id !== 'Q00' && i.id === prefill?.focusItem) ? prefill!.focusItem : '',
    outcome: meta.outcomes.some((o) => o.id === prefill?.outcome) ? prefill!.outcome : '',
  }))
  const [type, setType] = useState(start.type)
  const [description, setDescription] = useState(opened?.description ?? '')
  const [definitionOfDone, setDefinitionOfDone] = useState(opened?.definitionOfDone ?? '')
  const [focusItem, setFocusItem] = useState<string>(opened?.focusItem ?? start.focusItem)
  const [outcome, setOutcome] = useState(opened?.outcome ?? start.outcome)
  const fields = { description: description.trim(), definitionOfDone: definitionOfDone.trim(), focusItem, outcome }
  const changed = opened ? EDITABLE.filter((k) => fields[k] !== opened[k]) : []
  // A field changed from what the form opened with (an option's own values, or empty, or an entry's) asks before the page
  // changes, until the option is saved (UX-03).
  useUnsavedChanges(opened ? changed.length > 0 : type.trim() !== start.type || EDITABLE.some((k) => fields[k] !== start[k]))
  // Once Save changes has been pressed, an edit that changes nothing says so, checked again as the form changes (UX-06,
  // B23), as the library and risk editors do.
  const [checked, setChecked] = useState(false)
  // The field whose problem the last save found: its message shows under it until that field is fixed (A11Y-07).
  const [problemAt, setProblemAt] = useState<OptionField | null>(null)
  // What the server said about the last save.
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const items = meta.items.filter((i) => i.id !== 'Q00')
  const id = useId()
  const submitButton = useRef<HTMLButtonElement>(null)
  const controls = {
    name: useRef<HTMLInputElement>(null),
    description: useRef<HTMLTextAreaElement>(null),
    definitionOfDone: useRef<HTMLTextAreaElement>(null),
    focusItem: useRef<HTMLSelectElement>(null),
    outcome: useRef<HTMLSelectElement>(null),
  }
  const focusAfterRender = useFocusAfterRender()
  // A save that fails keeps the form open, and focus that fell to the page while it was busy goes back to the save button.
  useFocusHandoff(true, { busy: saving, onFail: submitButton })

  /** What is wrong with one field, if anything. */
  const check = (field: OptionField): string | null => {
    if (field === 'name') {
      // An edited option keeps its name.
      if (opened) return null
      const name = type.trim()
      if (name.length < 3 || name.length > 60) return 'Give the option a name of 3 to 60 characters.'
      if (name.toLowerCase() === 'other') return '“Other” is always available, so it cannot be added.'
      if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) return 'A menu option with that name exists.'
      return null
    }
    if (field === 'description') {
      const d = description.trim()
      return d.length < 5 || d.length > 300 ? 'Describe what the team does in 5 to 300 characters.' : null
    }
    if (field === 'definitionOfDone') {
      const done = definitionOfDone.trim()
      return done.length < 5 || done.length > 300 ? 'Give a definition of done of 5 to 300 characters.' : null
    }
    if (field === 'focusItem') return focusItem ? null : 'Choose a suggested focus item.'
    return outcome ? null : 'Choose a suggested intended outcome.'
  }
  // One message at a time: the field the last save found, checked again as it changes, so the message goes once it is fixed.
  const message = problemAt ? check(problemAt) : null
  const messageAt = (field: OptionField) => (problemAt === field ? message : null)
  // A problem no one field holds, by the buttons: what the server said, or else an edit that changes nothing.
  const formMessage = error ?? (checked && opened && !changed.length && !OPTION_FIELDS.some((f) => check(f)) ? NOTHING_TO_SAVE : null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setChecked(true)
    // The first field in form order with a problem shows its message and takes focus.
    const first = OPTION_FIELDS.find((f) => check(f)) ?? null
    setProblemAt(first)
    if (first) {
      focusAfterRender(() => controls[first].current)
      return
    }
    // Save changes stays enabled: an edit that changes nothing says so by the buttons, and the editor stays open (B23).
    if (opened && !changed.length) return
    setSaving(true)
    try {
      if (opened) {
        // Only the changed fields, each with the value the form opened with.
        const changes = Object.fromEntries(changed.map((k) => [k, fields[k]]))
        const from = Object.fromEntries(changed.map((k) => [k, opened[k]]))
        await api(`/menu/${opened.id}`, { method: 'PATCH', body: { ...changes, from } })
        onSaved(`${opened.type} updated.`)
      } else {
        await api('/menu', { body: { type: type.trim(), ...fields } })
        onSaved(`${type.trim()} added. Teams can log it now.`)
      }
    } catch (err) {
      setError(errorText(err, 'The server could not be reached. Check your connection and try again.'))
      setSaving(false)
      // The option changed meanwhile (B08): the form keeps what was typed and says so, and the list loads again, so Cancel
      // shows the option as it is now.
      if (opened && err instanceof ApiError && err.status === 409) onStale?.()
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {prefill && (
        <p id={`${id}-copied`} className="max-w-xl text-pretty text-sm text-ink-soft">
          {OPTION_FROM_ENTRY}
        </p>
      )}
      {!opened && (
        <div className="max-w-md">
          <label className="block">
            <span className={labelCls}>Name</span>
            <input
              ref={controls.name}
              value={type}
              onChange={(e) => setType(e.target.value)}
              maxLength={60}
              required
              autoComplete="off"
              placeholder="For example: Peer feedback circles"
              autoFocus={autoFocus && !prefill}
              className={cx(control, 'h-11 sm:h-10')}
              {...invalidProps(id, 'name', messageAt('name'))}
            />
          </label>
          <FieldError prefix={id} field="name" message={messageAt('name')} alert />
        </div>
      )}
      {/* Each field and its message share a grid cell. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="block">
            <span className={labelCls}>What the team does</span>
            {/* An edited option keeps its name, so this is its first field; an entry's option starts here too, the first
                field the person writes. */}
            <textarea
              ref={controls.description}
              rows={3}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              autoFocus={autoFocus && (!!opened || !!prefill)}
              aria-describedby={prefill ? `${id}-copied` : undefined}
              className={cx(control, 'py-2')}
              {...invalidProps(id, 'description', messageAt('description'))}
            />
          </label>
          <FieldError prefix={id} field="description" message={messageAt('description')} alert />
        </div>
        <div>
          <label className="block">
            <span className={labelCls}>Definition of done</span>
            <textarea
              ref={controls.definitionOfDone}
              rows={3}
              maxLength={300}
              value={definitionOfDone}
              onChange={(e) => setDefinitionOfDone(e.target.value)}
              required
              className={cx(control, 'py-2')}
              {...invalidProps(id, 'definitionOfDone', messageAt('definitionOfDone'))}
            />
          </label>
          <FieldError prefix={id} field="definitionOfDone" message={messageAt('definitionOfDone')} alert />
        </div>
        <div>
          <label className="block">
            <span className={labelCls}>Suggested focus item</span>
            <select ref={controls.focusItem} value={focusItem} onChange={(e) => setFocusItem(e.target.value)} required className={cx(control, 'h-11 sm:h-10')} {...invalidProps(id, 'focusItem', messageAt('focusItem'))}>
              {!focusItem && (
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
          <FieldError prefix={id} field="focusItem" message={messageAt('focusItem')} alert />
        </div>
        <div>
          <label className="block">
            <span className={labelCls}>Suggested intended outcome</span>
            <select ref={controls.outcome} value={outcome} onChange={(e) => setOutcome(e.target.value)} required className={cx(control, 'h-11 sm:h-10')} {...invalidProps(id, 'outcome', messageAt('outcome'))}>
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
          <FieldError prefix={id} field="outcome" message={messageAt('outcome')} alert />
        </div>
      </div>
      {/* The server's answer to a save, or an edit that changes nothing; the form's own checks show at their fields. */}
      {formMessage && <Alert>{formMessage}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button ref={submitButton} type="submit" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {opened ? 'Save changes' : 'Add option'}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** A copy of a record without one key. */
function without<T>(record: Record<string, T>, key: string) {
  const next = { ...record }
  delete next[key]
  return next
}

/** The side card: "Other" entries in the HR business partner's units that still need a menu category. */
function OtherEntries({ entries, menu, onChanged }: { entries: Entry[]; menu: Option[]; onChanged: (message?: string) => void }) {
  // Entries categorized or undone on this visit keep their place, with the category and Undo, until the page is left
  // (R-15, as on Check-ins), so focus can follow even while the list reloads; the server's own copy wins once it has one.
  const [touched, setTouched] = useState<Record<string, Entry>>({})
  const [categorized, setCategorized] = useState<Record<string, CategorizedDto>>({})
  const byId = new Map<string, Entry>([...Object.values(touched), ...entries].map((e) => [e.id, e]))
  const rows = [...byId.values()].sort((a, b) => a.teamName.localeCompare(b.teamName, 'en', { numeric: true }) || a.startDate.localeCompare(b.startDate))
  // The heading leads with how many still wait; rows categorized on this visit, shown with Undo, no longer count (D193).
  const waiting = rows.filter((e) => !categorized[e.id]).length
  // A Needs attention item opens this page at its entry (?entry=, as Check-ins does with ?intervention=): the entry is
  // marked and its link takes focus.
  const [params] = useSearchParams()
  const marked = params.get('entry')
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const first = list.current?.querySelector<HTMLElement>('li[data-highlight] a')
    if (!first) return
    first.focus({ preventScroll: true })
    first.scrollIntoView({ block: 'center' })
    // Only on arrival: reloads after categorizing keep focus where the user is.
  }, [marked])
  // An entry whose category changed meanwhile, and its place in the list: once the list reloads it can be gone, its
  // controls with it, and focus goes to the first control of the entry now in its place (or the last one), or to the
  // note that none is waiting (A11Y-01).
  const [stale, setStale] = useState<{ id: string; at: number } | null>(null)
  const noneWaiting = useRef<HTMLParagraphElement>(null)
  useFocusHandoff(stale !== null && rows.some((e) => e.id === stale.id), {
    onClose: () => (stale ? list.current?.querySelectorAll(':scope > li')[Math.min(stale.at, rows.length - 1)]?.querySelector<HTMLElement>('select, button') : null),
    fallback: noneWaiting,
  })
  return (
    <Card className="min-w-0">
      <CardHeader eyebrow="“Other” entries" title={waiting ? `${waiting} waiting to be categorized` : 'Waiting to be categorized'} />
      {rows.length ? (
        <ul ref={list} className="divide-y divide-line">
          {rows.map((e) => (
            <EntryRow
              key={e.id}
              entry={e}
              menu={menu}
              highlighted={e.id === marked}
              savedAs={categorized[e.id]}
              onSaved={(saved, message) => {
                setTouched((t) => ({ ...t, [e.id]: e }))
                setCategorized((c) => ({ ...c, [e.id]: saved }))
                onChanged(message)
              }}
              onUndone={(undone) => {
                setCategorized((c) => without(c, e.id))
                // Waiting again: the row stays, with the category list. Back to an earlier category (one set through the
                // API, D51): the entry shows as the server has it.
                if (undone.category) setTouched((t) => without(t, e.id))
                onChanged(undone.message)
              }}
              onStale={() => {
                // Refused because the category changed meanwhile, in another tab or by someone else (UX-11): the entry
                // shows as the server has it.
                setStale({ id: e.id, at: rows.indexOf(e) })
                setCategorized((c) => without(c, e.id))
                setTouched((t) => without(t, e.id))
                onChanged()
              }}
            />
          ))}
        </ul>
      ) : (
        <p ref={noneWaiting} className="px-6 py-4 text-sm text-ink-soft">
          None are waiting in your units. New ones appear here when teams log them.
        </p>
      )}
      {/* The measure goes on the inner span, so the divider still spans the card. */}
      <p className="border-t border-line px-6 py-3 text-xs text-muted">
        <span className="block max-w-md">&ldquo;Other&rdquo; entries can receive verdicts but join the playbook only after they are categorized.</span>
      </p>
    </Card>
  )
}

function EntryRow({
  entry,
  menu,
  highlighted,
  savedAs,
  onSaved,
  onUndone,
  onStale,
}: {
  entry: Entry
  menu: Option[]
  /** The entry a Needs attention item links to. */
  highlighted: boolean
  /** The category saved on this visit, with the change Undo names. */
  savedAs?: CategorizedDto
  onSaved: (saved: CategorizedDto, message: string) => void
  onUndone: (undone: UndoneDto) => void
  /** The server refused a category or an undo because the category changed meanwhile. */
  onStale: () => void
}) {
  const toast = useToast()
  const id = `categorize-${entry.id}`
  const [category, setCategory] = useState('')
  // Categorizing takes a second step, since an entry from the original data then joins the playbook (R-15).
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const name = entry.otherName ?? 'Unnamed entry'
  // Which entry a control is for: one "Other" entry logged for several teams is listed once per team (as on Check-ins).
  const which = `${name}, ${entry.teamName}`

  // The pressed control disappears, so focus moves to its replacement instead of falling to the page (as on Check-ins):
  // Confirm category when the confirmation opens, Undo after a save, and the category list after Cancel or Undo.
  const view = savedAs ? 'saved' : confirming ? 'confirm' : 'choose'
  const selectRef = useRef<HTMLSelectElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    if (view === 'saved') undoRef.current?.focus()
    else if (view === 'confirm') confirmRef.current?.focus()
    else selectRef.current?.focus()
  }, [view])
  // A failed save or undo leaves the row as it was, so focus that fell to the page while its button was busy goes back to it.
  const wasSaving = useRef(false)
  useEffect(() => {
    if (wasSaving.current && !saving && document.activeElement === document.body) (view === 'saved' ? undoRef : confirmRef).current?.focus()
    wasSaving.current = saving
  }, [saving, view])

  // The server saves a category only over the one this row showed, none while the entry waits, and Undo names the change
  // this row made, so a stale tab never stacks a second category or takes back someone else's (UX-11).
  const save = async () => {
    setSaving(true)
    try {
      const res = await api<CategorizedDto>(`/interventions/${entry.id}/categorize`, { body: { category, from: null } })
      setConfirming(false)
      setCategory('')
      onSaved(res, `${name} is now categorized as ${res.category}.`)
    } catch (e) {
      toast(errorText(e, 'The category could not be saved. Try again.'), 'error')
      if (e instanceof ApiError && e.status === 409) onStale()
    } finally {
      setSaving(false)
    }
  }

  const undo = async () => {
    setSaving(true)
    try {
      const res = await api<UndoneDto>(`/interventions/${entry.id}/categorize/undo`, { body: { changeId: savedAs?.changeId } })
      onUndone(res)
    } catch (e) {
      toast(errorText(e, 'The category could not be undone. Try again.'), 'error')
      // Someone else already changed it: show the entry as the server now has it.
      if (e instanceof ApiError && e.status === 409) onStale()
    } finally {
      setSaving(false)
    }
  }

  return (
    <li
      data-highlight={highlighted || undefined}
      aria-current={highlighted || undefined}
      // The brand bar and tint Check-ins uses for a linked row.
      className={cx('break-words py-4', highlighted ? 'border-l-3 border-l-brand bg-brand-tint pl-5.25 pr-6' : 'px-6')}
    >
      <p className="text-sm font-semibold">
        {/* 2 px of padding, as a TextLink has, so the name is a target at least 24 px tall (E2E-14); the negative margin
            keeps the lines where they were. A one-word name wider than the row breaks inside the word (log-4). */}
        <Link to={`/interventions/${entry.id}`} className="-my-0.5 inline-block py-0.5 wrap-anywhere">
          {name}
        </Link>
      </p>
      {/* The focus item's name stays on one line, as Admin's names do; the longest fits the narrowest row. */}
      <p className="mt-0.5 text-sm text-pretty text-ink-soft">
        {entry.teamName} · started {formatShortDate(entry.startDate)} · <span className="whitespace-nowrap">{measureName(entry.focusItem)}</span>
      </p>
      {savedAs ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="inline-flex items-center gap-1.5 text-sm text-ink">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
            Categorized as <span className="font-semibold">{savedAs.category}</span>
          </p>
          <Button ref={undoRef} variant="ghost" size="sm" disabled={saving} onClick={undo} aria-label={`Undo the category for ${which}`}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Undo
          </Button>
        </div>
      ) : confirming ? (
        // The confirm style of "Approve for leaders"; the question names the group, and the sentence describes the confirm button.
        <div role="group" aria-labelledby={`${id}-ask`} className="mt-3 border-l-3 border-brand bg-brand-tint px-4 py-3">
          <p id={`${id}-ask`} className="text-sm font-semibold text-ink">Categorize as {category}?</p>
          {/* Entries logged during use never join the playbook (PRD Section 8, D27), so the sentence says so for them. */}
          <p id={`${id}-means`} className="mt-1 text-sm leading-relaxed text-ink">
            {categorizeText(name, category, entry.loggedDuringUse)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button ref={confirmRef} size="sm" disabled={saving} onClick={save} aria-describedby={`${id}-means`}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Confirm category
            </Button>
            <Button size="sm" variant="secondary" disabled={saving} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        // The list keeps room for "Categorize as…" (155 px in a phone's 16 px text); where that and Categorize do not fit
        // side by side, Categorize wraps below it (E2E-12).
        <div className="mt-3 flex flex-wrap gap-2">
          <select
            ref={selectRef}
            aria-label={`Category for ${which}`}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-10 min-w-0 max-w-sm grow basis-39 rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base text-ink transition-colors focus:border-focus sm:text-sm"
          >
            <option value="">Categorize as…</option>
            {menu.map((m) => (
              <option key={m.id} value={m.type}>
                {m.type}
                {m.status === 'Retired' ? ' (retired)' : ''}
              </option>
            ))}
          </select>
          <Button variant="secondary" onClick={() => setConfirming(true)} disabled={!category}>
            Categorize
          </Button>
        </div>
      )}
    </li>
  )
}
