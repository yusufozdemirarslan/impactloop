import { useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CircleSlash, Flag, Minus, PauseCircle, ShieldOff, ThumbsDown, ThumbsUp, Hourglass, CircleHelp, Ban } from 'lucide-react'
import type { Assessment, Confidence, ResultLine } from '../../types'
import { formatChange, formatRange } from '../../lib/rules'
import { formatDate } from '../../lib/dates'
import { getGallupNotice, getOrg, getReviewQuestions } from '../../lib/api'
import { Chip, cx, Eyebrow } from './primitives'
import { useDemoNotice } from './DemoNotice'

export function VerdictBadge({ a, size = 'md' }: { a: Assessment; size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'
  if (a.state === 'verdict') {
    const map = {
      'Meaningful improvement': { tone: 'brand' as const, icon: <ArrowUpRight className={s} aria-hidden /> },
      'No meaningful change': { tone: 'neutral' as const, icon: <Minus className={s} aria-hidden /> },
      'Mixed result': { tone: 'caution' as const, icon: <AlertTriangle className={s} aria-hidden /> },
      Decline: { tone: 'danger' as const, icon: <ArrowDownRight className={s} aria-hidden /> },
    }[a.label!]
    return (
      <Chip tone={map.tone} icon={map.icon}>
        {a.label}
      </Chip>
    )
  }
  const other = {
    descriptive: { tone: 'outline' as const, icon: <Hourglass className={s} aria-hidden /> },
    'not-reportable': { tone: 'outline' as const, icon: <ShieldOff className={s} aria-hidden /> },
    unreliable: { tone: 'outline' as const, icon: <CircleSlash className={s} aria-hidden /> },
    'not-carried-out': { tone: 'caution' as const, icon: <Ban className={s} aria-hidden /> },
    'completion-unknown': { tone: 'caution' as const, icon: <CircleHelp className={s} aria-hidden /> },
    stopped: { tone: 'outline' as const, icon: <PauseCircle className={s} aria-hidden /> },
  }[a.state]
  return (
    <Chip tone={other.tone} icon={other.icon}>
      {a.stateLabel}
    </Chip>
  )
}

export function TierBadge({ a }: { a: Assessment }) {
  return (
    <span className="whitespace-nowrap text-[12px] font-semibold text-ink-soft">
      Tier {a.tier} <span className="font-normal text-muted">· {a.tierName}</span>
    </span>
  )
}

const LEVELS: Confidence[] = ['Low', 'Moderate', 'High']
export function ConfidenceMeter({ confidence, showLabel = true }: { confidence?: Confidence; showLabel?: boolean }) {
  if (!confidence) return <span className="text-[12px] text-muted">No confidence level: no verdict</span>
  const n = LEVELS.indexOf(confidence) + 1
  return (
    <span className="inline-flex items-center gap-2" aria-label={`${confidence} confidence`}>
      <span className="flex items-end gap-[3px]" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cx('w-[5px] rounded-[1px]', i <= n ? 'bg-ink' : 'bg-line-strong')} style={{ height: 6 + i * 4 }} />
        ))}
      </span>
      {showLabel && <span className="whitespace-nowrap text-[13px] font-semibold text-ink">{confidence} confidence</span>}
    </span>
  )
}

export function ResultLineRow({ line, tier, descriptive }: { line: ResultLine; tier: number; descriptive: boolean }) {
  const icon =
    line.direction === 'improved' ? (
      <ArrowUpRight className="h-4 w-4 text-brand-strong" aria-hidden />
    ) : line.direction === 'declined' ? (
      <ArrowDownRight className="h-4 w-4 text-danger" aria-hidden />
    ) : (
      <Minus className="h-4 w-4 text-muted" aria-hidden />
    )
  return (
    <div className="grid grid-cols-[1fr_auto] items-start gap-x-6 gap-y-1 py-3">
      <div>
        <Eyebrow>{line.role}</Eyebrow>
        <p className="mt-0.5 text-[15px] font-semibold text-ink">{line.measureName}</p>
        <p className="mt-0.5 text-[13px] text-ink-soft">
          {descriptive ? 'Change since the baseline' : tier === 3 ? 'Change relative to similar teams' : 'Change against the baseline'} · likely range{' '}
          <span className="tabular">{formatRange(line.low, line.high, line.decimals)}</span>
        </p>
        {line.matchedSimilarTeams && (
          <p className="mt-1 text-[13px] text-caution">
            Before/after alone: <span className="tabular">{formatChange(line.beforeAfter, line.decimals, line.unit)}</span>. The change matched similar teams.
          </p>
        )}
      </div>
      <div className="text-right">
        <p className="tabular font-serif text-[26px] leading-none text-ink">{formatChange(line.estimate, line.decimals, line.unit)}</p>
        {!descriptive && (
          <p className="mt-1 inline-flex items-center gap-1 text-[12px] font-semibold text-ink-soft">
            {icon}
            {line.direction === 'no meaningful change' ? 'No meaningful change' : line.direction === 'improved' ? 'Meaningful improvement' : 'Meaningful decline'}
          </p>
        )}
      </div>
    </div>
  )
}

export function VerdictCard({ a, teamName, typeLabel }: { a: Assessment; teamName: string; typeLabel: string }) {
  const descriptive = a.state !== 'verdict'
  return (
    <div className="rounded-sm border border-line bg-canvas">
      <div className="border-b border-line px-6 py-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Eyebrow tone="brand">{a.state === 'verdict' ? 'Verdict' : 'Result'}</Eyebrow>
          <TierBadge a={a} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-serif text-[30px] leading-tight">{a.stateLabel}</h2>
          <ConfidenceMeter confidence={a.confidence} />
        </div>
        {a.matchedSimilarTeams && <p className="mt-2 text-sm font-semibold text-caution">Change matched similar teams.</p>}
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">{a.explanation}</p>
        <p className="mt-2 text-[12px] text-muted">
          AI-written explanation of fixed results for {teamName} · {typeLabel} · passed the answer check
        </p>
      </div>
      {a.lines.length > 0 && (
        <div className="divide-y divide-line px-6">
          {a.lines.map((l) => (
            <ResultLineRow key={l.measure} line={l} tier={a.tier} descriptive={descriptive} />
          ))}
        </div>
      )}
      {a.confidenceReasons.length > 0 && (
        <div className="border-t border-line bg-surface-raised px-6 py-4">
          <Eyebrow className="mb-2">Why confidence was lowered</Eyebrow>
          <ul className="space-y-1 text-sm text-ink-soft">
            {a.confidenceReasons.map((r) => (
              <li key={r} className="flex gap-2">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-ink-soft" aria-hidden />
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
      {a.missing.length > 0 && (
        <div className="border-t border-line bg-surface-raised px-6 py-4">
          <Eyebrow className="mb-2">What is missing</Eyebrow>
          <ul className="space-y-1 text-sm text-ink-soft">
            {a.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          {a.earliestVerdictDate && (
            <p className="mt-2 text-sm font-semibold text-ink">Earliest verdict date: {formatDate(a.earliestVerdictDate)}</p>
          )}
        </div>
      )}
    </div>
  )
}

export function NextStepCard({ a }: { a: Assessment }) {
  return (
    <div className="rounded-sm border-l-[3px] border-brand bg-brand-tint px-5 py-4">
      <Eyebrow tone="brand">Recommended next step</Eyebrow>
      <p className="mt-1 font-serif text-[20px] leading-snug text-ink">{a.nextStep}</p>
      <p className="mt-1 text-sm text-ink-soft">{a.nextStepReason} The manager and team decide.</p>
    </div>
  )
}

export function CaveatsList({ a }: { a: Assessment }) {
  return (
    <ul className="space-y-2 text-sm leading-relaxed text-ink-soft">
      {a.caveats.map((c) => (
        <li key={c} className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
          {c}
        </li>
      ))}
    </ul>
  )
}

/** FR-14: discussion questions for the focus item, shown in order and attributed. */
export function DiscussionQuestions({ focus }: { focus: string }) {
  const [q1, q2] = getReviewQuestions()
  return (
    <div>
      <p className="text-sm leading-relaxed text-ink-soft">For the team review on {focus}, start with the two review questions:</p>
      <ol className="mt-3 space-y-2">
        {[q1, q2].map((q, i) => (
          <li key={q} className="flex gap-3 text-[15px] text-ink">
            <span className="font-serif text-[18px] leading-6 text-brand-strong">{i + 1}</span>
            <span className="font-serif italic">&ldquo;{q}&rdquo;</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[13px] leading-relaxed text-muted">
        The first three discussion-question paragraphs for {focus} appear here from the reference library, unaltered and attributed. {getGallupNotice()}
      </p>
    </div>
  )
}

export function RateFlag() {
  const notice = useDemoNotice()
  const [rated, setRated] = useState<'up' | 'down' | null>(null)
  return (
    <div className="no-print flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
      <span>Was this answer helpful?</span>
      <button
        onClick={() => {
          setRated('up')
          notice('Ratings are not stored in this prototype.')
        }}
        aria-pressed={rated === 'up'}
        className={cx('inline-flex h-8 w-8 items-center justify-center rounded-sm border', rated === 'up' ? 'border-brand-strong bg-brand-tint text-brand-strong' : 'border-line hover:border-line-strong')}
        aria-label="Helpful"
      >
        <ThumbsUp className="h-4 w-4" />
      </button>
      <button
        onClick={() => {
          setRated('down')
          notice('Ratings are not stored in this prototype.')
        }}
        aria-pressed={rated === 'down'}
        className={cx('inline-flex h-8 w-8 items-center justify-center rounded-sm border', rated === 'down' ? 'border-ink bg-surface text-ink' : 'border-line hover:border-line-strong')}
        aria-label="Not helpful"
      >
        <ThumbsDown className="h-4 w-4" />
      </button>
      <button onClick={() => notice('Flags go to the review queue in the full product.')} className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-sm border border-line px-2.5 hover:border-line-strong">
        <Flag className="h-3.5 w-3.5" /> Flag with a reason
      </button>
    </div>
  )
}

/** FR-10: show-your-work view. Every number on the verdict traces to this list. */
export function ShowYourWork({ a, teamName, members, startDate, loggedDate }: { a: Assessment; teamName: string; members: number; startDate: string; loggedDate: string }) {
  const org = getOrg()
  const q = (ids: string[]) => (ids.length ? ids.map((x) => x.replace(/(\d{4})Q(\d)/, 'Q$2 $1')).join(', ') : 'None')
  const rows: [string, string][] = [
    ['Data', `${teamName} (${members} members): quarterly team-level survey averages and outcomes. Synthetic data.`],
    ['Start and logging', `Started ${formatDate(startDate)}; logged ${formatDate(loggedDate)}.`],
    ['Baseline', q(a.plan.baseline)],
    ['Skipped quarters', q(a.plan.skipped)],
    ['After quarters used', q(a.plan.after)],
    ['Season pairing', a.plan.after.map((x) => `${x.replace(/(\d{4})Q(\d)/, 'Q$2 $1')} vs ${a.plan.pairs[x]?.replace(/(\d{4})Q(\d)/, 'Q$2 $1')}`).join('; ') || 'Not applicable yet'],
    ['Comparison group', a.comparison ? `${a.comparison.description}. Shown only as a combined, unnamed average.` : 'None'],
    [
      'Method',
      a.tier === 3
        ? 'Season-paired change for the team minus the equal-weighted change for similar teams, tested against normal variation; 90% likely ranges.'
        : 'Season-paired change against the baseline, tested against normal variation; 90% likely ranges.',
    ],
    ['Completion', a.completion],
    ['Confidence reasons', a.confidenceReasons.length ? a.confidenceReasons.join('; ') : a.confidence ? 'No caution flags' : 'Not applicable'],
    ['Overlaps', a.overlapIds.length ? a.overlapIds.join(', ') : 'None'],
    ['Rule version', `${org.ruleVersion} · ${org.dataVersion}`],
    [
      'What would change the verdict',
      a.isFinal
        ? 'This is the final verdict; it changes only if the underlying data is corrected.'
        : a.state === 'verdict'
          ? 'The fourth after quarter, a missed or partial check-in, or a new overlapping intervention.'
          : a.missing.join(' ') || 'Not applicable',
    ],
  ]
  return (
    <dl className="divide-y divide-line text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[200px_1fr] gap-4 py-2.5">
          <dt className="font-semibold text-ink">{k}</dt>
          <dd className="text-ink-soft">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
