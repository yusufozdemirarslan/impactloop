// Administration (PRD Section 4, FR-16): invitation-only accounts linked to units or teams, and the
// quarterly data loads and reset. Administrators see no results data.
import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'
import { CalendarPlus, ChevronRight, Copy, RotateCcw, UserPlus } from 'lucide-react'
import type { AdminDataDto, AdminUsersDto, LoadCheck, Role } from '../types'
import { LOAD_CHECKS, ROLE_LABELS } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { andList, formatDate, plural, quarterLabel, shortDay } from '../lib/format'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, CardHeader, Chip, Container, cx, Eyebrow, PageHeader, Select } from '../components/ui/primitives'
import { ErrorState, LoadingState } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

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
const INPUT = 'h-10 rounded-sm border border-line-strong bg-canvas px-3 text-sm font-normal text-ink focus:border-brand-strong'

export default function AdminPage() {
  // Each "Invite account" click opens the form (0 means closed) and brings focus to it.
  const [invite, setInvite] = useState(0)
  const data = useApi<AdminDataDto>('/admin/data')
  const users = useApi<AdminUsersDto>('/admin/users')
  return (
    <Container>
      <PageHeader
        eyebrow="Administration"
        title="Keep ImpactLoop running"
        description="Accounts are invitation-only, with one role each. Administrators manage data loads but do not see results."
        actions={
          <Button onClick={() => setInvite((n) => n + 1)}>
            <UserPlus className="h-4 w-4" aria-hidden /> Invite account
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-8">
          <Pane state={users} label="Loading accounts">
            {(u) => (
              <>
                <Accounts u={u} reload={users.reload} invite={invite} onCloseInvite={() => setInvite(0)} />
                <SitesAndTeams u={u} />
              </>
            )}
          </Pane>
        </div>
        <div className="min-w-0 space-y-6">
          <Pane state={data} label="Loading the data status">
            {(d) => <QuarterlyData d={d} reload={data.reload} />}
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

// ---------------------------------------------------------------- accounts (left column)

function Accounts({ u, reload, invite, onCloseInvite }: { u: AdminUsersDto; reload: () => void; invite: number; onCloseInvite: () => void }) {
  const { user: me } = useAuth()
  const toast = useToast()
  const [linking, setLinking] = useState<number | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const accounts = [...u.users].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role))

  // The same scope wording each user sees for their own account.
  const linkedTo = (x: Account): ReactNode => {
    if (x.role === 'hrbp') {
      const names = u.units.filter((n) => x.unitIds.includes(n.id)).map((n) => n.name)
      const teams = u.teams.filter((t) => x.unitIds.includes(t.unitId)).length
      return names.length ? `${andList(names)} · ${plural(teams, 'team')}` : <span className="text-caution">No units linked</span>
    }
    if (x.role === 'manager') {
      const ids = u.teams.filter((t) => x.teamIds.includes(t.id)).map((t) => t.id)
      return ids.length ? `${ids.length === 1 ? 'Team' : 'Teams'} ${andList(ids)}` : <span className="text-caution">No teams linked</span>
    }
    if (x.role === 'leader') return 'Steering committee · all units, unit level only'
    if (x.role === 'reviewer') return 'People analytics · all units'
    return 'Application administration'
  }

  const setActive = async (x: Account, active: boolean) => {
    setBusyId(x.id)
    try {
      await api(`/admin/users/${x.id}`, { method: 'PATCH', body: { active } })
      toast(active ? `${x.name} can sign in again.` : `${x.name} is deactivated and signed out.`)
      if (!active && linking === x.id) setLinking(null)
      reload()
    } catch (e) {
      toast(errorText(e, 'The account could not be changed. Try again.'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card>
      <CardHeader eyebrow="Accounts" title={plural(u.users.length, 'account')} />
      {invite > 0 && <InviteForm u={u} focusKey={invite} onClose={onCloseInvite} onCreated={reload} />}
      {/* Relative, so the screen-reader-only header stays inside the scroll area on a phone. */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
            <tr>
              <th className="px-6 py-3 font-semibold">Name</th>
              <th className="px-3 py-3 font-semibold">Role</th>
              <th className="px-3 py-3 font-semibold">Linked to</th>
              <th className="py-3 pl-3 pr-6 text-right font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {accounts.map((x) => (
              <Fragment key={x.id}>
                <tr className={cx('align-top', !x.active && 'bg-surface-raised')}>
                  <td className="px-6 py-3">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={cx('font-semibold', x.active ? 'text-ink' : 'text-muted')}>{x.name}</span>
                      {x.id === me.id && <span className="text-[12px] text-muted">(you)</span>}
                      {!x.active && <Chip>Deactivated</Chip>}
                    </span>
                    <span className="block text-[13px] text-ink-soft">{x.email}</span>
                    <span className="block text-[12px] text-muted">{x.lastLoginAt ? `Last sign-in ${shortDay(x.lastLoginAt)}` : 'Never signed in'}</span>
                  </td>
                  <td className="px-3 py-3 text-ink-soft">{x.roleLabel}</td>
                  <td className="px-3 py-3 text-ink-soft">{linkedTo(x)}</td>
                  <td className="py-3 pl-3 pr-6">
                    <div className="flex flex-col items-end gap-1">
                      {x.active && (x.role === 'hrbp' || x.role === 'manager') && (
                        <Button size="sm" variant="secondary" onClick={() => setLinking(linking === x.id ? null : x.id)} aria-expanded={linking === x.id}>
                          {x.role === 'hrbp' ? 'Edit units' : 'Edit teams'}
                        </Button>
                      )}
                      {x.id !== me.id && (
                        <Button size="sm" variant="ghost" onClick={() => setActive(x, !x.active)} disabled={busyId === x.id}>
                          {x.active ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
                {linking === x.id && (
                  <tr>
                    <td colSpan={4} className="bg-surface-raised">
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
      </div>
    </Card>
  )
}

function SitesAndTeams({ u }: { u: AdminUsersDto }) {
  return (
    <Card>
      <CardHeader eyebrow="Units" title="Sites and teams" />
      {u.units.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 px-6 py-5 sm:grid-cols-2">
          {u.units.map((n) => {
            const teams = u.teams.filter((t) => t.unitId === n.id).map((t) => t.name)
            return (
              <div key={n.id}>
                <h3 className="font-sans text-sm font-semibold text-ink">{n.name}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{teams.length ? teams.join(', ') : 'No teams yet'}</p>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="px-6 py-5 text-[13px] text-ink-soft">No units are set up yet. They arrive with the original data.</p>
      )}
    </Card>
  )
}

function LinkEditor({ account, u, onCancel, onSaved }: { account: Account; u: AdminUsersDto; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast()
  const isHrbp = account.role === 'hrbp'
  const [picked, setPicked] = useState(() => new Set(isHrbp ? account.unitIds : account.teamIds))
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api(`/admin/users/${account.id}`, { method: 'PATCH', body: isHrbp ? { unitIds: [...picked] } : { teamIds: [...picked] } })
      toast(`${account.name}'s ${isHrbp ? 'units were' : 'teams were'} updated.`)
      onSaved()
    } catch (e) {
      toast(errorText(e, 'The links could not be saved. Try again.'), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    // Pinned to the left edge and no wider than the screen, so it stays in view when the table scrolls sideways on a phone.
    <div className="sticky left-0 max-w-[calc(100vw-5rem)] px-6 py-5">
      <p className="text-sm font-semibold text-ink">{isHrbp ? `Units ${account.name} supports` : `Teams ${account.name} manages`}</p>
      <p className="mt-0.5 text-[13px] text-ink-soft">{isHrbp ? 'HR business partners see every team in their units.' : 'Managers see only their own teams.'}</p>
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
        <legend className="text-[13px] font-semibold text-ink-soft">Units</legend>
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
        <legend className="text-[13px] font-semibold text-ink-soft">Teams</legend>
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
    <label className="inline-flex items-center gap-2 text-sm text-ink">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4 accent-brand-strong" />
      {label}
    </label>
  )
}

/** The invitation form, inside the Accounts card above the table. */
function InviteForm({ u, focusKey, onClose, onCreated }: { u: AdminUsersDto; focusKey: number; onClose: () => void; onCreated: () => void }) {
  const toast = useToast()
  const titleId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const createdRef = useRef<HTMLHeadingElement>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('manager')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<{ email: string; temporaryPassword: string } | null>(null)

  // Focus moves to the form when it opens (or "Invite account" is pressed again), then to the result.
  useEffect(() => {
    ;(created ? createdRef.current : nameRef.current)?.focus()
  }, [focusKey, created])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ id: number; email: string; temporaryPassword: string }>('/admin/users', {
        body: { name: name.trim(), email: email.trim(), role, unitIds: role === 'hrbp' ? [...picked] : [], teamIds: role === 'manager' ? [...picked] : [] },
      })
      setCreated({ email: r.email, temporaryPassword: r.temporaryPassword })
      onCreated()
    } catch (err) {
      setError(errorText(err, 'The account could not be created. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast('Temporary password copied.')
    } catch {
      toast('Copying is blocked in this browser. Select the password and copy it instead.', 'error')
    }
  }

  if (created)
    return (
      <div className="border-b border-line bg-surface-raised px-6 py-5">
        <h3 ref={createdRef} tabIndex={-1} className="font-sans text-sm font-semibold text-brand-strong">
          Account created
        </h3>
        <p className="mt-1 text-sm text-ink">{created.email} can now sign in with this temporary password:</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <code className="tabular break-all rounded-sm border border-line-strong bg-canvas px-3 py-2 text-[15px] tracking-[0.04em] text-ink">{created.temporaryPassword}</code>
          <Button variant="secondary" size="sm" onClick={() => copy(created.temporaryPassword)}>
            <Copy className="h-3.5 w-3.5" aria-hidden /> Copy
          </Button>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">
          Share it privately, for example in person or by phone, never in a group channel. It is shown only once and cannot be shown again.
        </p>
        <Button className="mt-4" onClick={onClose}>
          Done
        </Button>
      </div>
    )

  return (
    <div className="border-b border-line bg-surface-raised px-6 py-5">
      <h3 id={titleId} className="font-sans text-sm font-semibold text-ink">
        New account
      </h3>
      <form onSubmit={submit} aria-labelledby={titleId} className="mt-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField label="Name" inputRef={nameRef} value={name} onChange={setName} required minLength={2} maxLength={80} autoComplete="off" />
          <TextField label="Email" type="email" value={email} onChange={setEmail} required maxLength={120} autoComplete="off" />
          <Select
            label="Role"
            value={role}
            onChange={(v) => {
              setRole(v as Role)
              setPicked(new Set())
            }}
            options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          />
        </div>
        {(role === 'hrbp' || role === 'manager') && (
          <div className="mt-5">
            <ScopePicker role={role} u={u} picked={picked} onChange={setPicked} />
          </div>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            <UserPlus className="h-4 w-4" aria-hidden /> {busy ? 'Creating…' : 'Create account'}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <span className="text-[13px] text-muted">A temporary password is shown once, for you to share privately.</span>
        </div>
      </form>
    </div>
  )
}

function TextField({
  label,
  value,
  onChange,
  inputRef,
  ...rest
}: { label: string; value: string; onChange: (v: string) => void; inputRef?: Ref<HTMLInputElement> } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className'>) {
  return (
    <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-soft">
      {label}
      <input {...rest} ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} />
    </label>
  )
}

// ---------------------------------------------------------------- quarterly data (right column, FR-16)

function QuarterlyData({ d, reload }: { d: AdminDataDto; reload: () => void }) {
  const { reloadMeta } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState<'add' | 'reset' | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  // Adding a quarter moves the date for everyone and only Reset undoes it, so it is confirmed like Reset.
  const [confirmAdd, setConfirmAdd] = useState(false)
  // Checks from the last attempt show at once; the reloaded load history then replaces them.
  const [attempt, setAttempt] = useState<Load | null>(null)
  const [seen, setSeen] = useState(d)
  if (d !== seen) {
    setSeen(d)
    setAttempt(null)
  }
  const latest = attempt ?? d.loads[0]
  const loadedLabel = d.quarters.find((q) => q.id === d.loadedThrough)?.label ?? quarterLabel(d.loadedThrough)
  const canAdd = !!d.next?.prepared

  const addQuarter = async () => {
    setBusy('add')
    try {
      const r = await api<{ ok: true; quarter: string; label: string; currentDate: string; checks: LoadCheck[] }>('/admin/quarters/next', { method: 'POST' })
      setAttempt({ id: 0, quarterId: r.quarter, action: 'add', status: 'loaded', checks: r.checks, errors: null, createdAt: new Date().toISOString() })
      toast(`${r.label} added. The current date is now ${formatDate(r.currentDate)}, and every intervention was reassessed.`)
      reloadMeta()
    } catch (e) {
      // A rejected bundle (422) returns the seven checks with plain errors.
      const checks = e instanceof ApiError && Array.isArray(e.body.checks) ? (e.body.checks as LoadCheck[]) : null
      if (checks) setAttempt({ id: 0, quarterId: d.next?.id ?? null, action: 'add', status: 'rejected', checks, errors: null, createdAt: new Date().toISOString() })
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
      const r = await api<{ ok: true; message: string }>('/admin/reset', { method: 'POST' })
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
  if (d.next && d.next.prepared) nextText = `Adding ${d.next.label} moves the current date to ${formatDate(d.next.arrives)}, reassesses every intervention, and notifies users.`
  else if (d.next) nextText = `The ${d.next.label} bundle is not prepared yet, so it cannot be added.`

  return (
    <>
      <Card>
        <div className="p-6">
          <Eyebrow tone="brand">Quarterly data</Eyebrow>
          <p className="mt-2 font-serif text-[24px] leading-tight">Current date: {formatDate(d.currentDate)}</p>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
            Data loaded through {loadedLabel}. {nextText}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {canAdd && (
              <Button onClick={() => setConfirmAdd(true)} disabled={busy !== null || confirmAdd || confirmReset}>
                <CalendarPlus className="h-4 w-4" aria-hidden /> Add next quarter
              </Button>
            )}
            <Button variant="secondary" onClick={() => setConfirmReset(true)} disabled={busy !== null || confirmReset || confirmAdd}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Reset data
            </Button>
          </div>
          {confirmAdd && d.next && (
            <div className="mt-5 rounded-sm border-l-[3px] border-caution bg-caution-tint px-5 py-4">
              <p className="text-sm font-semibold text-ink">Add {d.next.label}?</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink">
                The current date moves to {formatDate(d.next.arrives)} for everyone, every intervention is reassessed, and every user gets a notice. Only Reset undoes it.
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <Button onClick={addQuarter} disabled={busy !== null}>
                  {busy === 'add' ? 'Adding and checking…' : `Add ${d.next.label}`}
                </Button>
                <Button variant="secondary" onClick={() => setConfirmAdd(false)} disabled={busy !== null}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {confirmReset && (
            <div className="mt-5 rounded-sm border-l-[3px] border-caution bg-caution-tint px-5 py-4">
              <p className="text-sm font-semibold text-ink">Reset to the original data?</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink">
                This restores the original synthetic data and current date, and removes added quarters, leadership summaries, and any interventions, check-ins or menu changes made since.
                Accounts, the risk register, test reports and audit logs are kept.
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <Button onClick={reset} disabled={busy !== null}>
                  {busy === 'reset' ? 'Resetting…' : 'Reset data'}
                </Button>
                <Button variant="secondary" onClick={() => setConfirmReset(false)} disabled={busy !== null}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
        {d.ai && (
          <p className={cx('border-t border-line px-6 py-3 text-[12px] leading-relaxed', d.ai.paused ? 'font-semibold text-danger' : 'text-muted')}>
            AI spending this month: about US${d.ai.spentUsd.toFixed(2)} of the US${d.ai.limitUsd} limit, estimated from token counts.{' '}
            {d.ai.paused ? 'The limit is reached, so Ask is paused until next month.' : 'You get a notice at 50% and 80%.'}
          </p>
        )}
      </Card>
      <LoadChecks d={d} load={latest} />
    </>
  )
}

/** The seven checks, with the latest added quarter's result per check. A reset after it clears the results. */
function LoadChecks({ d, load }: { d: AdminDataDto; load: Load | undefined }) {
  const run = load?.action === 'add' ? load : undefined
  const results = new Map((run?.checks ?? []).map((c) => [c.check, c]))
  const rows: { label: string; result?: LoadCheck }[] = CHECKS.map(([check, label]) => ({ label, result: results.get(check) }))
  // A check the server reports under another name still shows.
  for (const c of run?.checks ?? []) if (!CHECKS.some(([check]) => check === c.check)) rows.push({ label: c.check, result: c })
  const quarter = run?.quarterId ? quarterLabel(run.quarterId) : 'The quarter'
  const when = load ? formatDate(day(load.createdAt)) : ''
  const ahead = 'Add next quarter runs these checks before loading and rejects failures with plain errors.'

  return (
    <Card>
      <CardHeader eyebrow="Load checks" title="Every load is validated" />
      <ul className="divide-y divide-line">
        {rows.map(({ label, result }) => (
          <li key={label} className="px-6 py-2.5 text-[13px]">
            <div className="flex min-h-6 items-center justify-between gap-3">
              <span className={result && !result.passed ? 'font-semibold text-ink' : 'text-ink-soft'}>{label}</span>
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
      <p className="border-t border-line px-6 py-3 text-[12px] leading-relaxed text-muted">
        {!run && (load ? `No quarter added since the reset on ${when}. ${ahead}` : `No quarter added since the original data. ${ahead}`)}
        {run?.status === 'loaded' && `Last load: ${quarter} bundle, ${when}. Failures are rejected with plain errors.`}
        {run && run.status !== 'loaded' && (
          <>
            <span className="font-semibold text-danger">{quarter} was not loaded</span> ({when}). Fix the failed checks in the bundle, then add the quarter again.
          </>
        )}
      </p>
      <LoadHistory d={d} />
    </Card>
  )
}

function LoadHistory({ d }: { d: AdminDataDto }) {
  return (
    <details className="group border-t border-line">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-6 py-3.5 text-sm font-semibold text-ink hover:text-brand-strong [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 text-muted transition-transform group-open:rotate-90" aria-hidden />
        Load history <span className="font-normal text-muted">{d.loads.length}</span>
      </summary>
      <div className="border-t border-line">
        {d.loads.length > 0 ? (
          <ul className="divide-y divide-line">
            {d.loads.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-6 py-3 text-[13px]">
                <span className="text-ink">{l.action === 'reset' ? 'Reset to the original data' : `Add ${l.quarterId ? quarterLabel(l.quarterId) : 'a quarter'}`}</span>
                <span className="flex items-center gap-3">
                  <span className="text-muted">{shortDay(l.createdAt)}</span>
                  <Chip tone={l.status === 'loaded' ? 'brand' : 'danger'}>{l.status === 'loaded' ? (l.action === 'reset' ? 'Done' : 'Loaded') : 'Rejected'}</Chip>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-4 text-[13px] text-ink-soft">No quarter has been added and no reset has run yet. Each one is listed here.</p>
        )}
        <p className="border-t border-line px-6 py-3 text-[12px] leading-relaxed text-muted">
          In the database: {d.counts.teams} teams · {d.counts.weeks.toLocaleString('en-US')} team-weeks · {d.counts.interventions} interventions · {d.counts.users} accounts
        </p>
      </div>
    </details>
  )
}
