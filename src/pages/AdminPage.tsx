// Administration (PRD Section 4, FR-16): quarterly data loads and reset, and invitation-only accounts
// linked to units or teams. Administrators see no results data.
import { Fragment, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { CalendarPlus, ChevronRight, Copy, RotateCcw, UserPlus } from 'lucide-react'
import type { AdminDataDto, AdminUsersDto, LoadCheck, Role } from '../types'
import { ROLE_LABELS } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { formatDate, formatShortDate, quarterLabel } from '../lib/format'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, CardHeader, Chip, Container, cx, Eyebrow, PageHeader, Select, Tabs } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

type Tab = 'data' | 'accounts'
type Account = AdminUsersDto['users'][number]
type Load = AdminDataDto['loads'][number]

const ROLES = Object.keys(ROLE_LABELS) as Role[]
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)
const shortDay = (iso: string) => formatShortDate(iso.slice(0, 10))
const andList = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const INPUT = 'h-10 rounded-sm border border-line-strong bg-canvas px-3 text-sm font-normal text-ink focus:border-brand-strong'

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>('data')
  const [inviting, setInviting] = useState(false)
  const data = useApi<AdminDataDto>('/admin/data')
  const users = useApi<AdminUsersDto>('/admin/users')
  return (
    <Container>
      <PageHeader
        eyebrow="Administration"
        title="Keep ImpactLoop running"
        description="Accounts are invitation-only, with one role each. Administrators manage data loads but do not see results."
        actions={
          <Button
            onClick={() => {
              setTab('accounts')
              setInviting(true)
            }}
          >
            <UserPlus className="h-4 w-4" aria-hidden /> Invite account
          </Button>
        }
      />
      <Tabs
        label="Administration sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'data', label: 'Quarterly data' },
          { value: 'accounts', label: 'Accounts' },
        ]}
      />
      <div className="mt-8">
        {tab === 'data' ? (
          <Loadable state={data} label="Loading the data status">
            {(d) => <DataPanel d={d} reload={data.reload} />}
          </Loadable>
        ) : (
          <Loadable state={users} label="Loading accounts">
            {(u) => <Accounts u={u} reload={users.reload} inviting={inviting} onInviting={setInviting} />}
          </Loadable>
        )}
      </div>
    </Container>
  )
}

// ---------------------------------------------------------------- quarterly data (FR-16)

function DataPanel({ d, reload }: { d: AdminDataDto; reload: () => void }) {
  const { reloadMeta } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState<'add' | 'reset' | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  // Checks from the last attempt show at once; the reloaded load history then replaces them.
  const [attempt, setAttempt] = useState<Load | null>(null)
  const [seen, setSeen] = useState(d)
  if (d !== seen) {
    setSeen(d)
    setAttempt(null)
  }
  // The checks shown are from the most recent load, unless a reset came after it.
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
  if (d.next && d.next.prepared) nextText = `Adding ${d.next.label} moves the current date to the first day of the following quarter, reassesses every intervention, and notifies users.`
  else if (d.next) nextText = `The ${d.next.label} bundle is not prepared yet, so it cannot be added.`

  return (
    <div className="max-w-3xl space-y-6">
      <Card className="p-6">
        <Eyebrow tone="brand">Quarterly data</Eyebrow>
        <p className="mt-2 font-serif text-[24px] leading-tight">Current date: {formatDate(d.currentDate)}</p>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
          Data loaded through {loadedLabel}. {nextText}
        </p>
        {d.ai && (
          <p className={`mt-2 max-w-2xl text-[13px] leading-relaxed ${d.ai.paused ? 'font-semibold text-danger' : 'text-ink-soft'}`}>
            AI spending this month: about US${d.ai.spentUsd.toFixed(2)} of the US${d.ai.limitUsd} limit, estimated from token counts.{' '}
            {d.ai.paused ? 'The limit is reached, so Ask is paused until next month.' : 'You get a notice at 50% and 80%.'}
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          {canAdd && (
            <Button onClick={addQuarter} disabled={busy !== null}>
              <CalendarPlus className="h-4 w-4" aria-hidden /> {busy === 'add' ? 'Adding and checking…' : 'Add next quarter'}
            </Button>
          )}
          <Button variant="secondary" onClick={() => setConfirmReset(true)} disabled={busy !== null || confirmReset}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Reset data
          </Button>
        </div>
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
      </Card>
      <ChecksCard load={latest} />
      <LoadHistory d={d} />
    </div>
  )
}

function ChecksCard({ load }: { load: Load | undefined }) {
  if (!load || load.action !== 'add')
    return (
      <EmptyState
        title={load ? 'No quarter added since the reset' : 'No quarter added since the original data'}
        text="Add next quarter checks the bundle before loading it: required fields, valid values, responses within headcount, known teams, quarter order, the synthetic marker, and no person-level fields. Each check and any plain errors appear here."
      />
    )
  const label = load.quarterId ? quarterLabel(load.quarterId) : 'The last load'
  return (
    <Card>
      <CardHeader eyebrow="Load checks" title={load.status === 'loaded' ? `${label} passed every check` : `${label} was not loaded`} />
      <ul className="divide-y divide-line">
        {load.checks.map((c) => (
          <li key={c.check} className="px-6 py-2.5 text-[13px]">
            <div className="flex items-center justify-between gap-3">
              <span className={c.passed ? 'text-ink-soft' : 'font-semibold text-ink'}>{c.check}</span>
              <Chip tone={c.passed ? 'brand' : 'danger'}>{c.passed ? 'Passed' : 'Failed'}</Chip>
            </div>
            {!c.passed && c.errors.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-1 pl-5 leading-relaxed text-ink">
                {c.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-6 py-3 text-[12px] text-muted">
        Checked {shortDay(load.createdAt)}. {load.status === 'loaded' ? 'Failures are rejected with plain errors.' : 'Fix the failed checks in the bundle, then add the quarter again.'}
      </p>
    </Card>
  )
}

function LoadHistory({ d }: { d: AdminDataDto }) {
  return (
    <details className="group rounded-sm border border-line">
      <DisclosureSummary>
        Load history <span className="font-normal text-muted">{d.loads.length}</span>
      </DisclosureSummary>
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
        <p className="border-t border-line px-6 py-3 text-[12px] text-muted">
          In the database: {d.counts.teams} teams · {d.counts.weeks.toLocaleString('en-US')} team-weeks · {d.counts.interventions} interventions · {d.counts.users} accounts
        </p>
      </div>
    </details>
  )
}

// ---------------------------------------------------------------- accounts

function Accounts({ u, reload, inviting, onInviting }: { u: AdminUsersDto; reload: () => void; inviting: boolean; onInviting: (v: boolean) => void }) {
  const { user: me } = useAuth()
  const toast = useToast()
  const [linking, setLinking] = useState<number | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  const linkedTo = (x: Account): ReactNode => {
    if (x.role === 'hrbp') {
      const names = u.units.filter((n) => x.unitIds.includes(n.id)).map((n) => n.name)
      return names.length ? andList(names) : <span className="text-caution">No units linked</span>
    }
    if (x.role === 'manager') {
      const names = u.teams.filter((t) => x.teamIds.includes(t.id)).map((t) => t.name)
      return names.length ? names.join(', ') : <span className="text-caution">No teams linked</span>
    }
    if (x.role === 'leader') return 'All units, unit level only'
    if (x.role === 'reviewer') return 'All units'
    return 'No results access'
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
    <div className="space-y-8">
      {inviting && <InviteForm u={u} onClose={() => onInviting(false)} onCreated={reload} />}
      <Card>
        <CardHeader eyebrow="Accounts" title={`${u.users.length} accounts`} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Name</th>
                <th className="px-3 py-3 font-semibold">Role</th>
                <th className="px-3 py-3 font-semibold">Linked to</th>
                <th className="px-6 py-3 text-right font-semibold">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {u.users.map((x) => (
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
                    <td className="px-6 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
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
    </div>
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
    // Pinned to the left edge so it stays in view when the table scrolls sideways on a phone.
    <div className="sticky left-0 w-[calc(100vw-5rem)] max-w-5xl px-6 py-5">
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
        <div className="mt-2 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {u.units.map((n) => (
            <div key={n.id}>
              <p className="eyebrow mb-2">{n.name}</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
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

function InviteForm({ u, onClose, onCreated }: { u: AdminUsersDto; onClose: () => void; onCreated: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('manager')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<{ email: string; temporaryPassword: string } | null>(null)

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
      <Card className="p-6">
        <Eyebrow tone="brand">Account created</Eyebrow>
        <p className="mt-2 text-sm text-ink">{created.email} can now sign in with this temporary password:</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <code className="tabular break-all rounded-sm border border-line-strong bg-surface-raised px-3 py-2 text-[15px] tracking-[0.04em] text-ink">{created.temporaryPassword}</code>
          <Button variant="secondary" size="sm" onClick={() => copy(created.temporaryPassword)}>
            <Copy className="h-3.5 w-3.5" aria-hidden /> Copy
          </Button>
        </div>
        <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
          Share it privately, for example in person or by phone, never in a group channel. It is shown only once and cannot be shown again.
        </p>
        <Button className="mt-5" onClick={onClose}>
          Done
        </Button>
      </Card>
    )

  return (
    <Card>
      <CardHeader eyebrow="Invite account" title="New account" />
      <form onSubmit={submit} className="px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField label="Name" value={name} onChange={setName} required minLength={2} maxLength={80} autoComplete="off" />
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
    </Card>
  )
}

function TextField({ label, value, onChange, ...rest }: { label: string; value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className'>) {
  return (
    <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-soft">
      {label}
      <input {...rest} value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} />
    </label>
  )
}

/** A styled disclosure summary for secondary details. */
function DisclosureSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="flex cursor-pointer list-none items-center gap-2 px-6 py-4 text-sm font-semibold text-ink hover:text-brand-strong [&::-webkit-details-marker]:hidden">
      <ChevronRight className="h-4 w-4 text-muted transition-transform group-open:rotate-90" aria-hidden />
      {children}
    </summary>
  )
}
