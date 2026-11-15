// Reference library (FR-20), open to every role. Gallup wording, discussion questions and review
// questions appear unaltered and attributed; administrators may edit only ImpactLoop's own entries.
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { LibraryDto } from '../types'
import { measureName, outcomeDef } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { plural } from '../lib/format'
import { useUnsavedChanges } from '../lib/unsaved'
import { useUrlChoice } from '../lib/urlState'
import { useAuth } from '../components/layout/AuthContext'
import { FieldError, fieldErrorId, FormError, invalidProps, useFocusAfterRender } from '../components/ui/fields'
import { Button, ButtonLink, Card, CardHeader, Container, cx, KeyValue, PageHeader, RAIL_GRID, tabPanelProps, Tabs, TEXT_ACTION, TextLink, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

type Tab = 'items' | 'measures' | 'menu'
type Entry = LibraryDto['entries'][number]

const TABS: { value: Tab; label: string }[] = [
  { value: 'items', label: 'Q12 items' },
  { value: 'measures', label: 'Measures and methods' },
  { value: 'menu', label: 'Menu descriptions' },
]

// Gallup's field: a gray fill with a 2 px rule that turns the focus blue on focus (red while it has a problem).
const INPUT = 'w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base font-normal normal-case tracking-normal text-ink transition-colors placeholder:text-muted focus:border-focus aria-[invalid=true]:border-danger sm:text-sm'
/** The server's shortest title and text for an entry. */
const TITLE_MIN = 3
const TEXT_MIN = 10
/** ImpactLoop's entry categories as their groups' headings (D193); any other category heads its group as it is. */
const CATEGORY_HEADINGS: Record<string, string> = { Measure: 'Measures', Method: 'Methods', Item: 'Items' }

/** A list split into groups by a key, the groups in the order their first members appear. */
function groupBy<T>(xs: T[], key: (x: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const x of xs) {
    const group = groups.get(key(x))
    if (group) group.push(x)
    else groups.set(key(x), [x])
  }
  return [...groups.values()]
}

export default function LibraryPage() {
  // The tab lives in the address (UX-07), so a reload, Back and a shared link keep it.
  const [tab, setTab] = useUrlChoice<Tab>('tab', 'items', TABS.map((t) => t.value))
  const panelId = useId()
  const lib = useApi<LibraryDto>('/library')
  return (
    <Container>
      <PageHeader
        eyebrow="Reference library"
        title="Definitions, items, and method notes"
        description="Everything ImpactLoop cites in its answers."
      />
      <Tabs label="Library sections" value={tab} onChange={setTab} options={TABS} panelId={panelId} />
      {/* Loading and error states keep the tabs' left edge (their own Container's padding is dropped here). */}
      <div {...tabPanelProps(panelId, tab)} className="mt-8 [&>.max-w-page]:px-0">
        <Loadable state={lib} label="Loading the library">
          {(d) => (
            <>
              {tab === 'items' && (
                // The Q12 list leads; the review questions sit in the right column (below it on phones).
                <div className={cx('grid grid-cols-1 gap-8 lg:items-start', RAIL_GRID)}>
                  <Items d={d} />
                  <ReviewQuestions d={d} />
                </div>
              )}
              {tab === 'measures' && <Entries d={d} reload={lib.reload} />}
              {tab === 'menu' && <Menu d={d} />}
            </>
          )}
        </Loadable>
      </div>
    </Container>
  )
}

function Items({ d }: { d: LibraryDto }) {
  if (!d.items.length) return <EmptyState title="No survey items loaded" text="The Q12 wording loads with the reference data at setup. Ask an administrator to run the setup again." />
  return (
    <Card className="max-sm:border-x-0 max-sm:border-t-0">
      {/* Each of Gallup's levels is named once, over its items (D193); Q00, its own level, stands first without a name. */}
      <div className="divide-y divide-line">
        {groupBy(d.items, (i) => i.level).map((items) => {
          const [first] = items
          const level = first.level !== first.name ? [first.level, first.foundation && 'foundation items'].filter(Boolean).join(' · ') : null
          return (
            <div key={first.level}>
              {level && <h2 className="px-0 pt-5 font-sans text-xs font-semibold text-muted sm:px-6">{level}</h2>}
              <ul className="divide-y divide-line">
                {items.map((i) => (
                  <li key={i.id} className={cx('grid grid-cols-[40px_minmax(0,1fr)] gap-3 px-0 py-5 sm:grid-cols-[48px_minmax(0,1fr)] sm:gap-4 sm:px-6', level && 'first:pt-3')}>
                    <span translate="no" className="tabular text-base font-normal leading-6 text-ink-soft">{i.id}</span>
                    <div>
                      <p className="text-base font-semibold text-ink">{i.name}</p>
                      {i.id === 'Q00' && <p className="text-xs text-muted">December annual survey only</p>}
                      {i.wording && <p className="mt-2 font-serif text-lg italic leading-snug text-pretty text-ink">&ldquo;{i.wording}&rdquo;</p>}
                      {i.discussion.length > 0 && (
                        <details className="group mt-3">
                          <InlineSummary>
                            Discussion questions<span className="sr-only"> for {i.id}, {i.name}</span> <span className="font-normal text-muted">{i.discussion.length}</span>
                          </InlineSummary>
                          <ol className="mt-2 list-decimal space-y-1.5 pl-10 text-sm leading-relaxed text-ink-soft">
                            {i.discussion.map((q) => (
                              <li key={q}>{q}</li>
                            ))}
                          </ol>
                        </details>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      <div className="space-y-1 border-t border-line px-0 py-4 text-xs leading-relaxed text-muted sm:px-6">
        <p className="max-w-md text-pretty">Q01 to Q12 are rated from 1 (strongly disagree) to 5 (strongly agree); Q00 from 1 (extremely dissatisfied) to 5 (extremely satisfied).</p>
        <p className="max-w-md text-pretty">
          {d.gallupSource} {d.gallupNotice}
        </p>
      </div>
    </Card>
  )
}

function ReviewQuestions({ d }: { d: LibraryDto }) {
  if (!d.reviewQuestions.length) return <EmptyState title="No review questions loaded" text="They load with the reference data at setup. Ask an administrator to run the setup again." />
  return (
    // Stays in view beside the long item list on wide screens.
    <aside aria-labelledby="library-review-questions" className="lg:sticky lg:top-19">
      <Card as="div" className="p-6 max-sm:border-0 max-sm:px-0 max-sm:pt-0">
        <h2 id="library-review-questions" className="mb-4 font-serif text-xl leading-tight text-ink">
          Review questions
        </h2>
        <ol className="space-y-2 font-serif text-lg italic text-pretty text-ink">
          {d.reviewQuestions.map((q) => (
            <li key={q}>&ldquo;{q}&rdquo;</li>
          ))}
        </ol>
        <p className="mt-4 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">
          Teams ask these in later reviews.
        </p>
        {/* The items card carries the Gallup notice; without it, attribute the questions here. */}
        {!d.items.length && (
          <p className="mt-3 max-w-md text-xs leading-relaxed text-pretty text-muted">
            {d.gallupSource} {d.gallupNotice}
          </p>
        )}
      </Card>
    </aside>
  )
}

function Entries({ d, reload }: { d: LibraryDto; reload: () => void }) {
  const { user } = useAuth()
  const id = useId()
  if (!d.entries.length) return <EmptyState title="No measures or method notes yet" text="ImpactLoop’s explanations load with the reference data at setup. Ask an administrator to run the setup again." />
  return (
    <>
      {/* One group per category, in first-seen order, naming its sources once; each entry opens from its title (D193). */}
      <div className="grid grid-cols-1 gap-10 md:grid-cols-2">
        {groupBy(d.entries, (e) => e.category).map((entries, g) => (
          <section key={entries[0].category} aria-labelledby={`${id}-${g}`}>
            <h2 id={`${id}-${g}`} className="font-serif text-2xl leading-tight text-ink">
              {CATEGORY_HEADINGS[entries[0].category] ?? entries[0].category}
            </h2>
            <p className="mt-1 text-xs text-muted">{[...new Set(entries.map((e) => e.source))].join(' · ')}</p>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {entries.map((e) => (
                // Only ImpactLoop's own entries are editable; Gallup wording never is.
                <EntryRow key={e.id} entry={e} editable={user.role === 'admin' && e.source.startsWith('ImpactLoop')} onSaved={reload} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {user.role === 'hrbp' && <LinksGuide />}
    </>
  )
}

/** New copy (J2): the links an HR business partner can put in a follow-up note. Each shape opens a page and never sends or saves. */
const LINKS_GUIDE = {
  title: 'Links into ImpactLoop',
  intro: 'A link in a note or invitation opens ImpactLoop ready to finish; it never sends or saves anything.',
  links: [
    { shapes: ['/ask?q=<request>'], text: 'Opens Loopy with the request typed in its box and not sent, for the person to read and ask. Up to 500 characters. For HR business partners and managers.' },
    { shapes: ['/ask?mode=log&q=<description>'], text: 'Opens Loopy ready to log, with the description typed in and not sent. Up to 600 characters. Loopy’s card saves nothing until the person confirms it.' },
    {
      shapes: ['/log?team=G&type=Coaching&focus=Q05&outcome=turnover'],
      text: 'Opens Log intervention with up to four fields filled in: a team in the person’s scope (repeat team= for several teams), an active menu option by its name, a focus item from Q01 to Q12, and an intended outcome (turnover, absenteeism, productivity or csat). Any other value is left blank; the person adds the start date, owner and check-in interval, then saves.',
    },
    { shapes: ['/teams/G', '/interventions/IL-1050', '/interventions?teamId=G'], text: 'Opens a team’s results, one intervention, or a team’s interventions. Each person sees only what their role and scope allow.' },
  ],
  tips: [
    'Someone signed in to ImpactLoop in that browser goes straight to the link’s page, from an email or a calendar too; anyone else signs in first and lands on it after.',
    'Keep names out of links: an address stays in browser history. Team letters, entry ids and menu options are enough.',
    'Write full dates, such as November 2, 2026: “next Monday” moves with the day the link is opened.',
  ],
}

function LinksGuide() {
  // Full addresses, ready to copy into a note.
  const origin = window.location.origin
  return (
    <section aria-labelledby="library-links" className="mt-12 max-w-3xl border-t border-line pt-8">
      <h2 id="library-links" className="font-serif text-2xl leading-tight text-ink">
        {LINKS_GUIDE.title}
      </h2>
      <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">{LINKS_GUIDE.intro}</p>
      {/* A how-to, one click away (D193). */}
      <details className="group mt-4">
        <InlineSummary>
          Link shapes and tips
        </InlineSummary>
        <dl className="mt-4 divide-y divide-line border-y border-line">
          {LINKS_GUIDE.links.map((l) => (
            <div key={l.shapes[0]} className="py-4">
              <dt className="break-all font-mono text-sm font-semibold text-ink">
                {l.shapes.map((s) => (
                  <span key={s} className="block">
                    {origin + s}
                  </span>
                ))}
              </dt>
              <dd className="mt-1 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">{l.text}</dd>
            </div>
          ))}
        </dl>
        <ul className="mt-4 max-w-xl list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-soft">
          {LINKS_GUIDE.tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </section>
  )
}

function EntryRow({ entry, editable, onSaved }: { entry: Entry; editable: boolean; onSaved: () => void }) {
  const toast = useToast()
  // Show the saved text right away; the reloaded library replaces it.
  const [e, setE] = useState(entry)
  const [shown, setShown] = useState(entry)
  if (entry !== shown) {
    setShown(entry)
    setE(entry)
  }
  const [editing, setEditing] = useState(false)
  // An entry once edited stays open, so its saved (or kept) text shows when the editor closes.
  const [edited, setEdited] = useState(false)
  const [title, setTitle] = useState(entry.title)
  const [body, setBody] = useState(entry.body)
  const [busy, setBusy] = useState(false)
  // Once Save entry has been pressed, the editor is checked again as it changes, so a message goes once it is dealt with.
  const [checked, setChecked] = useState(false)
  const changed = title.trim() !== e.title || body.trim() !== e.body
  // An open editor with a change not yet saved asks before the page changes (UX-03).
  useUnsavedChanges(editing && changed)
  const problems = {
    title: title.trim().length < TITLE_MIN ? `Give the entry a title of at least ${TITLE_MIN} characters.` : null,
    text: body.trim().length < TEXT_MIN ? `Write at least ${TEXT_MIN} characters of text.` : null,
  }
  const messages = checked ? problems : { title: null, text: null }
  // Save entry stays enabled unless it is busy or a field is empty: an entry that changes nothing says so (UX-06).
  const nothing = checked && !problems.title && !problems.text && !changed ? 'Nothing to save yet: change the title or text.' : null
  const id = useId()
  const editButton = useRef<HTMLButtonElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const textField = useRef<HTMLTextAreaElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const focusAfterRender = useFocusAfterRender()
  // Edit hides while the editor is open: Title takes focus, Edit gets it back on Cancel or once the entry is saved, and a
  // save that fails returns it to Save entry.
  useFocusHandoff(editing, { onOpen: titleField, onClose: editButton, busy, onFail: saveButton })

  const start = () => {
    setTitle(e.title)
    setBody(e.body)
    setChecked(false)
    setEditing(true)
    setEdited(true)
  }
  const save = async (ev: FormEvent) => {
    ev.preventDefault()
    if (busy) return
    setChecked(true)
    const first = problems.title ? titleField : problems.text ? textField : null
    if (first) {
      focusAfterRender(() => first.current)
      return
    }
    if (!changed) return
    setBusy(true)
    try {
      const next = await api<Entry>(`/library/${e.id}`, { method: 'PATCH', body: { title: title.trim(), body: body.trim() } })
      setE({ ...e, title: next.title, body: next.body })
      setEditing(false)
      toast(`${e.id} saved.`)
      onSaved()
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'The entry could not be saved. Try again.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex items-start gap-3 break-words">
      {editing ? (
        // A form, so Enter in the title saves the entry.
        <form onSubmit={save} noValidate className="min-w-0 flex-1 space-y-3 py-4">
          <div>
            <label className="flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
              Title
              <input
                ref={titleField}
                value={title}
                onChange={(ev) => setTitle(ev.target.value)}
                required
                maxLength={80}
                autoComplete="off"
                className={cx(INPUT, 'h-11 sm:h-10')}
                {...invalidProps(id, 'title', messages.title)}
              />
            </label>
            <FieldError prefix={id} field="title" message={messages.title} alert />
          </div>
          <div>
            <label className="flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
              Text
              {/* The count left is the field's hint, read before any message, so the 800 limit is not a silent stop (D197). */}
              <textarea
                ref={textField}
                value={body}
                onChange={(ev) => setBody(ev.target.value)}
                required
                rows={6}
                maxLength={800}
                className={cx(INPUT, 'py-2 leading-relaxed')}
                {...invalidProps(id, 'text', messages.text)}
                aria-describedby={messages.text ? `${id}-left ${fieldErrorId(id, 'text')}` : `${id}-left`}
              />
            </label>
            <FieldError prefix={id} field="text" message={messages.text} alert />
          </div>
          <p id={`${id}-left`} className="tabular text-xs text-muted">
            {800 - body.length} characters left.
          </p>
          <FormError message={nothing} />
          <div className="flex flex-wrap gap-3">
            <Button ref={saveButton} type="submit" size="sm" disabled={busy || !title.trim() || !body.trim()}>
              {busy ? 'Saving…' : 'Save entry'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        // Closed to its title and id, as Load history is; Edit stays beside it, never inside the summary (D193).
        <details open={edited} className="group min-w-0 flex-1">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-2 py-3 text-sm font-semibold text-ink transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />
            <span className="min-w-0 flex-1">{e.title}</span>
            <span translate="no" className="tabular text-xs font-normal text-muted">
              {e.id}
            </span>
          </summary>
          <p className="pb-4 pl-8 pr-2 text-sm leading-relaxed text-pretty text-ink">{e.body}</p>
        </details>
      )}
      {editable && !editing && (
        <Button ref={editButton} size="sm" variant="ghost" className="mt-1.5 shrink-0" onClick={start} aria-label={`Edit ${e.id}, ${e.title}`}>
          Edit
        </Button>
      )}
    </li>
  )
}

function Menu({ d }: { d: LibraryDto }) {
  const { user } = useAuth()
  const intended = (o: string) => outcomeDef(o)?.intendedOutcome ?? measureName(o)
  if (!d.menu.length)
    return (
      <EmptyState
        title="No active menu options"
        text="HR business partners keep the intervention menu. Until options are added, teams can log an Other intervention."
        action={
          user.screens.includes('menu') ? (
            <ButtonLink to="/menu" variant="secondary" size="sm">
              Open the menu
            </ButtonLink>
          ) : undefined
        }
      />
    )
  return (
    <Card className="max-sm:border-x-0">
      <CardHeader
        title={`${plural(d.menu.length, 'option')} plus Other`}
        action={user.screens.includes('menu') ? <TextLink to="/menu">Open Menu</TextLink> : undefined}
        className="max-sm:px-0"
      />
      <ul className="divide-y divide-line">
        {d.menu.map((m) => (
          <li key={m.id} className="px-0 py-5 sm:px-6">
            <p className="text-base font-semibold text-ink">{m.type}</p>
            <p className="mt-0.5 text-sm text-ink-soft">{m.description}</p>
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-6">
              <KeyValue label="Definition of done">{m.definitionOfDone}</KeyValue>
              <KeyValue label="Suggested focus">{measureName(m.focusItem)}</KeyValue>
              <KeyValue label="Intended outcome">{intended(m.outcome)}</KeyValue>
            </dl>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** A styled disclosure summary for secondary details inside a list item. */
function InlineSummary({ children }: { children: ReactNode }) {
  return (
    <summary className={cx('inline-flex min-h-6 cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden', TEXT_ACTION)}>
      <ChevronRight className="-ml-1.5 h-4 w-4 transition-transform group-open:rotate-90" aria-hidden />
      {children}
    </summary>
  )
}
