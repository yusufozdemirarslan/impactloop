// Administration (PRD Section 4, FR-16): the accounts list (one account holds every role, D35), and the
// quarterly data loads and reset. Administrators see no results data.
import { Fragment, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { AdminDataDto, AdminUsersDto, LoadCheck, Role } from '../types'
import { LOAD_CHECKS, ROLE_LABELS } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { andList, formatDate, plural, quarterLabel, shortDay } from '../lib/format'
import { useUnsavedChanges } from '../lib/unsaved'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, CardHeader, Chip, Container, cx, PageHeader, RAIL_GRID, ScrollRegion, useFocusHandoff } from '../components/ui/primitives'
import { ErrorState, LoadingState } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'
import { formatUsd, managerSeats, monthlyTotalUsd, PRICE, PRICE_LABEL } from '../../shared/pricing'

type Account = AdminUsersDto['users'][number]
type Load = AdminDataDto['loads'][number]

/** Roles in PRD Section 4 order, which is also the order of the accounts table. */
const ROLES = Object.keys(ROLE_LABELS) as Role[]
/** The label shown for each of the seven FR-16 checks every load runs (keyed by the server's check names). */
const CHECK_LABELS: Record<(typeof LOAD_CHECKS)[number], string> = {
  'Required fields present': 'Required fields present',
  'Valid values': 'Valid values and units',
  'Responses within headcount': 'Responses within headcount',
  'Known teams': 'Known teams only',
  'Quarter order': 'Quarter follows the latest loaded quarter',
  'Synthetic marker': 'Synthetic marker present',
  'No person-level fields or free text': 'No person-level fields or free text beyond “Other” names',
}
const CHECKS = LOAD_CHECKS.map((check) => [check, CHECK_LABELS[check]] as const)
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)
const day = (iso: string) => iso.slice(0, 10)
/** Names joined as andList joins them, each kept on one line; `tail` stays on the last name's line, so no line starts with it. */
const namesOnOneLine = (names: string[], tail = ''): ReactNode =>
  names.map((n, i) => (
    <Fragment key={n}>
      {i > 0 && (i === names.length - 1 ? ' and ' : ', ')}
      <span className="whitespace-nowrap">
        {n}
        {i === names.length - 1 && tail}
      </span>
    </Fragment>
  ))
/** "Team C" or "Teams C and G", with the word kept on the first id's line. */
const teamIds = (ids: string[]): ReactNode => (
  <>
    <span className="whitespace-nowrap">
      {ids.length === 1 ? 'Team' : 'Teams'} {ids[0]}
    </span>
    {andList(ids).slice(ids[0].length)}
  </>
)

export default function AdminPage() {
  const data = useApi<AdminDataDto>('/admin/data')
  const users = useApi<AdminUsersDto>('/admin/users')
  return (
    <Container>
      <PageHeader
        eyebrow="Administration"
        title="Keep ImpactLoop running"
        description="One demo account holds every role and no account can be added; administrators see no results."
      />
      <div className={cx('grid grid-cols-1 gap-8', RAIL_GRID)}>
        {/* The data column comes first, so phones open on the current date and its actions; from lg it sits at the right (D193). */}
        <div className="min-w-0 space-y-8 lg:col-start-2 lg:row-start-1">
          <Pane state={data} label="Loading the data status">
            {(d) => <QuarterlyData d={d} reload={data.reload} />}
          </Pane>
        </div>
        <div className="min-w-0 space-y-8 lg:col-start-1 lg:row-start-1">
          <Pane state={users} label="Loading accounts">
            {(u) => (
              <>
                <Accounts u={u} reload={users.reload} />
                <SitesAndTeams u={u} />
              </>
            )}
          </Pane>
        </div>
      </div>
    </Container>
  )
}

/** Loading and error states for one column. A failed reload keeps what is already shown. */
function Pane<T>({ state, label, children }: { state: { data?: T; error?: ApiError; loading: boolean; reload: () => void }; label: string; children: (data: T) => ReactNode }) {
  if (!state.data) {
    if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />
    return state.loading ? <LoadingState label={label} className="py-10" /> : null
  }
  return (
    <>
      {state.error && <ErrorState error={state.error} onRetry={state.reload} />}
      {children(state.data)}
    </>
  )
}

/** A disclosure's summary row in a card, as Load history, Load checks and each site draw it: a chevron, the label and a muted count. */
function Summary({ children, count }: { children: ReactNode; count: ReactNode }) {
  return (
    <summary className="flex cursor-pointer list-none items-center gap-2 px-6 py-3.5 text-sm font-semibold text-ink transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
      <ChevronRight className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />
      {children} <span className="font-normal text-muted">{count}</span>
    </summary>
  )
}

// ---------------------------------------------------------------- accounts (left column from lg, after the data on phones)

function Accounts({ u, reload }: { u: AdminUsersDto; reload: () => void }) {
  const { user: me } = useAuth()
  const toast = useToast()
  const [linking, setLinking] = useState<number | null>(null)
  // Set while an account is deactivated or reactivated: a second press meanwhile is ignored, and the button stays enabled,
  // so it keeps focus and reads the other change once the list reloads (govern-9, as the thumbs do, D52).
  const changing = useRef(false)
  // Each account's Edit units or Edit teams by account id, and the account whose editor opened last: Cancel and Save links
  // close the editor, and that button gets focus back (A11Y-01, govern-9).
  const editButtons = useRef(new Map<number, HTMLButtonElement>())
  const lastLinked = useRef<number | null>(null)
  useFocusHandoff(linking !== null, { onClose: () => (lastLinked.current === null ? null : editButtons.current.get(lastLinked.current)) })
  const accounts = [...u.users].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role))
  const seats = managerSeats(u.users)

  // The same scope wording each user sees for their own account.
  const linkedTo = (x: Account): ReactNode => {
    if (x.role === 'hrbp') {
      const names = u.units.filter((n) => x.unitIds.includes(n.id)).map((n) => n.name)
      const teams = u.teams.filter((t) => x.unitIds.includes(t.unitId)).length
      return names.length ? (
        <>
          {namesOnOneLine(names, ` · ${plural(teams, 'team')}`)}
          {x.allRoles && x.teamIds.length > 0 && <>; as manager, {teamIds(x.teamIds)}</>}
        </>
      ) : (
        <span className="text-caution">No units linked</span>
      )
    }
    if (x.role === 'manager') {
      const ids = u.teams.filter((t) => x.teamIds.includes(t.id)).map((t) => t.id)
      return ids.length ? teamIds(ids) : <span className="text-caution">No teams linked</span>
    }
    if (x.role === 'leader') return 'Steering committee · all units, unit level only'
    if (x.role === 'reviewer') return 'People analytics · all units'
    return 'Application administration'
  }

  const setActive = async (x: Account, active: boolean) => {
    if (changing.current) return
    changing.current = true
    try {
      await api(`/admin/users/${x.id}`, { method: 'PATCH', body: { active } })
      toast(active ? `${x.name} can sign in again.` : `${x.name} is deactivated and signed out.`)
      if (!active && linking === x.id) setLinking(null)
      reload()
    } catch (e) {
      toast(errorText(e, 'The account could not be changed. Try again.'), 'error')
    } finally {
      changing.current = false
    }
  }

  return (
    // A container: below 288 px of card (a 320 px phone) the Name and Role columns sit 8 px apart, and a role may take two
    // lines ("Every role"), so the demo's one account fits there too (K14).
    <Card className="@container">
      <CardHeader title={plural(u.users.length, 'account')} className="border-b-0" />
      {/* Relative, so the screen-reader-only header stays inside the scroll area on a phone. Phones show what an account
          is linked to under its name instead of in a column, and the table takes only the width it needs, so the actions
          stay in view on a 390 px screen (UX-02). There the columns sit 16 px apart, and the actions column keeps only the
          card's 24 px edge while no account has an action, so the demo's one account also fits a 360 px screen (K14). */}
      <ScrollRegion label="Accounts" className="relative">
        <table className="w-full min-w-140 text-left text-sm max-sm:min-w-0">
          <caption className="sr-only">Accounts</caption>
          <thead className="border-b border-ink text-xs text-ink">
            <tr>
              <th className="px-6 py-3 font-semibold max-sm:pr-2 @max-2xs:pr-1">Name</th>
              <th className="px-3 py-3 font-semibold max-sm:pl-2 @max-2xs:pl-1">Role</th>
              <th className="px-3 py-3 font-semibold max-sm:hidden">Linked to</th>
              <th className="py-3 pl-3 pr-6 text-right font-semibold max-sm:pl-0 max-sm:pr-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {accounts.map((x) => (
              <Fragment key={x.id}>
                <tr className={cx('align-top', !x.active && 'bg-surface')}>
                  <td className="px-6 py-3 max-sm:pr-2 @max-2xs:pr-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={cx('font-semibold', x.active ? 'text-ink' : 'text-muted')}>{x.name}</span>
                      {x.id === me.id && <span className="text-xs text-muted">(you)</span>}
                      {!x.active && <Chip>Deactivated</Chip>}
                    </span>
                    <span className="block text-sm text-ink-soft">{x.email}</span>
                    <span className="block text-xs text-muted">{x.lastLoginAt ? `Last sign-in ${shortDay(x.lastLoginAt)}` : 'Never signed in'}</span>
                    <span className="mt-1.5 block text-sm text-ink-soft sm:hidden">{linkedTo(x)}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink-soft max-sm:pl-2 @max-2xs:whitespace-normal @max-2xs:pl-1">{x.roleLabel}</td>
                  <td className="px-3 py-3 text-pretty text-ink-soft max-sm:hidden">{linkedTo(x)}</td>
                  {/* On a phone the actions' own box holds the rest of the column's padding, and leaves with them. */}
                  <td className="py-3 pl-3 pr-6 max-sm:py-0 max-sm:pl-0 max-sm:pr-3">
                    <div className="flex flex-col items-end gap-1 max-sm:py-3 max-sm:pl-3 max-sm:pr-3 max-sm:empty:hidden">
                      {x.active && !x.allRoles && (x.role === 'hrbp' || x.role === 'manager') && (
                        <Button
                          ref={(el) => {
                            if (el) editButtons.current.set(x.id, el)
                            else editButtons.current.delete(x.id)
                          }}
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            lastLinked.current = x.id
                            setLinking(linking === x.id ? null : x.id)
                          }}
                          aria-expanded={linking === x.id}
                          className="aria-expanded:bg-brand-tint"
                          aria-label={`${x.role === 'hrbp' ? 'Edit units' : 'Edit teams'} for ${x.name}`}
                        >
                          {x.role === 'hrbp' ? 'Edit units' : 'Edit teams'}
                        </Button>
                      )}
                      {x.id !== me.id && !x.allRoles && (
                        <Button size="sm" variant="ghost" aria-label={`${x.active ? 'Deactivate' : 'Reactivate'} ${x.name}`} onClick={() => setActive(x, !x.active)}>
                          {x.active ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
                {linking === x.id && (
                  <tr>
                    <td colSpan={4} className="bg-surface">
                      <LinkEditor
                        account={x}
                        u={u}
                        onCancel={() => setLinking(null)}
                        onSaved={() => {
                          setLinking(null)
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
      {/* The price, from its one config (shared/pricing.ts), as the landing page shows it, and what these accounts' seats
          come to. Shown only: ImpactLoop has no payment provider and bills nothing. The measure goes on the inner span, so
          the divider still spans the card. */}
      <p className="border-t border-line px-6 py-3 text-xs leading-relaxed text-pretty text-muted">
        <span className="block max-w-md">
          Price: {PRICE_LABEL}. {plural(seats, 'manager seat')} × {PRICE} = {formatUsd(monthlyTotalUsd(seats))} per month, shown for reference: nothing is billed.
        </span>
      </p>
    </Card>
  )
}

function SitesAndTeams({ u }: { u: AdminUsersDto }) {
  return (
    <Card>
      <CardHeader eyebrow={`${plural(u.units.length, 'site')} · ${plural(u.teams.length, 'team')}`} title="Sites and teams" />
      {u.units.length > 0 ? (
        // One row per site with its team count; its team names open from it (D193).
        <ul className="divide-y divide-line">
          {u.units.map((n) => {
            const teams = u.teams.filter((t) => t.unitId === n.id).map((t) => t.name)
            return (
              <li key={n.id}>
                {teams.length ? (
                  <details className="group">
                    <Summary count={plural(teams.length, 'team')}>{n.name}</Summary>
                    {/* Each team name stays on one line ("Team G" never splits); lines break after a comma. */}
                    <p className="pb-4 pl-12 pr-6 text-sm leading-relaxed text-ink-soft">
                      {teams.map((t, i) => (
                        <Fragment key={t}>
                          {i > 0 && ', '}
                          <span className="whitespace-nowrap">{t}</span>
                        </Fragment>
                      ))}
                    </p>
                  </details>
                ) : (
                  <p className="flex items-center gap-2 py-3.5 pl-12 pr-6 text-sm">
                    <span className="font-semibold text-ink">{n.name}</span>
                    <span className="text-muted">No teams yet</span>
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-6 py-5 text-sm text-ink-soft">No units are set up yet. They arrive with the original data.</p>
      )}
    </Card>
  )
}

function LinkEditor({ account, u, onCancel, onSaved }: { account: Account; u: AdminUsersDto; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast()
  const isHrbp = account.role === 'hrbp'
  const linked = isHrbp ? account.unitIds : account.teamIds
  const [picked, setPicked] = useState(() => new Set(linked))
  // Units or teams picked differently from the account's own ask before the page changes, until the links are saved (UX-03).
  useUnsavedChanges(picked.size !== linked.length || linked.some((id) => !picked.has(id)))
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api(`/admin/users/${account.id}`, { method: 'PATCH', body: isHrbp ? { unitIds: [...picked] } : { teamIds: [...picked] } })
      toast(`${account.name}’s ${isHrbp ? 'units were' : 'teams were'} updated.`)
      onSaved()
    } catch (e) {
      toast(errorText(e, 'The links could not be saved. Try again.'), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    // Pinned to the left edge and no wider than the screen, so it stays in view when the table scrolls sideways on a phone.
    <div className="sticky left-0 max-w-[calc(100vw-3rem)] px-6 py-5">
      <p className="text-sm font-semibold text-ink">{isHrbp ? `Units ${account.name} supports` : `Teams ${account.name} manages`}</p>
      <p className="mt-0.5 text-sm text-ink-soft">{isHrbp ? 'HR business partners see every team in their units.' : 'Managers see only their own teams.'}</p>
      <div className="mt-4">
        <ScopePicker role={account.role} u={u} picked={picked} onChange={setPicked} />
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button size="sm" onClick={save} disabled={busy}>
          {busy ? 'Saving…' : 'Save links'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** Units for an HR business partner, or teams grouped by unit for a manager. Teams stay in alphabetical order. */
function ScopePicker({ role, u, picked, onChange }: { role: Role; u: AdminUsersDto; picked: Set<string>; onChange: (next: Set<string>) => void }) {
  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onChange(next)
  }
  if (role === 'hrbp')
    return (
      <fieldset>
        <legend className="text-sm font-semibold text-ink-soft">Units</legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          {u.units.map((n) => (
            <CheckOption key={n.id} label={n.name} checked={picked.has(n.id)} onChange={() => toggle(n.id)} />
          ))}
        </div>
      </fieldset>
    )
  if (role === 'manager')
    return (
      <fieldset>
        <legend className="text-sm font-semibold text-ink-soft">Teams</legend>
        <div className="mt-2 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
          {u.units.map((n) => (
            <div key={n.id}>
              <p className="eyebrow mb-2">{n.name}</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 xl:grid-cols-3">
                {u.teams
                  .filter((t) => t.unitId === n.id)
                  .map((t) => (
                    <CheckOption key={t.id} label={t.name} checked={picked.has(t.id)} onChange={() => toggle(t.id)} />
                  ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>
    )
  return null
}

function CheckOption({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="inline-flex min-h-6 items-center gap-2 text-sm text-ink">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4 accent-brand-strong" />
      {label}
    </label>
  )
}

// ---------------------------------------------------------------- quarterly data (right column from lg, first on phones, FR-16)

function QuarterlyData({ d, reload }: { d: AdminDataDto; reload: () => void }) {
  const { reloadMeta } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState<'add' | 'reset' | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  // Adding a quarter moves the date for everyone and only Reset undoes it, so it is confirmed like Reset.
  const [confirmAdd, setConfirmAdd] = useState(false)
  // Checks from the last attempt show at once; the reloaded load history then replaces them. Like the history, an attempt
  // is dated on the app's clock (UX-04): an added quarter on the date it moves to, a rejected one on the current date.
  const [attempt, setAttempt] = useState<Load | null>(null)
  const [seen, setSeen] = useState(d)
  if (d !== seen) {
    setSeen(d)
    setAttempt(null)
  }
  const latest = attempt ?? d.loads[0]
  const loadedLabel = d.quarters.find((q) => q.id === d.loadedThrough)?.label ?? quarterLabel(d.loadedThrough)
  const canAdd = !!d.next?.prepared
  const id = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const addConfirm = useRef<HTMLButtonElement>(null)
  const resetButton = useRef<HTMLButtonElement>(null)
  const resetConfirm = useRef<HTMLButtonElement>(null)
  // Each confirmation takes focus to its confirm button, and the button that opened it gets focus back on Cancel or once
  // the change is made. An attempt to add a quarter shows until the status reloads, which takes Add next quarter away once
  // no prepared quarter is left, so that confirmation counts as open until then, with Reset data in its place.
  useFocusHandoff(confirmAdd || attempt !== null, { onOpen: addConfirm, onClose: addButton, fallback: resetButton })
  // A reset that fails keeps its confirmation open, and focus goes back to its confirm button.
  useFocusHandoff(confirmReset, { onOpen: resetConfirm, onClose: resetButton, busy: busy === 'reset' })

  const addQuarter = async () => {
    setBusy('add')
    try {
      // The quarter the confirmation names: once another tab or administrator has added it, the server refuses instead of
      // loading the one after it (govern-2), and the status below reloads.
      const r = await api<{ ok: true; quarter: string; label: string; currentDate: string; checks: LoadCheck[] }>('/admin/quarters/next', { method: 'POST', body: { quarterId: d.next?.id } })
      setAttempt({ id: 0, quarterId: r.quarter, action: 'add', status: 'loaded', checks: r.checks, errors: null, createdAt: r.currentDate })
      toast(`${r.label} added. The current date is now ${formatDate(r.currentDate)}, and every intervention was reassessed.`)
      reloadMeta()
    } catch (e) {
      // A rejected bundle (422) returns the seven checks with plain errors.
      const checks = e instanceof ApiError && Array.isArray(e.body.checks) ? (e.body.checks as LoadCheck[]) : null
      if (checks) setAttempt({ id: 0, quarterId: d.next?.id ?? null, action: 'add', status: 'rejected', checks, errors: null, createdAt: d.currentDate })
      toast(errorText(e, 'The quarter could not be added. Try again.'), 'error')
    } finally {
      setBusy(null)
      setConfirmAdd(false)
      reload()
    }
  }

  const reset = async () => {
    setBusy('reset')
    try {
      const r = await api<{ ok: true; message: string }>('/admin/reset', { method: 'POST', body: { confirm: 'RESET' } })
      toast(r.message)
      setConfirmReset(false)
      reloadMeta()
    } catch (e) {
      toast(errorText(e, 'The data could not be reset. Try again.'), 'error')
    } finally {
      setBusy(null)
      reload()
    }
  }

  let nextText = 'Every prepared quarter has been added. Reset to return to the original data.'
  // What adding it does is said once, in its confirmation (D193).
  if (d.next && d.next.prepared) nextText = `Next: ${d.next.label}, whose results arrive ${formatDate(d.next.arrives)}.`
  else if (d.next) nextText = `The ${d.next.label} bundle is not prepared yet, so it cannot be added.`

  return (
    <Card>
      <div className="px-6 pb-6 pt-4">
        <p className="text-xs font-semibold text-muted">Quarterly data</p>
        <h2 className="mt-1 text-balance font-serif text-xl font-semibold leading-tight text-ink">Current date: {formatDate(d.currentDate)}</h2>
        <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">
          Data loaded through {loadedLabel}. {nextText}
        </p>
        {/* A wrapped button fills its row, so the pair reads as a deliberate stack; on the wide card from 640 to 1023 px
            the pair keeps its own widths. */}
        <div className="mt-5 flex flex-wrap gap-3 *:grow sm:max-lg:*:grow-0">
          {canAdd && (
            <Button ref={addButton} onClick={() => setConfirmAdd(true)} disabled={busy !== null || confirmAdd || confirmReset}>
              Add next quarter
            </Button>
          )}
          <Button ref={resetButton} variant="secondary" onClick={() => setConfirmReset(true)} disabled={busy !== null || confirmReset || confirmAdd}>
            Reset demo data
          </Button>
        </div>
        {/* The question names each confirmation, and the sentence describes its confirm button, as on "Other" entries. */}
        {confirmAdd && d.next && (
          <div role="group" aria-labelledby={`${id}-add`} className="mt-5 border-l-3 border-caution bg-caution-tint px-5 py-4 motion-drop">
            <p id={`${id}-add`} className="text-sm font-semibold text-ink">
              Add {d.next.label}?
            </p>
            <p id={`${id}-add-means`} className="mt-1 text-sm leading-relaxed text-ink">
              The current date moves to {formatDate(d.next.arrives)} for everyone, every intervention is reassessed, and every user gets a notice. Only Reset undoes it.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Button ref={addConfirm} onClick={addQuarter} disabled={busy !== null} aria-describedby={`${id}-add-means`}>
                {busy === 'add' ? 'Adding and checking…' : `Add ${d.next.label}`}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmAdd(false)} disabled={busy !== null}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {confirmReset && (
          <div role="group" aria-labelledby={`${id}-reset`} className="mt-5 border-l-3 border-caution bg-caution-tint px-5 py-4 motion-drop">
            <p id={`${id}-reset`} className="text-sm font-semibold text-ink">
              Reset to the original data?
            </p>
            <p id={`${id}-reset-means`} className="mt-1 text-sm leading-relaxed text-ink">
              This restores the original synthetic data and current date, the risk register, the library and any withdrawn playbook entries, and turns the reviewer modes off. It removes added quarters, leadership summaries, any interventions, check-ins or menu changes made since, and every Loopy conversation with its ratings, flags and reviews.
              Accounts, audit logs, test reports and AI spending are kept.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Button ref={resetConfirm} onClick={reset} disabled={busy !== null} aria-describedby={`${id}-reset-means`}>
                {busy === 'reset' ? 'Resetting…' : 'Reset demo data'}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmReset(false)} disabled={busy !== null}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
      {d.ai && (
        <p className={cx('border-t border-line px-6 py-3 text-xs leading-relaxed text-pretty', d.ai.paused ? 'font-semibold text-danger' : 'text-muted')}>
          <span className="block max-w-md">
            AI spending this month: about US${d.ai.spentUsd.toFixed(2)}
            {/* No limit unless AI_MONTHLY_LIMIT_USD sets one (D195). */}
            {d.ai.limitUsd === null ? (
              ', estimated from token counts; no monthly limit is set.'
            ) : (
              <>
                {' '}
                of the US${d.ai.limitUsd} limit
                {d.ai.paused ? ', estimated from token counts. The limit is reached, so Ask is paused until next month.' : '; alerts at 50% and 80%.'}
              </>
            )}
          </span>
        </p>
      )}
      <LoadChecks load={latest} />
      <LoadHistory d={d} />
    </Card>
  )
}

/**
 * The seven checks, with the latest added quarter's result per check: open while the latest load has results, closed
 * before any (D193). A reset after it clears the results.
 */
function LoadChecks({ load }: { load: Load | undefined }) {
  const run = load?.action === 'add' ? load : undefined
  const results = new Map((run?.checks ?? []).map((c) => [c.check, c]))
  const rows: { label: string; result?: LoadCheck }[] = CHECKS.map(([check, label]) => ({ label, result: results.get(check) }))
  // A check the server reports under another name still shows.
  for (const c of run?.checks ?? []) if (!CHECKS.some(([check]) => check === c.check)) rows.push({ label: c.check, result: c })
  const quarter = run?.quarterId ? quarterLabel(run.quarterId) : 'The quarter'
  const when = load ? formatDate(day(load.createdAt)) : ''

  return (
    <details key={run ? `${run.id}-${run.createdAt}` : 'none'} open={!!run} className="group border-t border-line">
      <Summary count={rows.length}>Load checks</Summary>
      <div className="border-t border-line">
        <ul className="divide-y divide-line">
          {rows.map(({ label, result }) => (
            <li key={label} className="px-6 py-2.5 text-sm">
              <div className="flex min-h-6 items-center justify-between gap-3">
                <span className={cx('text-pretty', result && !result.passed ? 'font-semibold text-ink' : 'text-ink-soft')}>{label}</span>
                {result && <Chip tone={result.passed ? 'brand' : 'danger'}>{result.passed ? 'Passed' : 'Failed'}</Chip>}
              </div>
              {result && !result.passed && result.errors.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-1 pl-5 leading-relaxed text-ink">
                  {result.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-6 py-3 text-xs leading-relaxed text-pretty text-muted">
          <span className="block max-w-md">
            {!run && 'Add next quarter runs these checks first and rejects failures with plain errors.'}
            {run?.status === 'loaded' && `Last load: ${quarter} bundle, ${when}. Failures are rejected with plain errors.`}
            {run && run.status !== 'loaded' && (
              <>
                <span className="font-semibold text-danger">{quarter} was not loaded</span> ({when}). Fix the failed checks in the bundle, then add the quarter again.
              </>
            )}
          </span>
        </p>
      </div>
    </details>
  )
}

function LoadHistory({ d }: { d: AdminDataDto }) {
  return (
    <details className="group border-t border-line">
      <Summary count={d.loads.length}>Load history</Summary>
      <div className="border-t border-line">
        {d.loads.length > 0 ? (
          <ul className="divide-y divide-line">
            {d.loads.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-6 py-3 text-sm">
                <span className="text-ink">{l.action === 'reset' ? 'Reset to the original data' : `Add ${l.quarterId ? quarterLabel(l.quarterId) : 'a quarter'}`}</span>
                <span className="flex items-center gap-3">
                  <span className="text-muted">{shortDay(l.createdAt)}</span>
                  <Chip tone={l.status === 'loaded' ? 'brand' : 'danger'}>{l.status === 'loaded' ? (l.action === 'reset' ? 'Done' : 'Loaded') : 'Rejected'}</Chip>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-4 text-sm text-ink-soft">No quarter has been added and no reset has run yet. Each one is listed here.</p>
        )}
        <p className="border-t border-line px-6 py-3 text-xs leading-relaxed text-muted">
          In the database: {d.counts.teams} teams · {d.counts.weeks.toLocaleString('en-US')} team-weeks · {d.counts.interventions} interventions · {plural(d.counts.users, 'account')}
        </p>
      </div>
    </details>
  )
}
