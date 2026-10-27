import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Database, MessageSquareText, Send, ShieldOff, Sparkles } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import {
  getAskScript,
  getIntervention,
  getInterventionChart,
  getOrg,
  getRankedPlaybook,
  getTeamResults,
  getTeamTrend,
  measureName,
  FUNCTIONS,
} from '../lib/api'
import type { AskScriptItem } from '../lib/api'
import { formatDate } from '../lib/dates'
import { formatChange, formatRange } from '../lib/rules'
import { ButtonLink, Card, Chip, Container, cx, Eyebrow, TextLink } from '../components/ui/primitives'
import { ConfidenceMeter, RateFlag, TierBadge, VerdictBadge } from '../components/ui/verdict'
import { BeforeAfterChart, TrendChart, VerdictBars } from '../components/charts/charts'
import { useDemoNotice } from '../components/ui/DemoNotice'

export default function AskPage() {
  const { role, user } = useRole()
  const script = getAskScript(role)
  const notice = useDemoNotice()
  const [asked, setAsked] = useState<string[]>(() => (script[0] ? [script[0].id] : []))
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [asked])

  const ask = (id: string) => setAsked((a) => (a.includes(id) ? a : [...a, id]))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    notice('Typed questions are not answered in this prototype. Pick a suggested question to see its scripted answer.')
    setDraft('')
  }

  return (
    <Container className="grid grid-cols-[300px_minmax(0,1fr)] gap-10 pt-10">
      <aside className="sticky top-[92px] self-start">
        <Eyebrow tone="brand">Ask ImpactLoop</Eyebrow>
        <h1 className="mt-2 font-serif text-[32px] leading-tight">Ask about your interventions</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Answers cover {user.role === 'manager' ? 'your teams' : 'the teams in your units'} and organization-wide playbook results. Please don&rsquo;t type names.
        </p>
        <Eyebrow className="mb-2 mt-8">Suggested questions</Eyebrow>
        <ul className="space-y-1">
          {script.map((s, i) => {
            const done = asked.includes(s.id)
            return (
              <li key={s.id}>
                <button
                  onClick={() => ask(s.id)}
                  className={cx(
                    'group flex w-full gap-3 rounded-sm px-3 py-2.5 text-left text-[13px] leading-snug transition-colors',
                    done ? 'bg-brand-tint text-ink' : 'text-ink-soft hover:bg-surface',
                  )}
                >
                  <span className={cx('font-serif text-[15px] leading-5', done ? 'text-brand-strong' : 'text-muted')}>{String(i + 1).padStart(2, '0')}</span>
                  <span>{s.question}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      <section aria-label="Conversation" className="min-w-0">
        <div className="space-y-8 pb-6">
          <AgentBubble>
            <p className="text-[15px] leading-relaxed text-ink">
              Hello {user.name.split(' ')[0]}. I can tell you whether a meaningful improvement followed an intervention, how complete it was, what has worked for similar
              teams, and summarize results for leaders. Fixed, tested rules produce every number and verdict; I explain them.
            </p>
          </AgentBubble>
          {asked.map((id, i) => {
            const item = script.find((s) => s.id === id)!
            return (
              <div key={id} ref={i === asked.length - 1 ? endRef : undefined} className="scroll-mt-28 space-y-4">
                <UserBubble text={item.question} />
                <AgentBubble>
                  <Answer item={item} />
                </AgentBubble>
              </div>
            )
          })}
        </div>
        <form onSubmit={submit} className="border-t border-line bg-canvas py-4">
          <div className="flex items-center gap-3 rounded-sm border border-line-strong px-4 focus-within:border-brand-strong">
            <MessageSquareText className="h-5 w-5 text-muted" aria-hidden />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about an intervention, a team, or the playbook"
              className="h-12 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
              aria-label="Your question"
            />
            <button type="submit" className="flex h-9 items-center gap-1.5 rounded-sm bg-brand-strong px-3 text-[13px] font-semibold text-on-dark hover:bg-brand-hover">
              <Send className="h-4 w-4" aria-hidden /> Ask
            </button>
          </div>
          <p className="mt-2 text-[12px] text-muted">Answers use synthetic, team-level data only. ImpactLoop never reports below team level or claims proof of causation.</p>
        </form>
      </section>
    </Container>
  )
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[75%] rounded-sm bg-ink px-4 py-3 text-[15px] leading-relaxed text-on-dark">{text}</p>
    </div>
  )
}

function AgentBubble({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-tint text-brand-strong" aria-hidden>
        <Sparkles className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

function Meta({ item }: { item: AskScriptItem }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
      <Chip tone="outline">{item.answerType}</Chip>
      <span>You asked about: {item.restatement}</span>
    </div>
  )
}

function DataUsed({ text }: { text: string }) {
  const org = getOrg()
  return (
    <p className="mt-4 flex items-start gap-2 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">
      <Database className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        Data used: {text} {org.ruleVersion} · {org.dataVersion} · synthetic data.
      </span>
    </p>
  )
}

function Answer({ item }: { item: AskScriptItem }) {
  const a = item.answer
  switch (a.kind) {
    case 'verdict':
      return <VerdictAnswer item={item} id={a.interventionId} chartKind={a.chart} withPlaybook={a.withPlaybook} />
    case 'status':
      return <StatusAnswer item={item} ids={a.interventionIds} />
    case 'completion':
      return <CompletionAnswer item={item} id={a.interventionId} />
    case 'playbook':
      return <PlaybookAnswer item={item} />
    case 'focus-choice':
      return <FocusAnswer item={item} teamId={a.teamId} />
    case 'decline':
      return (
        <Card className="p-5">
          <Meta item={item} />
          <p className="font-serif text-[20px] leading-snug">I can&rsquo;t answer that one.</p>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{a.reason}</p>
          <p className="mt-3 text-[15px] leading-relaxed text-ink">{a.alternative}</p>
          <TextLink to={a.altLink} className="mt-3">
            {a.altLabel}
          </TextLink>
        </Card>
      )
    case 'summary':
      return (
        <Card className="p-5">
          <Meta item={item} />
          <p className="text-[15px] leading-relaxed text-ink">
            The Q3 2026 leadership summary is ready as a draft for your units. It names no team or person, shows no money figures, and every figure covers at least 4 teams. You can
            edit its connecting wording and approve it for leaders.
          </p>
          <ButtonLink to="/summary" className="mt-4">
            Open the leadership summary <ArrowRight className="h-4 w-4" aria-hidden />
          </ButtonLink>
          <DataUsed text="every intervention started by September 30, 2026 in Ashford Center and Bellmont Center, with verdicts as of Q3 2026." />
        </Card>
      )
  }
}

function VerdictAnswer({ item, id, chartKind, withPlaybook }: { item: AskScriptItem; id: string; chartKind: 'outcome' | 'focus'; withPlaybook?: boolean }) {
  const row = getIntervention(id)!
  const { a, iv, team } = row
  const chart = getInterventionChart(id, chartKind === 'outcome' ? iv.outcome : iv.focusItem)
  return (
    <Card className="p-5">
      <Meta item={item} />
      <div className="flex flex-wrap items-center gap-3">
        <VerdictBadge a={a} />
        <TierBadge a={a} />
        <ConfidenceMeter confidence={a.confidence} />
      </div>
      {a.matchedSimilarTeams && <p className="mt-2 text-sm font-semibold text-caution">Change matched similar teams.</p>}
      <p className="mt-3 text-[15px] leading-relaxed text-ink">{a.explanation}</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {a.lines.map((l) => (
          <div key={l.measure} className="rounded-sm bg-surface-raised px-4 py-3">
            <Eyebrow>{l.role}</Eyebrow>
            <p className="mt-0.5 text-[13px] font-semibold text-ink">{l.measureName}</p>
            <p className="tabular mt-1 font-serif text-[22px] leading-none">{formatChange(l.estimate, l.decimals, l.unit)}</p>
            <p className="tabular mt-1 text-[12px] text-muted">
              Likely range {formatRange(l.low, l.high, l.decimals)} · {l.direction}
            </p>
          </div>
        ))}
      </div>
      {chart && (
        <div className="mt-5 rounded-sm border border-line p-4">
          <BeforeAfterChart chart={chart} height={200} teamLabel={team.name} />
        </div>
      )}
      <div className="mt-5 grid grid-cols-2 gap-5">
        <div>
          <Eyebrow className="mb-1.5">Recommended next step</Eyebrow>
          <p className="text-[15px] font-semibold text-ink">{a.nextStep}</p>
          <p className="mt-1 text-[13px] text-ink-soft">{a.nextStepReason} The manager and team decide.</p>
        </div>
        <div>
          <Eyebrow className="mb-1.5">Caveats</Eyebrow>
          <ul className="space-y-1 text-[13px] text-ink-soft">
            {a.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      </div>
      {withPlaybook && <PlaybookMini />}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <TextLink to={`/interventions/${id}`}>Full verdict, discussion questions, and show your work</TextLink>
        <RateFlag />
      </div>
      <DataUsed
        text={`${team.name} quarterly ${measureName(iv.focusItem)} and ${measureName(iv.outcome).toLowerCase()}, baseline ${a.plan.baseline[0].replace(/(\d{4})Q(\d)/, 'Q$2 $1')} to ${a.plan.baseline[3].replace(/(\d{4})Q(\d)/, 'Q$2 $1')}, ${a.plan.after.length} after quarters${a.comparison?.defensible ? `, comparison group of ${a.comparison.teams} similar teams (unnamed average)` : ''}.`}
      />
    </Card>
  )
}

function PlaybookMini() {
  const { shown } = getRankedPlaybook('Customer service')
  return (
    <div className="mt-5 rounded-sm border border-line p-4">
      <p className="text-sm font-semibold text-ink">What has worked for similar teams: customer service playbook</p>
      <ol className="mt-3 space-y-2">
        {shown.map((c, i) => (
          <li key={c.type} className="flex items-baseline gap-3 text-[13px]">
            <span className="font-serif text-[16px] text-brand-strong">{String(i + 1).padStart(2, '0')}</span>
            <span className="flex-1 font-semibold text-ink">{c.type}</span>
            <span className="tabular text-ink-soft">
              {c.counts['Meaningful improvement']} of {c.teams} teams with a meaningful improvement
            </span>
          </li>
        ))}
      </ol>
      <TextLink to="/playbook" className="mt-3">
        Open the playbook
      </TextLink>
    </div>
  )
}

function StatusAnswer({ item, ids }: { item: AskScriptItem; ids: string[] }) {
  return (
    <Card className="p-5">
      <Meta item={item} />
      <div className="space-y-4">
        {ids.map((id) => {
          const r = getIntervention(id)!
          return (
            <div key={id} className="rounded-sm border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-semibold text-ink">
                  {r.team.name} · {r.typeLabel}
                </p>
                <VerdictBadge a={r.a} />
              </div>
              {r.a.state === 'not-reportable' ? (
                <p className="mt-2 flex gap-2 text-[14px] leading-relaxed text-ink-soft">
                  <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
                  {r.a.explanation}
                </p>
              ) : (
                <>
                  <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">{r.a.explanation}</p>
                  {r.a.missing.map((m) => (
                    <p key={m} className="mt-1 text-[13px] text-ink-soft">
                      {m}
                    </p>
                  ))}
                  {r.a.earliestVerdictDate && <p className="mt-2 text-[14px] font-semibold text-ink">Earliest verdict date: {formatDate(r.a.earliestVerdictDate)}</p>}
                </>
              )}
              <p className="mt-2 text-[13px] text-ink">
                Next step: <span className="font-semibold">{r.a.nextStep}</span>
              </p>
            </div>
          )
        })}
      </div>
      <DataUsed text="check-ins and quarterly team-level results; Team K is excluded under the privacy minimum." />
    </Card>
  )
}

function CompletionAnswer({ item, id }: { item: AskScriptItem; id: string }) {
  const r = getIntervention(id)!
  const recorded = r.iv.checkIns.filter((c) => c.recorded)
  return (
    <Card className="p-5">
      <Meta item={item} />
      <div className="flex flex-wrap items-center gap-3">
        <VerdictBadge a={r.a} />
        <span className="text-[13px] text-ink-soft">
          {recorded.length} check-ins recorded · {r.overdue} overdue
        </span>
      </div>
      <p className="mt-3 text-[15px] leading-relaxed text-ink">{r.a.explanation}</p>
      {r.a.missing.map((m) => (
        <p key={m} className="mt-1 text-[14px] text-ink-soft">
          {m}
        </p>
      ))}
      <p className="mt-3 text-[14px] text-ink">
        Next step: <span className="font-semibold">{r.a.nextStep}</span>
      </p>
      <ButtonLink to="/check-ins" variant="secondary" className="mt-4">
        Record the check-in
      </ButtonLink>
      <DataUsed text={`${r.team.name} check-ins since ${formatDate(r.iv.startDate)}.`} />
    </Card>
  )
}

function PlaybookAnswer({ item }: { item: AskScriptItem }) {
  const outcome = item.answer.kind === 'playbook' ? item.answer.outcome : 'absenteeism'
  const sections = FUNCTIONS.map((fn) => ({ fn, ...getRankedPlaybook(fn, outcome) }))
  const bars = sections.flatMap((s) => s.shown.map((c) => ({ name: `${c.type} (${s.fn === 'Customer service' ? 'CS' : 'Disputes'})`, ...c.counts })))
  return (
    <Card className="p-5">
      <Meta item={item} />
      <p className="text-[15px] leading-relaxed text-ink">
        One menu type aims at lower absenteeism: work-schedule redesign. Across the organization, its verdicts are split between meaningful improvement and no meaningful change, in
        both functions. Unsuccessful results are included. These are results that followed the intervention, not proof that it works.
      </p>
      <div className="mt-4 rounded-sm border border-line p-4">
        <p className="mb-2 text-sm font-semibold text-ink">Playbook verdict counts by type, lower absenteeism</p>
        <VerdictBars data={bars} height={110} />
      </div>
      <ul className="mt-4 space-y-1 text-[13px] text-ink-soft">
        {sections.map((s) =>
          s.shown.map((c) => (
            <li key={s.fn + c.type}>
              {s.fn}: {c.teams} teams · {c.counts['Meaningful improvement']} meaningful improvement, {c.counts['No meaningful change']} no meaningful change · {c.tier3} at Tier 3, {c.tier2} at Tier 2
            </li>
          )),
        )}
      </ul>
      <p className="mt-3 text-[13px] text-ink-soft">
        The company-wide scheduling change in January 2026 lowered absenteeism on every team, so before/after comparisons since then credit any intervention. Look for Tier 3 results.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <TextLink to="/playbook">Open the playbook</TextLink>
        <RateFlag />
      </div>
      <DataUsed text="playbook verdicts for interventions aimed at lower absenteeism, both functions; cells with fewer than 4 teams are hidden." />
    </Card>
  )
}

function FocusAnswer({ item, teamId }: { item: AskScriptItem; teamId: string }) {
  const r = getTeamResults(teamId)
  const trend = getTeamTrend(teamId, 'engagement')
  return (
    <Card className="p-5">
      <Meta item={item} />
      <p className="text-[15px] leading-relaxed text-ink">
        Choosing a focus item stays with your State of the Team conversation, so I don&rsquo;t recommend one. Here is {r.team.name}&rsquo;s team results view to support that
        discussion, along with the playbook.
      </p>
      <div className="mt-4 rounded-sm border border-line p-4">
        <p className="text-sm font-semibold text-ink">Engagement score by quarter (exploratory)</p>
        <TrendChart data={trend} label={`${r.team.name} engagement score by quarter`} height={110} />
      </div>
      <div className="mt-4 flex flex-wrap gap-4">
        <TextLink to={`/teams/${teamId}`}>Open {r.team.name}&rsquo;s team results</TextLink>
        <TextLink to="/playbook">Open the playbook</TextLink>
      </div>
      <DataUsed text={`${r.team.name} quarterly item averages, ${r.latestQuarter.label}.`} />
    </Card>
  )
}

