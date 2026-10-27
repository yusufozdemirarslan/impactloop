import { useRole } from '../components/layout/RoleContext'
import { getInterventions, getOrg } from '../lib/api'
import { formatDate } from '../lib/dates'
import { Card, CardHeader, Container, PageHeader } from '../components/ui/primitives'
import { VerdictBadge } from '../components/ui/verdict'

const CONTRACT: [string, string, string, string][] = [
  ['team_id', 'Team identifier', 'text', 'Known team; never a person'],
  ['quarter', 'Calendar quarter', 'YYYYQn', 'In order, October 2023 onward'],
  ['item_avg_Q00…Q12', 'Team average per item', '1.00 to 5.00', 'Only with 4 or more responses; Q00 in December only'],
  ['responses', 'Survey responses', 'count', 'At most the team headcount'],
  ['headcount', 'Average members in quarter', 'count', 'Outcomes need an average of 4 or more'],
  ['voluntary_turnover', 'Annualized share of average headcount leaving by choice', '%', '0 to 100'],
  ['absenteeism', 'Share of scheduled hours lost to unplanned absence', '%', '0 to 100'],
  ['productivity', 'Contacts per paid hour, first year indexed to 100', 'index', 'Positive'],
  ['customer_satisfaction', 'Post-contact rating', '0 to 100', '0 to 100'],
  ['synthetic_marker', 'Marks the bundle as synthetic', 'true', 'Required; loads without it are rejected'],
]

export default function DataGuidePage() {
  const { role } = useRole()
  const org = getOrg()
  const planted = getInterventions('reviewer').filter((r) => ['C', 'F', 'H', 'K', 'M', 'P', 'R', 'S', 'W', 'Y'].includes(r.team.id))
  return (
    <Container>
      <PageHeader
        eyebrow="Data guide"
        title="What was simulated, and why"
        description="All data is synthetic and team-level: a fictional retail bank’s contact centers with 48 teams in 4 sites. Synthetic data keeps real employee information out and lets known effects be planted, so verdicts can be checked against the truth."
      />
      <div className="grid grid-cols-2 gap-8">
        <Card className="p-6">
          <h2 className="font-serif text-[22px]">The synthetic organization</h2>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-soft">
            <li>About 570 employees in 48 teams: 36 in customer service and 12 in card disputes and fraud. Most teams have 8 to 18 members; two have 5, and one has 3.</li>
            <li>History from October 2023 to September 2026. The current date is {formatDate(org.currentDate)}; four more prepared quarters can be added.</li>
            <li>Quarterly surveys open in the first two weeks of each quarter&rsquo;s last month. Participation is about 80% annually and 72% on pulses.</li>
            <li>A company-wide scheduling change in January 2026 cut absenteeism from about 9.1% to 6.8% and lifted Q02 on all customer service teams.</li>
            <li>Effects are modest and noisy. Interventions logged during use show no planted effect and affect no playbook, summary, or comparison group.</li>
          </ul>
        </Card>
        <Card>
          <CardHeader eyebrow="Data contract" title="Fields in every quarterly load" />
          <table className="w-full text-left text-[12px]">
            <tbody className="divide-y divide-line">
              {CONTRACT.map(([f, m, u, v]) => (
                <tr key={f} className="align-top">
                  <td className="px-6 py-2 font-mono text-ink">{f}</td>
                  <td className="px-2 py-2 text-ink-soft">{m}</td>
                  <td className="px-2 py-2 text-ink-soft">{u}</td>
                  <td className="px-6 py-2 text-muted">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-6 py-3 text-[12px] text-muted">No person-level fields and no free text beyond &ldquo;Other&rdquo; names.</p>
        </Card>
      </div>
      {role === 'reviewer' && (
        <Card className="mt-8">
          <CardHeader eyebrow="Reviewers only" title="Planted stories and their results in the original data" />
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Team</th>
                <th className="px-3 py-3 font-semibold">Intervention</th>
                <th className="px-3 py-3 font-semibold">Result</th>
                <th className="px-3 py-3 font-semibold">Tier · confidence</th>
                <th className="px-6 py-3 font-semibold">Next step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {planted.map((r) => (
                <tr key={r.iv.id}>
                  <td className="px-6 py-3 font-semibold">{r.team.name}</td>
                  <td className="px-3 py-3 text-ink-soft">{r.typeLabel}</td>
                  <td className="px-3 py-3">
                    <VerdictBadge a={r.a} size="sm" />
                  </td>
                  <td className="px-3 py-3 text-ink-soft">
                    Tier {r.a.tier}
                    {r.a.confidence ? ` · ${r.a.confidence}` : ''}
                  </td>
                  <td className="px-6 py-3 text-ink-soft">{r.a.nextStep}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-6 py-3 text-[12px] text-muted">Every planted story reaches its intended result under {org.ruleVersion.toLowerCase()}. Test reports are attached to each release.</p>
        </Card>
      )}
    </Container>
  )
}
