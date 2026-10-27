import { useMemo, useState, type FormEvent } from 'react'
import { CalendarClock, CheckCircle2, Sparkles } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getItems, getMenu, getOrg, getOutcomes, getReviewQuestions, getTeams, measureName, previewEarliestVerdict, previewFinalVerdict, previewPlan } from '../lib/api'
import { addDays, formatDate } from '../lib/dates'
import { Button, Card, Container, cx, Eyebrow, PageHeader } from '../components/ui/primitives'
import { useDemoNotice } from '../components/ui/DemoNotice'
import type { InterventionType, ItemId, OutcomeId } from '../types'

const label = 'text-[13px] font-semibold text-ink-soft'
const input = 'mt-1 h-10 w-full rounded-sm border border-line-strong bg-canvas px-3 text-sm text-ink focus:border-brand-strong'

export default function LogInterventionPage() {
  const { role } = useRole()
  const notice = useDemoNotice()
  const org = getOrg()
  const menu = getMenu()
  const teams = getTeams(role)
  const [type, setType] = useState<InterventionType>('Weekly one-on-ones')
  const [otherName, setOtherName] = useState('')
  const [teamIds, setTeamIds] = useState<string[]>([teams.find((t) => t.id === 'C')?.id ?? teams[0].id])
  const [start, setStart] = useState('2026-10-12')
  const [focus, setFocus] = useState<ItemId>('Q05')
  const [outcome, setOutcome] = useState<OutcomeId>('turnover')
  const [owner, setOwner] = useState<'Manager' | 'Team member'>('Manager')
  const [weeks, setWeeks] = useState(4)
  const [description, setDescription] = useState('')
  const maxStart = addDays(org.currentDate, 90)
  const option = menu.find((m) => m.type === type)

  const chooseType = (t: InterventionType) => {
    setType(t)
    const m = menu.find((x) => x.type === t)
    if (m) {
      setFocus(m.focusItem)
      setOutcome(m.outcome)
    }
  }

  const preview = useMemo(() => {
    return {
      earliest: previewEarliestVerdict(start, focus),
      final: previewFinalVerdict(start),
      ...previewPlan(start),
    }
  }, [start, focus])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    notice(
      `Nothing was saved. In the full product, ${teamIds.length > 1 ? `${teamIds.length} separate entries would be created` : 'the intervention would be logged'} and the earliest verdict date shown: ${preview.earliest ? formatDate(preview.earliest) : 'not yet known'}.`,
    )
  }

  return (
    <Container>
      <PageHeader
        eyebrow="Log intervention"
        title="Log what your team committed to"
        description="Pick from the menu, confirm the details, and save. It takes under two minutes, and you can do it on a phone."
      />
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_380px] gap-8">
        <div className="space-y-8">
          <Card className="p-6">
            <div className="flex items-start gap-3">
              <Sparkles className="mt-0.5 h-5 w-5 text-brand-strong" aria-hidden />
              <div className="flex-1">
                <p className="text-sm font-semibold text-ink">Prefer to describe it?</p>
                <p className="mt-0.5 text-[13px] text-ink-soft">Write a sentence and ImpactLoop fills the fields below for you to confirm. The description is then discarded. Please don&rsquo;t type names.</p>
                <div className="mt-3 flex gap-3">
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="For example: starting weekly one-on-ones next Monday to help with turnover"
                    className={cx(input, 'mt-0 flex-1')}
                    aria-label="Plain-language description"
                  />
                  <Button variant="secondary" onClick={() => notice('Filling fields from a description is not part of this prototype.')}>
                    Fill the fields
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          <fieldset>
            <legend className="font-serif text-[22px]">1. Intervention</legend>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {[...menu.map((m) => m.type), 'Other' as const].map((t) => {
                const m = menu.find((x) => x.type === t)
                const active = type === t
                return (
                  <label
                    key={t}
                    className={cx(
                      'flex cursor-pointer gap-3 rounded-sm border p-4 transition-colors',
                      active ? 'border-brand-strong bg-brand-tint' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <input type="radio" name="type" checked={active} onChange={() => chooseType(t)} className="mt-1 accent-brand-strong" />
                    <span>
                      <span className="block text-[15px] font-semibold text-ink">{t}</span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-ink-soft">{m ? m.description : 'Something not on the menu. Give it a short name; an HR business partner categorizes it before it joins the playbook.'}</span>
                      {m && (
                        <span className="mt-2 block text-[12px] text-muted">
                          Suggested: {m.focusItem} · {measureName(m.outcome).toLowerCase()}
                        </span>
                      )}
                    </span>
                  </label>
                )
              })}
            </div>
            {type === 'Other' && (
              <label className={cx(label, 'mt-4 block')}>
                Short name
                <input value={otherName} onChange={(e) => setOtherName(e.target.value)} maxLength={40} placeholder="For example: Peer buddy program" className={input} />
              </label>
            )}
            {option && (
              <p className="mt-3 flex items-start gap-2 text-[13px] text-ink-soft">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
                <span>
                  <strong className="font-semibold text-ink">Definition of done:</strong> {option.definitionOfDone}
                </span>
              </p>
            )}
          </fieldset>

          <fieldset>
            <legend className="font-serif text-[22px]">2. Team and timing</legend>
            <div className="mt-4 grid grid-cols-2 gap-5">
              <div>
                <p className={label}>{role === 'hrbp' ? 'Teams (each becomes a separate entry)' : 'Team'}</p>
                <div className="mt-1 flex max-h-[132px] flex-wrap gap-2 overflow-y-auto rounded-sm border border-line-strong p-2">
                  {teams.map((t) => {
                    const on = teamIds.includes(t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setTeamIds((ids) => (role === 'hrbp' ? (on ? ids.filter((x) => x !== t.id) : [...ids, t.id]) : [t.id]))
                        }
                        className={cx('h-8 rounded-sm border px-2.5 text-[13px] font-semibold', on ? 'border-brand-strong bg-brand-tint text-brand-strong' : 'border-line text-ink-soft hover:border-line-strong')}
                      >
                        {t.name}
                      </button>
                    )
                  })}
                </div>
              </div>
              <label className={label}>
                Start date
                <input type="date" value={start} min="2026-09-01" max={maxStart} onChange={(e) => e.target.value && setStart(e.target.value)} className={input} />
                <span className="mt-1 block text-[12px] font-normal text-muted">Up to 90 days ahead ({formatDate(maxStart)}).</span>
              </label>
              <label className={label}>
                Check-in interval
                <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={input}>
                  {[2, 3, 4, 5, 6, 7, 8].map((w) => (
                    <option key={w} value={w}>
                      Every {w} weeks{w === 4 ? ' (default)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <p className={label}>Owner</p>
                <div className="mt-1 flex gap-2">
                  {(['Manager', 'Team member'] as const).map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={owner === o}
                      onClick={() => setOwner(o)}
                      className={cx('h-10 flex-1 rounded-sm border text-sm font-semibold', owner === o ? 'border-brand-strong bg-brand-tint text-brand-strong' : 'border-line-strong text-ink-soft')}
                    >
                      {o}
                    </button>
                  ))}
                </div>
                <span className="mt-1 block text-[12px] text-muted">A role, never a name.</span>
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend className="font-serif text-[22px]">3. Focus item and intended outcome</legend>
            <p className="mt-1 text-[13px] text-ink-soft">Pre-filled from the menu. Edit them to match the team&rsquo;s State of the Team conversation.</p>
            <div className="mt-4 grid grid-cols-2 gap-5">
              <label className={label}>
                Focus item
                <select value={focus} onChange={(e) => setFocus(e.target.value as ItemId)} className={input}>
                  {getItems()
                    .filter((i) => i.id !== 'Q00')
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.id} {i.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className={label}>
                Intended outcome
                <select value={outcome} onChange={(e) => setOutcome(e.target.value as OutcomeId)} className={input}>
                  {getOutcomes().map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.intendedOutcome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          <div className="flex items-center gap-4 border-t border-line pt-6">
            <Button type="submit" size="lg" disabled={teamIds.length === 0}>
              Save intervention
            </Button>
            <span className="text-[13px] text-muted">Changes to the start date, focus item, or outcome more than 14 days after logging never alter what is assessed.</span>
          </div>
        </div>

        <aside className="space-y-6">
          <div className="sticky top-[92px] space-y-6">
            <Card className="p-6">
              <Eyebrow tone="brand">When you&rsquo;ll get a verdict</Eyebrow>
              <div className="mt-3 flex items-start gap-3">
                <CalendarClock className="mt-1 h-6 w-6 text-brand-strong" aria-hidden />
                <div>
                  <p className="font-serif text-[26px] leading-tight">{preview.earliest ? formatDate(preview.earliest) : 'Not yet known'}</p>
                  <p className="text-[13px] text-ink-soft">Earliest verdict date{focus === 'Q12' ? ' (Q12 needs four after quarters)' : ''}</p>
                </div>
              </div>
              <dl className="mt-5 space-y-3 border-t border-line pt-4 text-[13px]">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Baseline</dt>
                  <dd className="text-right text-ink">
                    {preview.baseline[0]} to {preview.baseline[3]}
                  </dd>
                </div>
                {preview.skipped.length > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted">Skipped</dt>
                    <dd className="text-right text-ink">{preview.skipped.join(', ')}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">First after quarter</dt>
                  <dd className="text-right text-ink">{preview.firstAfter}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Final verdict</dt>
                  <dd className="text-right text-ink">{formatDate(preview.final)}</dd>
                </div>
              </dl>
            </Card>
            <Card className="p-6">
              <Eyebrow className="mb-2">Recording whether it was taken</Eyebrow>
              <p className="text-[13px] leading-relaxed text-ink-soft">
                Every {weeks} weeks, a one-tap check-in asks the team&rsquo;s two review questions and records <strong className="text-ink">Done as planned</strong> (80% or more),{' '}
                <strong className="text-ink">Partly done</strong> (50% to 79%), or <strong className="text-ink">Not done</strong> (under 50%).
              </p>
              <ol className="mt-3 space-y-1 font-serif text-[14px] italic text-ink">
                {getReviewQuestions().map((q) => (
                  <li key={q}>&ldquo;{q}&rdquo;</li>
                ))}
              </ol>
            </Card>
          </div>
        </aside>
      </form>
    </Container>
  )
}
