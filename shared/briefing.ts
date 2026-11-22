// Rules-only Loopy's own sentences (F7, C1, A5, C2, C5, C6, N1, N3, E1, G1, G3, E4, P6, E2, E3): built by code from the engine's results, never by the
// model, and checked against the banned causal phrases in tests/unit/briefing.test.ts, since the content check reads only src/.
import type { AnswerDto, CheckInRowDto } from './api'
import { LOCK_DAYS, LOG_CAUTION_DAYS, LOG_LIMIT_DAYS, MAX_FUTURE_START_DAYS, namesAsIds } from './domain'

/** The agenda's order of due check-ins (C1, S4-2): overdue first, then by team name and due date; the server and Loopy share it. */
export const byAgendaDue = (a: CheckInRowDto, b: CheckInRowDto) =>
  Number(b.overdue) - Number(a.overdue) || a.intervention.teamName.localeCompare(b.intervention.teamName, 'en', { numeric: true }) || a.dueDate.localeCompare(b.dueDate) || a.id - b.id

/** Home's logging count (FR-13), as Loopy's agenda words it. */
export const loggingText = (logged: number, teams: number, survey: string) => `${logged} / ${teams} teams with an intervention logged since the ${survey} survey`

/** The newest quarter has no leadership summary of this HR business partner's yet (FR-12). */
export const summaryMissingText = (quarter: string) => `No leadership summary for ${quarter} yet.`

/** On a reopened answer whose result card no longer matches the rules' current result (A5), as the ended-mode notes say it (D177). */
export const RESULT_CHANGED_NOTE = 'The result has changed since this answer was given. Ask again for the current result.'

/** The bell's notice for HR business partners and managers after a quarter add (C2, F8); it names no result. */
export const briefingNotice = (quarter: string) => `Your ${quarter} briefing is ready in Loopy.`

/** The quarter briefing (C2): its heading, a heading for each kind of item, and an older link's line. */
export const BRIEFING_TEXT = {
  heading: (quarter: string) => `Since ${quarter} arrived`,
  final: 'Now final',
  reached: 'Reached the earliest verdict date',
  unknown: 'Completion became unknown',
  due: (quarter: string) => `Came due with ${quarter}`,
  /** G2: the app's reminders to a manager, in the briefing they ride in. */
  reminders: 'Reminders',
  none: 'Nothing new on your teams with this quarter.',
  replaced: 'A newer briefing replaced this one.',
}

/** The State of the Team season kickoff (C5), when the newest quarter is an annual survey: the rules, never a suggestion. */
export const KICKOFF_TEXT = {
  arrived: (survey: string) => `The ${survey} annual survey results are in.`,
  rule: `Logged more than ${LOG_CAUTION_DAYS} days after the start, a verdict's confidence is one level lower; more than ${LOG_LIMIT_DAYS} days after, no verdict is possible.`,
  logged: (logged: number, teams: number, survey: string) => `Teams logged since the ${survey} survey: ${logged} of ${teams} so far`,
  teamResults: (team: string) => `${team} results`,
  logFor: (team: string) => `Log intervention for ${team}`,
}

/** What closes at the next quarter add (C6): facts as of today only, never a predicted result. */
export const CLOSES_TEXT = {
  heading: (quarter: string, arrives: string) => `Before ${quarter} arrives (${arrives})`,
  checkIn: (entry: string, team: string, due: string) => `${entry} on ${team}, due ${due}: on time if recorded now, marked late if recorded after the add.`,
  ending: (entry: string, team: string, id: string, quarter: string) => `${entry} on ${team} (${id}): its fourth after quarter arrives with ${quarter}, so its check-ins end and it can no longer be stopped.`,
  undo: 'Answers recorded today can be undone until the add.',
  lock: `Entries logged in the last ${LOCK_DAYS} days: a corrected start date, focus item or outcome changes what is assessed only until the add.`,
  none: 'No prepared quarter is left to add.',
  /** HR business partners (S6b): two or more of a kind as one count with one link, never dozens of rows. */
  checkIns: (n: number) => `${n} check-ins due by today: on time if recorded now, marked late if recorded after the add.`,
  endings: (n: number, quarter: string) => `${n} entries whose fourth after quarter arrives with ${quarter}: their check-ins end and they can no longer be stopped.`,
}

/** The team review brief (E1): the rules' dates and the privacy minimum's limit, never a figure. */
export const BRIEF_TEXT = {
  nextDue: (date: string) => `Next check-in due ${date}; it can be recorded from 14 days before.`,
  privacy: (team: string) => `${team} is below the privacy minimum, so this brief shows states and dates only.`,
}

/**
 * The team review scene (P6) in Loopy: a rules-only card that sets the stage and links to the pages, never a focus item.
 * The review meeting (E2) is the brief's ordinary page view for recording and showing, then logging the team's actions.
 */
export const SCENE_TEXT = {
  starter: (team: string) => `Get ready for ${team}’s review`,
  intro: (team: string) => `Here is ${team}’s review set, built by the rules. The manager and team decide.`,
  discussion: (team: string) => `Open ${team}’s results with the discussion questions`,
  results: (team: string) => `Open ${team}’s results`,
  noActive: (team: string) => `${team} has no active intervention, so its results open without discussion questions.`,
  checkIns: (id: string) => `Open Check-ins for ${id}`,
  brief: (team: string) => `Open ${team}’s review brief`,
  meeting: (team: string) => `Start ${team}’s review meeting`,
}

/** P6: the scene's own requests, read whole with no model ("Get me ready for Mortgage Servicing’s team review", "Prepare Team C’s review"), a team by its name in `teams` or its id; any other wording goes to Ask. */
const SCENE_REQUEST = /^(?:please )?(?:get (?:me |us )?ready for|prepare(?: for)?) team ([a-z]{1,2})['’]s (?:team )?review$/i
export const sceneTeam = (text: string, teams: readonly { id: string; name: string }[]) => SCENE_REQUEST.exec(namesAsIds(text, teams, true).replace(/[?.!\s]+$/, '').replace(/\s+/g, ' ').trim())?.[1].toUpperCase() ?? null

/** The review meeting (E2): its steps, in the order of the two review questions, then the team's own actions. */
export const MEETING_TEXT = {
  title: (team: string) => `${team} review meeting`,
  intro: 'Record each check-in as the team answers, then look at the results together. The manager and team decide.',
  toResults: 'Continue to the second question',
  noOpen: 'No check-in is open to record now.',
  actions: '3. The team’s actions',
  actionsIntro: 'Choose the team’s focus item, then log each action the team commits to. Each one is saved on its own in the Log form, where every field can be checked.',
  log: (team: string) => `Log an action for ${team}`,
}

/**
 * E3: the evidence calendar on the Log form's preview, facts from the survey calendar only: never a suggested start date
 * and never a predicted result.
 */
export const PLAN_TEXT = {
  cutoff: (quarter: string, opens: string) => `${quarter}’s survey opens ${opens}; after quarters need a survey opening at least six weeks after the start. Use the date the team actually starts.`,
  pending: (quarter: string, arrives: string) => `The baseline includes ${quarter}, whose results arrive ${arrives}.`,
  // S11: Loopy's start-date comparison (plan_dates), each row conditional on the start, every date from the rules.
  ifStarts: (team: string, start: string) => `If ${team} starts ${start}`,
  verdicts: (earliest: string, final: string | null) => `Earliest verdict date: ${earliest}${final ? `; final verdict date: ${final}` : ''}.`,
  noVerdict: (reason: string | null) => (reason ? `No verdict date: ${reason}` : 'Verdict date: not yet known.'),
  firstCheckIn: (date: string, weeks: number) => `First check-in: ${date}, then every ${weeks} weeks (the Log form’s default).`,
  logLink: 'Open the Log form with these',
  // To the model only: why plan_dates gave no dates.
  chasing: 'Dates are planned from the date a team actually starts, never to make a result read better: decline, and offer the dates for the real start.',
  option: 'Say the menu option the team would start.',
  // The next question has none of these words, so the user says it all again; the model names no day it worked out.
  date: 'Each start must be one day the user wrote, such as next Monday: ask the user to repeat the whole request with the day they mean, and name no date yourself.',
  shown: 'Code shows these dates under your answer as a timeline. Name no date yourself.',
  range: `A start can be up to ${MAX_FUTURE_START_DAYS} days ahead, as on the Log form.`,
}

/** The decision view (G1): each summary recommendation's rule in PRD Section 7's words, and why nothing is grouped under a reviewer mode. */
export const PORTFOLIO_TEXT = {
  reasons: {
    'Consider expanding': 'Verdicts qualifying for expansion outnumber those with no meaningful change, and none is a High- or Moderate-confidence decline.',
    'Review or retire': 'It has High- or Moderate-confidence verdicts, and all show no meaningful change or decline.',
    'Keep testing': 'Its verdicts meet neither the rule to consider expanding nor the rule to review or retire.',
  } as Record<string, string>,
  paused: 'Reviewers have paused verdicts, so results are not grouped by next step for now.',
  limited: 'Reviewers have limited answers to descriptions, so results are not grouped by next step for now.',
}

/** Earlier results (E4): what moved between an entry's result before a quarter arrived and its result now, and when each stood. */
export const MOVED_TEXT = {
  heading: (quarter: string) => `What moved when ${quarter} results arrived`,
  state: (from: string, to: string) => `${from} to ${to}`,
  tier: (from: number, to: number) => `Tier ${from} to Tier ${to}`,
  confidence: (from: string, to: string) => `Confidence ${from} to ${to}`,
  final: 'Now final',
  flagGone: (flag: string) => `Flag no longer shown: ${flag}`,
  flagNew: (flag: string) => `New flag: ${flag}`,
  stood: (until: string, quarter: string) => `Shown until ${until}, when ${quarter} results arrived; replaced by the latest result.`,
}

/** Menu's confirmation sentence for categorizing an "Other" entry (D51), with D27's variant for entries logged during use; G3's card says it word for word. */
export const categorizeText = (name: string, category: string, loggedDuringUse: boolean) =>
  loggedDuringUse
    ? `${name} is categorized as ${category} and keeps its own name, focus item and intended outcome. Entries logged during use stay out of the playbook.`
    : `${name} joins the playbook as ${category} and keeps its own name, focus item and intended outcome.`

/** N1: a typed check-in whose entry has no check-in open to record now. */
export const noCheckInText = (entry: string, team: string) => `No check-in of ${entry} on ${team} can be recorded now.`

/** N3 (a): a starter that names one due check-in, worded so the fixed rules read it (server/agent/readRequest.ts). */
export const checkInStarter = (entry: string, team: string) => `Record the check-in for ${entry} on ${team}`

/**
 * N3 (b): the follow-ups under an answer, from the live starters (overdue check-ins, Home's order): only for a team the
 * answer's cards or trend show, never for an entry with a card there (A1's rows are on it), and none after a decline or a
 * clarifying question. Built when shown, never stored.
 */
export function followUps(starters: string[], answer: Pick<AnswerDto, 'answerType' | 'verdicts' | 'trend'>) {
  if (answer.answerType === 'decline' || answer.answerType === 'clarify') return []
  const cards = answer.verdicts ?? []
  const teams = [...cards.map((v) => v.teamName), ...(answer.trend ? [answer.trend.teamName] : [])]
  const onCards = new Set(cards.map((v) => checkInStarter(v.typeLabel, v.teamName)))
  return starters.filter((s) => !onCards.has(s) && teams.some((t) => s.endsWith(` on ${t}`)))
}

/** N3 (a): what the role may do through Loopy, from the registry the server enforces. */
export const capabilityText = (actions: string[]) =>
  `For your teams I can ${actions.length > 1 ? `${actions.slice(0, -1).join(', ')} and ${actions.at(-1)}` : (actions[0] ?? 'answer questions')}${actions.length ? ', and I answer questions about results' : ' about results'}. Fixed rules produce every number and verdict. Nothing changes until you confirm.`

/** N3 (a): the few whole sentences that show the role's list on screen, with no model call and nothing stored. */
const CAPABILITY_QUESTIONS = new Set(['what can you do', 'what can loopy do', 'what can you do for me', 'what can you help with', 'how can you help', 'how can you help me'])
export const isCapabilityQuestion = (text: string) => CAPABILITY_QUESTIONS.has(text.toLowerCase().replace(/[?.!\s]+$/, '').replace(/\s+/g, ' ').trim())
