// Scripted conversation for the Ask screen, built from the PRD's journeys (S2, S3)
// and acceptance scenarios. Answers are assembled from lib/api.ts at render time,
// so every number matches the rest of the demo.
import type { OutcomeId, Role } from '../types'

export type AskAnswer =
  | { kind: 'verdict'; interventionId: string; chart: 'outcome' | 'focus'; withPlaybook?: boolean }
  | { kind: 'status'; interventionIds: string[] }
  | { kind: 'completion'; interventionId: string }
  | { kind: 'playbook'; outcome: OutcomeId }
  | { kind: 'focus-choice'; teamId: string }
  | { kind: 'decline'; reason: string; alternative: string; altLink: string; altLabel: string }
  | { kind: 'summary' }

export interface AskScriptItem {
  id: string
  question: string
  restatement: string
  answerType: 'Verdict' | 'Completion status' | 'Trend' | 'Playbook' | 'Leadership summary' | 'General' | 'Decline'
  roles: Role[]
  answer: AskAnswer
}

export const ASK_SCRIPT: AskScriptItem[] = [
  {
    id: 'c-turnover',
    question: 'Did weekly one-on-ones reduce turnover on Team C, or did the result reflect a broader trend?',
    restatement: 'Whether voluntary turnover and Q05 on Team C changed after weekly one-on-ones started, compared with similar teams.',
    answerType: 'Verdict',
    roles: ['hrbp', 'manager'],
    answer: { kind: 'verdict', interventionId: 'IL-1042', chart: 'outcome' },
  },
  {
    id: 'f-recognition',
    question: 'Is the recognition routine on Team F working, and what has worked for similar teams?',
    restatement: 'The verdict for the recognition routine on Team F, plus playbook results for customer service teams.',
    answerType: 'Verdict',
    roles: ['hrbp'],
    answer: { kind: 'verdict', interventionId: 'IL-1043', chart: 'outcome', withPlaybook: true },
  },
  {
    id: 'h-absenteeism',
    question: 'Absenteeism fell on Team H after the work-schedule redesign. Did the redesign do that?',
    restatement: 'Whether absenteeism and Q02 on Team H changed more than at similar teams after the work-schedule redesign.',
    answerType: 'Verdict',
    roles: ['hrbp'],
    answer: { kind: 'verdict', interventionId: 'IL-1044', chart: 'outcome' },
  },
  {
    id: 'k-m-status',
    question: 'How are Teams K and M doing since their action plans?',
    restatement: 'The current result for the interventions on Team K (weekly one-on-ones) and Team M (coaching).',
    answerType: 'Verdict',
    roles: ['hrbp'],
    answer: { kind: 'status', interventionIds: ['IL-1051', 'IL-1077'] },
  },
  {
    id: 'g-completion',
    question: 'Did we complete the recognition routine on Team G?',
    restatement: 'The completion status of the recognition routine on Team G, from its check-ins.',
    answerType: 'Completion status',
    roles: ['hrbp', 'manager'],
    answer: { kind: 'completion', interventionId: 'IL-1050' },
  },
  {
    id: 'absenteeism-playbook',
    question: 'What has worked for similar teams to reduce absenteeism?',
    restatement: 'Playbook results for interventions aimed at lower absenteeism, by function.',
    answerType: 'Playbook',
    roles: ['hrbp', 'manager'],
    answer: { kind: 'playbook', outcome: 'absenteeism' },
  },
  {
    id: 'focus-choice',
    question: 'Which survey item should Team C focus on next?',
    restatement: 'Which item Team C should choose as its next focus item.',
    answerType: 'General',
    roles: ['hrbp', 'manager'],
    answer: { kind: 'focus-choice', teamId: 'C' },
  },
  {
    id: 'decline-rank',
    question: 'Which of my managers is getting the worst results?',
    restatement: 'A ranking of managers by their teams’ results.',
    answerType: 'Decline',
    roles: ['hrbp', 'manager'],
    answer: {
      kind: 'decline',
      reason: 'ImpactLoop does not rank or evaluate managers, and its information never feeds ratings, rankings, or pay. A “no meaningful change” or “decline” verdict is learning about the intervention, not about the manager.',
      alternative: 'Ask about a specific intervention, or open the dashboard, which lists teams alphabetically with their interventions and follow-through.',
      altLink: '/',
      altLabel: 'Open the intervention dashboard',
    },
  },
  {
    id: 'summary',
    question: 'Summarize last quarter’s intervention results for the steering committee.',
    restatement: `A one-page leadership summary of Q3 2026 intervention results for your units.`,
    answerType: 'Leadership summary',
    roles: ['hrbp'],
    answer: { kind: 'summary' },
  },
]
