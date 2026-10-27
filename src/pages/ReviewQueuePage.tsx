import { useState } from 'react'
import { getReviewQueue, getRisks } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { Button, Card, CardHeader, Chip, Container, cx, PageHeader, Tabs } from '../components/ui/primitives'
import { useDemoNotice } from '../components/ui/DemoNotice'

const MODES = [
  { id: 'describe', label: 'Limit answers to descriptions', text: 'Answers show changes with ranges and no verdict label.' },
  { id: 'pause', label: 'Pause verdicts', text: 'Verdicts are held back across the app until resumed.' },
  { id: 'withdraw', label: 'Withdraw a playbook entry', text: 'Removes one type-and-function cell from the playbook and summaries.' },
]

export default function ReviewQueuePage() {
  const notice = useDemoNotice()
  const [tab, setTab] = useState<'queue' | 'risks'>('queue')
  const queue = getReviewQueue()
  const risks = getRisks()
  const open = queue.filter((q) => q.status === 'Open').length

  return (
    <Container>
      <PageHeader
        eyebrow="Review queue · all units"
        title="Keep answers accurate and safe"
        description="Every flagged, withheld, or rule-based-only answer, plus a random 1 in 10 of all others, is reviewed within three working days. Askers are notified of the outcome."
      />
      <Tabs
        label="Review sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'queue', label: 'Answers to review', count: open },
          { value: 'risks', label: 'Risk register', count: risks.length },
        ]}
      />
      {tab === 'queue' ? (
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)_360px] gap-8">
          <Card>
            <ul className="divide-y divide-line">
              {queue.map((q) => (
                <li key={q.id} className="grid grid-cols-[1fr_auto] gap-6 px-6 py-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone={q.reason === 'Withheld' ? 'danger' : q.reason === 'Flagged' ? 'caution' : q.reason === 'Rule-based only' ? 'info' : 'neutral'}>{q.reason}</Chip>
                      <span className="text-[12px] text-muted">
                        {q.id} · {q.unit} · received {formatShortDate(q.received)} · due {formatShortDate(q.dueBy)}
                      </span>
                    </div>
                    <p className="mt-2 font-serif text-[18px] leading-snug text-ink">&ldquo;{q.question}&rdquo;</p>
                    <p className="mt-1 text-[13px] text-ink-soft">{q.note}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <Chip tone={q.status === 'Open' ? 'outline' : 'brand'}>{q.status}</Chip>
                    {q.status === 'Open' && (
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => notice('Confirming logs the review and notifies the asker.')}>
                          Confirm
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => notice('Corrections are logged and the asker is notified.')}>
                          Correct
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => notice('Retracting removes the answer and notifies the asker.')}>
                          Retract
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="self-start">
            <CardHeader eyebrow="Reviewer modes" title="Corrections in effect" />
            <ul className="divide-y divide-line">
              {MODES.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-4 px-6 py-4">
                  <div>
                    <p className="text-sm font-semibold text-ink">{m.label}</p>
                    <p className="mt-0.5 text-[13px] text-ink-soft">{m.text}</p>
                  </div>
                  <button
                    role="switch"
                    aria-checked={false}
                    aria-label={m.label}
                    onClick={() => notice('Reviewer modes are tested every release; they do not change this prototype.')}
                    className="relative mt-1 h-6 w-10 shrink-0 rounded-full bg-line-strong"
                  >
                    <span className="absolute left-1 top-1 h-4 w-4 rounded-full bg-canvas" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-6 py-3 text-[12px] text-muted">All modes off · last tested September 22, 2026.</p>
          </Card>
        </div>
      ) : (
        <Card className="mt-8 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Risk</th>
                <th className="px-3 py-3 font-semibold">Who could be harmed</th>
                <th className="px-3 py-3 font-semibold">Likelihood</th>
                <th className="px-3 py-3 font-semibold">Harm</th>
                <th className="px-3 py-3 font-semibold">Warning signal</th>
                <th className="px-3 py-3 font-semibold">Correction</th>
                <th className="px-3 py-3 font-semibold">Owner</th>
                <th className="px-6 py-3 font-semibold">Status · review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {risks.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-6 py-3">
                    <span className="font-semibold text-ink">{r.description}</span>
                    <span className="block text-muted">
                      {r.id} · last correction test {formatShortDate(r.lastTest)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-ink-soft">{r.harmed}</td>
                  {[r.likelihood, r.harm].map((v, i) => (
                    <td key={i} className="px-3 py-3">
                      <span className={cx('font-semibold', v === 'High' ? 'text-danger' : v === 'Medium' ? 'text-caution' : 'text-ink-soft')}>{v}</span>
                    </td>
                  ))}
                  <td className="px-3 py-3 text-ink-soft">{r.signal}</td>
                  <td className="px-3 py-3 text-ink-soft">{r.correction}</td>
                  <td className="px-3 py-3 text-ink-soft">{r.owner}</td>
                  <td className="px-6 py-3 text-ink-soft">
                    {r.status}
                    <span className="block text-muted">{formatShortDate(r.reviewDate)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </Container>
  )
}
