// Response shapes of the JSON API, shared by the server and the front end.
import type { dashboard, leaderDashboard, PlaybookCell, SummaryFacts, teamResults } from '../server/analysis/reports'
import type { ActionKindId, CancelReason } from './actions'
import type { AiPauseReason } from './ai'
import type { CheckInResponse, Confidence, FunctionName, ItemId, OutcomeDef, Role, Tier, VerdictLabel } from './domain'
import type { NextStepLink } from './links'
import type { Device, FirstRunStep, WorkRole } from './metrics'
import type { Assessment, CheckInDto, InterventionChart, InterventionSummary, SessionUser, TeamSummary, TrendPoint } from './types'

export type { PlaybookCell, SummaryFacts }

export interface MetaDto {
  workspace: string
  currentDate: string
  loadedThrough: { id: string; label: string }
  ruleVersion: string
  dataRevision: number
  syntheticNotice: string
  gallupNotice: string
  reviewQuestions: string[]
  /** FR-24's reviewer modes, and I5's pause of Loopy's actions (Q12b). */
  modes: { pauseVerdicts: boolean; limitToDescriptions: boolean; pauseActions: boolean }
  items: { id: ItemId; name: string; level: string; foundation: boolean; wording: string }[]
  outcomes: OutcomeDef[]
  menu: { id: number; type: string; description: string; definitionOfDone: string; focusItem: ItemId; outcome: string; status: string }[]
  quarters: { id: string; label: string; short: string }[]
  units: { id: string; name: string }[]
  teams: { id: string; name: string; unitId: string; function: FunctionName }[]
}

export interface MeDto {
  user: SessionUser
}

/** Assessments may carry a reviewer-mode flag when verdicts are paused. */
export type ShownAssessment = Assessment & { paused?: boolean }
export type ShownIntervention = Omit<InterventionSummary, 'assessment'> & { assessment: ShownAssessment }

/** Home's "Start here" example (R-08): an intervention in the user's scope and the question Ask opens with. */
export interface StartHereDto {
  interventionId: string
  teamName: string
  typeLabel: string
  question: string
}

export type TeamDashboardDto = { kind: 'teams' } & Omit<ReturnType<typeof dashboard>, 'recent'> & { recent: ShownIntervention[]; startHere: StartHereDto | null }
export type UnitDashboardDto = { kind: 'units' } & ReturnType<typeof leaderDashboard>
export type DashboardDto = TeamDashboardDto | UnitDashboardDto

export interface TeamsDto {
  latestQuarter: string
  teams: { team: TeamSummary; engagement: number | null; responseRate: number | null; interventions: number; latest: string | null }[]
}

export type TeamResultsDto = Omit<ReturnType<typeof teamResults>, 'interventions'> & { interventions: ShownIntervention[] }

export interface InterventionsDto {
  interventions: ShownIntervention[]
}

export interface DiscussionDto {
  item: { id: string; name: string; wording: string }
  paragraphs: string[]
  reviewQuestions?: string[]
  notice?: string
}

export interface InterventionDetailDto {
  intervention: ShownIntervention
  team: { id: string; name: string; function: FunctionName; unitName: string; suppressed: boolean }
  charts: InterventionChart[]
  checkIns: Omit<CheckInDto, 'quarter'>[]
  history: { at: string; kind: string; field: string; from: string | null; to: string | null; affectsAssessment: boolean }[]
  discussion: DiscussionDto | null
  /** E4: the results this entry showed before each quarter add, newest first; none for a team below the privacy minimum. */
  earlierResults: EarlierResultDto[]
  /** H4: while its stop can be undone here, what an undo brings back, as Loopy's card says it; null otherwise. */
  stopUndo: string | null
}

/**
 * E4: a result kept as history, replaced by the latest one when `quarterLabel`'s results arrived on `until`; dated by
 * when it stood, never "as of" a quarter, and under the reviewer modes as the live result is.
 */
export interface EarlierResultDto {
  quarterId: string
  quarterLabel: string
  until: string
  stateLabel: string
  label: VerdictLabel | null
  tier: Tier
  confidence: Confidence | null
  /** Section 7's caution flags it carried, by name. */
  flags: string[]
  completion: string
  isFinal: boolean
}

export interface CheckInRowDto {
  id: number
  number: number
  dueDate: string
  recordedDate: string | null
  response: string | null
  late: boolean
  /** Whether an answer recorded today would be marked late (F6). The rule is server-only, so a row says so before saving. */
  lateIfNow: boolean
  overdue: boolean
  intervention: { id: string; typeLabel: string; teamId: string; teamName: string; status: string }
}

export interface CheckInsDto {
  currentDate: string
  reviewQuestions: string[]
  /** Q15b: Loopy shows this role the answer buttons; otherwise a link to the Check-ins page. */
  answerInLoopy: boolean
  due: CheckInRowDto[]
  /** The newest 40 check-ins recorded on the user's teams, newest first. */
  history: CheckInRowDto[]
  /** How many check-ins are recorded on the user's teams in all, so the history can say how many it leaves out (log-2). */
  historyTotal: number
}

export interface PlaybookDto {
  outcome: string
  paused: boolean
  cells: PlaybookCell[]
  menu: { type: string; description: string; focusItem: string; outcome: string; status: string }[]
  withdrawals: { id?: number; type: string; function: string; reason?: string }[]
}

export interface LibraryDto {
  entries: { id: string; category: string; title: string; body: string; source: string }[]
  items: { id: ItemId; name: string; level: string; foundation: boolean; wording: string; discussion: string[] }[]
  menu: { id: number; type: string; description: string; definitionOfDone: string; focusItem: string; outcome: string }[]
  reviewQuestions: string[]
  gallupNotice: string
  gallupSource: string
}

export interface MenuDto {
  menu: { id: number; type: string; description: string; definitionOfDone: string; focusItem: ItemId; outcome: string; status: string }[]
  uncategorized: { id: string; otherName: string | null; teamId: string; teamName: string; startDate: string; focusItem: string; outcome: string; loggedDuringUse: boolean }[]
}

export interface NotificationsDto {
  notifications: { id: number; kind: string; text: string; link: string | null; createdAt: string; readAt: string | null }[]
  unread: number
}

export type Wording = { intro: string; results: string; caveats: string; closing: string }

export interface SummaryDto {
  id: number
  quarterId: string
  quarterLabel: string
  units: string[]
  status: 'Draft' | 'Approved'
  facts: SummaryFacts
  wording: Wording
  approvedAt: string | null
  approvedBy: string | null
  createdAt: string
  updatedAt: string
}

export interface SummariesDto {
  /** Empty while reviewers pause verdicts (govern-1). */
  summaries: SummaryDto[]
  quarters: { id: string; label: string }[]
  /** Reviewers have paused verdicts: summaries are held back, and opening, editing, approving or downloading one answers 409 (FR-24, govern-1). */
  paused: boolean
}

export interface AnswerVerdict {
  interventionId: string
  teamId: string
  teamName: string
  typeLabel: string
  status: string
  assessment: ShownAssessment
  charts: InterventionChart[]
  discussion: DiscussionDto | null
}

export interface AnswerDto {
  id: number
  conversationId: string
  question: string
  answerType: 'verdict' | 'completion' | 'trend' | 'playbook' | 'summary' | 'general' | 'decline' | 'clarify'
  restatement: string
  explanation: string | null
  explanationSource: 'ai' | 'rule-based' | 'reviewer'
  verdicts: AnswerVerdict[]
  trend: { teamId: string; teamName: string; measure: string; measureName: string; granularity: 'quarter' | 'week'; suppressed: boolean; points: TrendPoint[] } | null
  playbook: { outcome: string; cells: PlaybookCell[]; minimumTeams: number } | null
  summary: { facts: SummaryFacts; approvedId: number | null } | null
  library: { id: string; title: string; body: string; source: string }[]
  decline: { reason: string; alternative: string } | null
  clarifyingQuestion: string | null
  notes: string[]
  checkStatus: 'passed' | 'rewritten' | 'rule-based-only' | 'withheld'
  model: string
  synthetic: boolean
  fromCache: boolean
  latencyMs: number
  retracted?: boolean
  /** The asker's own rating and flag, on an answer reopened from the conversation history (FR-22). */
  rating?: 'helpful' | 'not-helpful' | null
  flagged?: boolean
  /** A flagged answer's review, once a reviewer has made it: the outcome and the reviewer's note to the asker (FR-22). */
  review?: { status: ReviewOutcome; note: string | null } | null
  /** The change this answer offers as a card (F2). Absent on every answer stored before cards existed. */
  proposal?: AnswerProposal | null
  /** G1: an HR business partner asked which results to expand or discontinue; the rules' decision view shows, read live. */
  portfolio?: boolean
  /**
   * On a reopened answer only: the intervention ids of its result cards whose rules-based result has changed since
   * (A5), worked out as it reopens. Absent when none has; the note is RESULT_CHANGED_NOTE (shared/briefing.ts).
   */
  resultChanged?: string[]
  /** P2: the record on the asker's screen that the question was read about, resolved by code from the page's address. */
  page?: { kind: 'intervention' | 'team'; id: string; teamId: string }
  /** P3: filtered views built by code (shared/links.ts) from the answer's fields and tool arguments, never the model's words. */
  links?: AnswerLink[]
  /** A4: a clarifying question's choices, built and ordered by code; a tap sends the id as a pick, never as typed text. */
  options?: AnswerOption[]
  /** P1: the entry's own Stop or Correct panel, one tap away; Loopy itself stops and corrects nothing. */
  handoff?: AnswerHandoff
  /** P6 (phase 2): one team's review set, from open_scene, read live from E1's brief as the scene's starter reads it. */
  scene?: { teamId: string }
  /** A3 (model path): one entry's open check-ins; on the reply that placed them only, one card per row placed (never stored). */
  checkIns?: { interventionId: string; teamId: string; ids: number[]; placed?: { row: CheckInRowDto; action: PendingActionDto }[] }
  /** E3: the rules' dates for planned starts, from plan_dates, each line built by code. */
  timeline?: AnswerTimeline
  /**
   * Q3a, A3: a request to log, or to catch up on check-ins, typed as a question: its reply offers Loopy's logging mode and
   * the page, and no rating, as it answers nothing (X7).
   */
  mode?: 'log' | 'checkins'
}

/** E3: one row per team and start ("If Deposit Account Services starts Monday, November 2, 2026"), and the Log form with the plan (D48). */
export interface AnswerTimeline {
  rows: { teamId: string; title: string; lines: string[] }[]
  form: string
  formState: LogFormState
}

/** P3: `of` is "Showing <cards> of <of>", counted with the Interventions page's own filters. */
export interface AnswerLink {
  /** 'rollout' (G6): one save's entries for several teams on Interventions, with `line` saying which save, built by code. */
  kind: 'interventions' | 'team' | 'playbook' | 'rollout'
  text: string
  to: string
  of?: number
  line?: string
}

export interface AnswerOption {
  id: string
  teamId: string
  label: string
}

/** P1's router state for the entry's panel: the date Loopy read from the asker's words, used once (F9, F15). */
export interface PanelState {
  date?: string
}

export interface AnswerHandoff {
  /** The entry and its team: none for a leadership summary's (G4). */
  interventionId?: string
  teamId?: string
  /** An entry's Stop or Correct panel (P1); the asker's draft leadership summary (G4); Menu's Add an option with a waiting entry's fields (G7); an entry's check-ins for an HR business partner (A3, Q15b). */
  panel: 'stop' | 'correct' | 'summary' | 'menu' | 'checkins'
  /** Record check-ins first (when a stop would leave some overdue), then the panel itself, with its date in router state. */
  links: { text: string; to: string; state?: PanelState | { summary: number } | MenuOptionState }[]
}

/** G7: Menu's Add an option opened with a waiting "Other" entry's name, focus item and intended outcome, in router state (UX-23). */
export interface MenuOptionState {
  option: { name: string; focusItem: string; outcome: string }
}

/** POST /api/ask with Accept: application/x-ndjson: progress lines, then done or error (S3). No model text is ever sent early. */
export type AskProgress = { type: 'step'; label: string } | ({ type: 'card' } & Pick<AnswerDto, 'answerType' | 'verdicts' | 'trend' | 'playbook' | 'summary'>)
export type AskStreamEvent = AskProgress | { type: 'done'; answer: AnswerDto } | { type: 'error'; status: number; error: string; code: string }

/** A card stored with its answer; only its id can act, and Confirm looks the row up by owner on the server. */
export interface AnswerProposal {
  actionId: string
  kind: string
  /** Team ids the change touches: a reopened turn shows only to a role that still covers all of them (visibleTurn). */
  targetTeams: string[]
  preview: ActionPreview
  /** How the card ended, sent only with a reopened conversation: such a card is inert (F18) and shows this instead of buttons. */
  outcome?: { status: ActionStatus; message: string | null }
}

/** What a reviewer decided about an answer (FR-23). */
export type ReviewOutcome = 'Confirmed' | 'Corrected' | 'Retracted'

/** A conversation reopened in Ask: the turns the asker's active role may see, oldest first (FR-19, PRD Section 4). */
export interface AskHistoryDto {
  conversationId: string
  turns: AnswerDto[]
  /** Turns left out because the active role, or its current teams and units, cannot see them. */
  hidden: number
}

/** The asker's earlier conversations, newest first: up to 20, each titled by the first question the active role may see. */
export interface ConversationsDto {
  conversations: { id: string; title: string; questions: number }[]
}

/** DELETE /api/ask/conversations/:id (D171): how many of the asker's turns left their conversations and Loopy's context. */
export interface DeletedConversationDto {
  conversationId: string
  deleted: number
}

/** POST /api/interventions/preview: the plan's quarters and verdict date (FR-02), and what the rules will flag (F13). */
export interface PreviewDto {
  reason: string | null
  baseline: string[]
  skipped: string[]
  firstAfter: string | null
  earliestVerdictDate: string | null
  finalVerdictDate: string | null
  currentDate: string
  /** A running entry the save would refuse as the same plan (H1), then the flags every chosen team shares, or, with no team chosen, those that need none. */
  warnings: string[]
  /** Each chosen team in the scope, by name, with its own date and the flags the others do not share. */
  teams: { teamId: string; teamName: string; earliestVerdictDate: string | null; reason: string | null; warnings: string[] }[]
  /** E3: the evidence calendar as facts for a start not yet past (shared/briefing.ts PLAN_TEXT): a baseline quarter still to arrive, then the first after quarter's survey date and the six-week rule. */
  calendar: string[]
}

/** GET /api/ask/agenda (C1, F7): what needs the asker, built by rules from Home's own rule and the live check-ins. */
export interface AgendaDto {
  /** Home's "Needs attention" items, in Home's words and order: by reason, then team name. */
  attention: TeamDashboardDto['notices']
  reviewQuestions: string[]
  answerInLoopy: boolean
  /** Due check-in rows, overdue first, then by team name and due date. */
  due: CheckInRowDto[]
  /** HR business partners: Home's logging count, with its link. */
  logging: { text: string; link: string } | null
  /** HR business partners: the newest quarter has no leadership summary of theirs yet, unless reviewers pause verdicts. */
  summary: { text: string; link: string } | null
  /** What the next quarter add closes (C6). */
  closes: ClosesDto
}

/**
 * C6: what the asker can still do today and loses when the next prepared quarter is added, as of today; `next` is null
 * when no prepared quarter is left. Items by date, then team name: due check-ins on time only until the add, then entries
 * whose fourth after quarter arrives with it. Notes: answers recorded today (undoable until the add) and entries whose
 * corrections count only until the add (LOCK_DAYS).
 */
export interface ClosesDto {
  next: { id: string; label: string; arrives: string } | null
  items: { date: string; text: string; link: string }[]
  notes: string[]
}

/** One result the newest quarter moved on the asker's teams (C2), after the reviewer modes, with its next step's links (A2). */
export interface BriefingResult {
  /** final: its fourth after quarter arrived; reached: its earliest verdict date came; unknown: this quarter's missing check-in left completion unknown. */
  why: 'final' | 'reached' | 'unknown'
  interventionId: string
  typeLabel: string
  teamId: string
  teamName: string
  stateLabel: string
  label: VerdictLabel | null
  tier: Tier
  confidence: Confidence | null
  nextStep: string
  links: NextStepLink[]
}

/** C5: links and the rules' sentences when the newest quarter is an annual survey; a count for HR business partners, never a list of teams. */
export interface KickoffDto {
  text: string
  /** Team results (each of a manager's teams, or the Team results page) and the Playbook. */
  links: { text: string; to: string }[]
  rule: string
  logged: string
  /** A manager's Log links, each with only its team; HR business partners get the intervention dashboard. */
  logLinks: { text: string; to: string }[]
}

/**
 * GET /api/ask/briefing?quarter= (C2, C5, G5, F7): what the newest quarter brought for the asker's teams, built by rules
 * from the engine with no model call: results by kind in team-name order, check-ins that came due with it, a missing
 * summary to request (HR business partners), and the season kickoff. An older loaded quarter is `replaced`, with nothing listed.
 */
export interface BriefingDto {
  quarterId: string
  label: string
  replaced: boolean
  results: BriefingResult[]
  due: CheckInRowDto[]
  reviewQuestions: string[]
  answerInLoopy: boolean
  /** G5: a tap posts `request` to POST /api/ask/actions, making a card that only Confirm runs. */
  summary: { text: string; link: string; request: { kind: 'summary.request'; input: { quarterId: string } } } | null
  kickoff: KickoffDto | null
  /** E4: what moved between each entry's result just before the quarter arrived and its result now, in team-name order. */
  moved: MovedDto[]
  /**
   * G2, a manager's only: the app's reminders, in the same words for every team, each with its link: an intervention with
   * overdue check-ins (Check-ins at its rows), and a full quarter after an annual survey's results, a team with nothing
   * logged since it (the Log form with that team), never naming a type or a focus item.
   */
  reminders: { text: string; link: { text: string; to: string } }[]
}

/** E4: one entry whose result moved when the quarter arrived, each change one code-built sentence (shared/briefing.ts MOVED_TEXT). */
export interface MovedDto {
  interventionId: string
  typeLabel: string
  teamId: string
  teamName: string
  changes: string[]
}

/** One result in a rules-only card (E1, G1), after the reviewer modes, with its next step's reason and links (A2). */
export interface RulesResult {
  interventionId: string
  typeLabel: string
  teamId: string
  teamName: string
  stateLabel: string
  label: VerdictLabel | null
  tier: Tier
  confidence: Confidence | null
  nextStep: string
  nextStepReason: string
  links: NextStepLink[]
}

/**
 * GET /api/ask/team-brief/:teamId (E1, F7): one team's review brief in the order of Gallup's two review questions, built
 * by rules: each active entry's completion and the check-ins open to record now, then each result through the pause, as
 * on the entry's page, with its next step and FR-14's discussion paragraphs. No totals, shares or comparisons; a team below the privacy
 * minimum shows states and dates only.
 */
export interface TeamBriefDto {
  team: { id: string; name: string; suppressed: boolean }
  /** The two review questions, word for word: the headings of `completion` and `results`. */
  reviewQuestions: string[]
  answerInLoopy: boolean
  completion: { interventionId: string; typeLabel: string; completion: string; nextDue: string | null; due: CheckInRowDto[]; link: string }[]
  results: (RulesResult & { earliestVerdictDate: string | null; finalVerdictDate: string | null; discussion: { item: { id: string; name: string; wording: string }; paragraphs: string[] } | null })[]
  gallupNotice: string
  notes: string[]
  /** The printable page view of the same brief (E1). */
  link: string
}

/**
 * GET /api/ask/portfolio (G1, F7), HR business partners only: each type as leadership summaries put it, then the in-scope
 * results under each next step in Section 7's table order, teams by name inside each. Nothing while a reviewer mode is on.
 */
export interface PortfolioDto {
  paused: boolean
  note: string | null
  types: { type: string; recommendation: string; reason: string }[]
  groups: { nextStep: string; results: RulesResult[] }[]
}

/** GET /api/ask/capabilities (N3 a): the active role's Loopy actions from the registry the server enforces, and starters the fixed rules read. */
export interface CapabilitiesDto {
  actions: string[]
  starters: string[]
  /** I5: reviewers paused Loopy's actions, so `actions` and `starters` are empty and Loopy's opening line says so. */
  paused: boolean
}

/** Whether the AI is paused, and why, as far as the server knows without calling the model (B17); nothing else. */
export interface AiStatusDto {
  paused: boolean
  reason: AiPauseReason | null
}

export interface ReviewItemDto {
  id: number
  reason: string
  status: 'Open' | 'Confirmed' | 'Corrected' | 'Retracted'
  receivedAt: string
  dueBy: string
  reviewNote: string | null
  reviewedAt: string | null
  query: {
    id: number
    question: string
    askerRole: Role
    answerType: string
    checkStatus: string
    checkNotes: string[]
    explanation: string | null
    restatement: string | null
    verdicts: { interventionId: string; teamName: string; typeLabel: string; stateLabel: string; tier: number; confidence: string | null }[]
    flagReason: string | null
    /** The card a model's proposal made on this turn (F3), and how it ended: its status as the asker's Ask shows it. */
    proposal?: { title: string; status: ActionStatus } | null
    /** P2: the record on the asker's screen the question was read about, in words (an IL id or a team). */
    viewing?: string | null
    model: string | null
    retracted: boolean
  }
}

export interface RiskDto {
  id: string
  description: string
  harmed: string
  likelihood: 'Low' | 'Medium' | 'High'
  harm: 'Low' | 'Medium' | 'High'
  signal: string
  correction: string
  owner: string
  lastTest: string
  status: string
  reviewDate: string
}

export interface AdminUsersDto {
  users: { id: number; name: string; email: string; role: Role; roleLabel: string; allRoles: boolean; active: boolean; unitIds: string[]; teamIds: string[]; lastLoginAt: string | null }[]
  units: { id: string; name: string }[]
  teams: { id: string; name: string; unitId: string }[]
}

export interface LoadCheck {
  check: string
  passed: boolean
  errors: string[]
}

export interface AdminDataDto {
  currentDate: string
  loadedThrough: string
  quarters: { id: string; label: string }[]
  next: { id: string; label: string; arrives: string; prepared: boolean } | null
  loads: { id: number; quarterId: string | null; action: string; status: string; checks: LoadCheck[]; errors: string | null; createdAt: string }[]
  counts: { teams: number; weeks: number; interventions: number; users: number }
  /** Estimated AI spending this calendar month (PRD Section 11); limitUsd is null when no monthly limit is set (D195). */
  ai: { month: string; spentUsd: number; calls: number; limitUsd: number | null; paused: boolean } | null
}

export interface DataGuideDto {
  truth: {
    organization: string
    generated_with: { seed: number; rules: string; current_date: string; history: string }
    vocabulary: Record<string, string>
    starting_levels: Record<string, number>
    company_wide_events: { date: string; event: string; effect: string }[]
    totals: Record<string, number>
    false_start_test: { groups: { group: string; assessed: number; improvements: number; rate: number; passed: boolean }[]; passed: boolean }
    decisions: {
      decision: string
      team: string
      unit: string
      intervention: string
      focus_item: string
      intended_outcome: string
      start_date: string
      kind: string
      story: string
      question: string
      expected_verdict: string
      expected_tier: number
      expected_confidence: string | null
      expected_next_step: string
      metrics: { metric: string; metric_name: string; approximate_size: number | null; likely_range: [number, number] | null; normal_variation: number | null; size_to_variation_ratio: number | null }[]
    }[]
    after_two_quarters: { decision: string; team: string; expected_verdict: string; expected_tier: number; expected_confidence: string }[]
    expected_after_each_added_quarter: { quarter_added: string; current_date: string; verdict_counts: Record<string, number>; planted: { decision: string; team: string; result: string; next_step: string }[] }[]
    limitations: string[]
  }
  contract: Record<string, { file: string; description: string; columns: { name: string; type: string; required: boolean; description: string; unit?: string; allowed?: string[]; min?: number; max?: number }[] }>
  reports: { id: number; kind: string; passed: boolean; createdAt: string; summary: Record<string, unknown> }[]
}

/**
 * A change Loopy offered and what became of it (contract section A). Expired, the two-minute unknown and reset (a change
 * saved before the last Reset demo data, which took it away) are derived on read.
 */
export type ActionStatus = 'pending' | 'running' | 'done' | 'failed' | 'unknown' | 'cancelled' | 'expired' | 'undoing' | 'undone' | 'reset'
export interface ActionPreview {
  title: string
  /** The question the card asks, which names its group (F18). */
  question: string
  /** The page where the same change can be made by hand, or null where no form exists (Q4a). */
  form: string | null
  /** The Log form's fields kept out of `form`'s address, for its router state (F9, UX-23): a log card's start, owner, interval and "Other" name; Menu's Add an option's (G7). */
  formState?: LogFormState & Partial<MenuOptionState>
  /** `source`: where a field on a card made from the asker's words came from, set by code (I3). `entry`: the entry a team's row says it already runs (B5). */
  rows: { label: string; before: string | null; after: string | null; source?: FieldSource; entry?: string }[]
  notes: string[]
  /** G4: the leadership summary a wording card changes, which Loopy sets beside the approved one before it. */
  summary?: number
  /** G4: a summary card's units, so it shows only to a role that requests summaries and still covers them (visibleTurn). */
  units?: string[]
}
/**
 * Where a card's field came from (I3): the asker's words, the AI fill's reading of them, the menu option's default, the
 * form's default, the asker's pick of a date, a team set they named (F14), or the rules (a verdict date or a duplicate).
 */
export type FieldSource = 'text' | 'reading' | 'menu' | 'default' | 'pick' | 'set' | 'rules'
export interface LogFormState {
  startDate?: string
  owner?: string
  checkInWeeks?: number
  name?: string
}

/**
 * POST /api/ask/log-request (B1, F15, N1, B2): a sentence is read by fixed rules (`readBy` 'rules', no model call) or,
 * when they cannot read all of it, by the no-store fill (FR-02), and comes back as a card, one card or refusal per
 * intervention when it names several (`cards`, each saved on its own), a pick between the readings of an unclear start
 * date, or a refusal (4xx: the service's `error`, `code` and `interventionId`, plus `form`, `formState` and `note`).
 * Sending `{pick, startDate}` with one of the choices makes the cards. The fill's own failures answer as POST
 * /api/interventions/parse does. The sentence itself is never stored; `datePhrase`, the words the start date was read
 * from (I3), comes only in this reply, never in a stored card.
 */
export type LogRequestDto =
  | { kind: 'card'; action: PendingActionDto; note: string; readBy: LogReadBy; datePhrase?: string }
  | { kind: 'cards'; items: LogRequestItem[]; note: string; readBy: LogReadBy; datePhrase?: string }
  | { kind: 'clarify'; question: string; choices: { startDate: string; label: string }[]; pick: string; note: string; readBy: LogReadBy }
  /**
   * N1: a check-in typed plainly opens only that check-in's row (`row`, with FR-03's questions and three equal answers),
   * or says why none can be recorded now (`text`); nothing is recorded until a tapped answer's card is confirmed. Q15b:
   * `answerInLoopy` false gives the Check-ins `link` instead of the answers.
   */
  | { kind: 'checkin'; readBy: 'rules'; row: CheckInRowDto | null; text: string | null; reviewQuestions: string[]; answerInLoopy: boolean; link: string; note: string }
  /**
   * A3: a catch-up sentence placed by code on one entry's open check-ins (`ids`, by due date): a card of its own for each
   * one the words gave an answer (`placed`), which only that card's Confirm records; the rest stay blank with FR-03's three
   * answers. `text` says what was placed, or what to choose. A manager's only (Q15b).
   */
  | { kind: 'checkins'; readBy: 'rules'; ids: number[]; placed: { row: CheckInRowDto; action: PendingActionDto }[]; text: string; note: string }
export type LogReadBy = 'rules' | 'fill'
/** One intervention of a sentence that names several (B2): its card, or why it has none, under `title`, the intervention it was for (never an "Other" name). */
export type LogRequestItem = { kind: 'card'; action: PendingActionDto } | { kind: 'refused'; title?: string; error: string; code?: string; interventionId?: string; form: string; formState: LogFormState }
/** POST and GET /api/ask/actions: never the payload, the undo snapshot or the stored result. */
export interface PendingActionDto {
  id: string
  kind: string
  status: ActionStatus
  preview: ActionPreview
  createdAt: string
  expiresAt: string
  decidedAt: string | null
  undoneAt: string | null
  canUndo: boolean
  /** I4: the page of the record the card changed (a log's first entry), or null once a reset or a new quarter voided the card. */
  open: string | null
}

/**
 * GET /api/loopy-actions (reviewers, I4): Loopy's cards since the last reset or quarter add, counted by kind, and the
 * saved cards that may have been wrong, worded about the card: no names, no person or team, no check-in answer as a row.
 */
export interface ActionReviewDto {
  counts: { kind: ActionKindId; made: number; open: number; saved: number; undone: number; cancelled: number; refused: number; expired: number }[]
  /**
   * On today's app date. `told`: cancelled and sent to reviewers (I6). `undone`: saved, then undone the same day.
   * `corrected`: `field`, which Loopy read from the words, corrected since the save (before the next quarter).
   */
  signals: { id: string; date: string; kind: ActionKindId; signal: 'told' | 'undone' | 'corrected'; field: string | null }[]
}

/** GET /api/success-metrics (reviewers, R-11): counts only, never shares. */
export interface SuccessMetricsDto {
  /** Measured rows: sign-ins with a visit key, plus events. 0 until anything is measured. */
  events: number
  /** byRole: verdicts opened as an HR business partner and as a manager (events from before roles were recorded count only in the totals). */
  activation: { signIns: number; openedVerdict: number; within10Minutes: number; verdictsOpened: number; fromDetail: number; fromAsk: number; improvements: number; byRole: { role: WorkRole; verdictsOpened: number }[] }
  logging: { saves: number; withAiFill: number; byDevice: { device: Device; timed: number; medianSeconds: number | null; underTwoMinutes: number }[] }
  checkIns: { recorded: number; responses: { response: CheckInResponse; count: number }[]; late: number; onPhone: number; undone: number }
  /** byRole: list views, and those with Meaningful improvement chosen, as an HR business partner and as a manager. */
  filters: { listViews: number; withResult: number; improvements: number; searched: number; byRole: { role: WorkRole; listViews: number; improvements: number }[] }
  /** Visits that reached each step, counted only in visits whose card was shown. */
  firstRun: { step: FirstRunStep; signIns: number }[]
  /** I6: Loopy's cards: made, saved, cancelled and refused (the server's counts), opened in the form instead and why one was cancelled (reported by the browser). */
  loopy: { proposed: number; saved: number; cancelled: number; refused: number; edited: number; reasons: { reason: CancelReason; count: number }[] }
}
