import { Link } from 'react-router'
import { ChevronRight, Printer } from 'lucide-react'
import type { TeamBriefDto } from '../../types'
import { formatDate, resultLine } from '../../lib/format'
import { BRIEF_TEXT } from '../../../shared/briefing'
import { Button, Container, PageHeader, TextLink } from './primitives'
import { DiscussionQuestions, NextStepCard } from './verdict'

/**
 * One team's review brief (E1), the printable view of Interventions at ?team=<id>&view=review: built by the rules on the
 * server after the reviewer modes, in the order of Gallup's two review questions, each a section. No totals, shares or
 * comparisons; below the privacy minimum it shows states and dates only, as the server's note says. Print works here only.
 */
export function TeamBrief({ d }: { d: TeamBriefDto }) {
  const [completed, difference] = d.reviewQuestions
  return (
    <Container>
      <nav aria-label="Breadcrumb" className="no-print flex items-center gap-1.5 pt-8 text-sm text-muted">
        <Link to="/interventions" className="inline-flex min-h-6 items-center">
          Interventions
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        <span aria-current="page">{d.team.name} review brief</span>
      </nav>
      <PageHeader
        eyebrow="Interventions"
        title={`${d.team.name} review brief`}
        description="Built by the rules for one team’s review, in the order of the two review questions."
        actions={
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden /> Print
          </Button>
        }
      />
      {d.notes.length > 0 && (
        <ul className="mb-8 space-y-2">
          {d.notes.map((n) => (
            <li key={n} className="max-w-xl bg-surface p-4 text-sm text-ink-soft">
              {n}
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-10 pb-10">
        <section aria-labelledby="brief-completed">
          <h2 id="brief-completed" className="border-b border-ink pb-2 font-serif text-2xl">
            1. &ldquo;{completed}&rdquo;
          </h2>
          {d.completion.length ? (
            <ul className="divide-y divide-line">
              {d.completion.map((c) => (
                <li key={c.interventionId} className="py-4 text-sm leading-snug">
                  <Link to={`/interventions/${c.interventionId}`} className="break-words font-semibold">
                    {c.typeLabel} ({c.interventionId})
                  </Link>
                  <p className="mt-1 text-ink">{c.completion}</p>
                  {c.nextDue && <p className="mt-0.5 text-ink-soft">{BRIEF_TEXT.nextDue(formatDate(c.nextDue))}</p>}
                  {c.due.length > 0 && (
                    <>
                      <ul className="mt-1 text-ink-soft">
                        {c.due.map((r) => (
                          <li key={r.id}>
                            Due {formatDate(r.dueDate)}
                            {r.overdue && <span className="font-semibold text-caution"> · overdue</span>}
                          </li>
                        ))}
                      </ul>
                      <TextLink to={c.link} className="no-print mt-1">
                        Record check-ins
                      </TextLink>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-sm text-ink-soft">No active interventions on {d.team.name}.</p>
          )}
        </section>
        <section aria-labelledby="brief-difference">
          <h2 id="brief-difference" className="border-b border-ink pb-2 font-serif text-2xl">
            2. &ldquo;{difference}&rdquo;
          </h2>
          {d.results.length ? (
            <ul className="divide-y divide-line">
              {d.results.map((r) => (
                <li key={r.interventionId} className="space-y-4 py-6">
                  <div className="text-sm leading-snug">
                    <h3 className="font-serif text-xl font-semibold leading-snug">
                      <Link to={`/interventions/${r.interventionId}`} className="break-words">
                        {r.typeLabel} ({r.interventionId})
                      </Link>
                    </h3>
                    <p className="mt-1 text-ink">{resultLine(r)}</p>
                    {r.earliestVerdictDate && <p className="mt-0.5 text-ink-soft">Earliest verdict date: {formatDate(r.earliestVerdictDate)}</p>}
                    {r.finalVerdictDate && <p className="mt-0.5 text-ink-soft">Final verdict date: {formatDate(r.finalVerdictDate)}</p>}
                  </div>
                  <div className="max-w-2xl">
                    <NextStepCard
                      a={r}
                      action={
                        r.links.length > 0 && (
                          <div className="flex flex-wrap gap-x-6 gap-y-2">
                            {r.links.map((l) => (
                              <TextLink key={l.kind} to={l.to} state={l.state} className="text-balance">
                                {l.text}
                              </TextLink>
                            ))}
                          </div>
                        )
                      }
                    />
                  </div>
                  {r.discussion && (
                    <div className="max-w-2xl">
                      <DiscussionQuestions discussion={r.discussion} reviewQuestions={d.reviewQuestions} notice={d.gallupNotice} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-sm text-ink-soft">No interventions logged for {d.team.name} yet.</p>
          )}
        </section>
      </div>
    </Container>
  )
}
