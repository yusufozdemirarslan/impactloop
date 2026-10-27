// The synthetic organization (PRD Section 8). All names are invented.
import type { DemoUser, ItemDef, MenuOption, OutcomeDef, Quarter, Team, Unit } from '../types'

export const ORG = {
  name: 'Corvane Bank',
  workspace: 'Corvane Bank · Contact Centers',
  /** The synthetic organization's current date (PRD glossary: advances only when a quarter is added). */
  currentDate: '2026-10-01',
  ruleVersion: 'Rules v1.0',
  dataVersion: 'Original data · through Q3 2026',
  privacyMinimum: 4,
  comparisonMinimum: 5,
  playbookMinimum: 4,
}

export const UNITS: Unit[] = [
  { id: 'ashford', name: 'Ashford Center' },
  { id: 'bellmont', name: 'Bellmont Center' },
]

const t = (id: string, unitId: string, fn: Team['function'], members: number): Team => ({
  id,
  name: `Team ${id}`,
  unitId,
  function: fn,
  members,
})
const CS = 'Customer service'
const DF = 'Card disputes and fraud'

/** The two sites covered by the demo HR business partner. Listed alphabetically (FR-13). */
export const TEAMS: Team[] = [
  t('A', 'ashford', CS, 15),
  t('B', 'ashford', CS, 12),
  t('C', 'ashford', CS, 18),
  t('D', 'ashford', DF, 11),
  t('E', 'ashford', CS, 13),
  t('F', 'ashford', CS, 14),
  t('G', 'ashford', CS, 10),
  t('H', 'ashford', CS, 14),
  t('J', 'ashford', CS, 12),
  t('K', 'ashford', DF, 3),
  t('L', 'ashford', CS, 5),
  t('M', 'ashford', CS, 9),
  t('N', 'bellmont', DF, 11),
  t('P', 'bellmont', CS, 13),
  t('Q', 'bellmont', CS, 16),
  t('R', 'bellmont', CS, 12),
  t('S', 'bellmont', CS, 15),
  t('T', 'bellmont', CS, 14),
  t('U', 'bellmont', DF, 5),
  t('V', 'bellmont', CS, 12),
  t('W', 'bellmont', CS, 13),
  t('X', 'bellmont', CS, 10),
  t('Y', 'bellmont', DF, 11),
  t('Z', 'bellmont', DF, 9),
]

export const USERS: DemoUser[] = [
  {
    role: 'hrbp',
    roleLabel: 'HR business partner',
    name: 'Jordan Ellery',
    initials: 'JE',
    scope: 'Ashford Center and Bellmont Center · 24 teams',
    teamIds: TEAMS.map((x) => x.id),
    canAsk: true,
  },
  {
    role: 'manager',
    roleLabel: 'People manager',
    name: 'Sam Whitlock',
    initials: 'SW',
    scope: 'Teams C and G',
    teamIds: ['C', 'G'],
    canAsk: true,
  },
  {
    role: 'leader',
    roleLabel: 'Leader',
    name: 'Avery Lindqvist',
    initials: 'AL',
    scope: 'Steering committee · units only',
    teamIds: [],
    canAsk: false,
  },
  {
    role: 'reviewer',
    roleLabel: 'Reviewer',
    name: 'Morgan Adeyemi',
    initials: 'MA',
    scope: 'People analytics · all units',
    teamIds: TEAMS.map((x) => x.id),
    canAsk: false,
  },
  {
    role: 'admin',
    roleLabel: 'Administrator',
    name: 'Riley Tanaka',
    initials: 'RT',
    scope: 'Application administration',
    teamIds: [],
    canAsk: false,
  },
]

// Item short names from PRD glossary. Gallup Q12 survey items; wording © Gallup, Inc.
export const ITEMS: ItemDef[] = [
  { id: 'Q00', name: 'Overall satisfaction', level: 'Overall satisfaction', foundation: false },
  { id: 'Q01', name: "Know What's Expected", level: 'Basic needs', foundation: true },
  { id: 'Q02', name: 'Materials and Equipment', level: 'Basic needs', foundation: true },
  { id: 'Q03', name: 'Do What I Do Best', level: 'Individual', foundation: true },
  { id: 'Q04', name: 'Recognition or Praise', level: 'Individual', foundation: true },
  { id: 'Q05', name: 'Someone Cares About Me', level: 'Individual', foundation: true },
  { id: 'Q06', name: 'Encourages My Development', level: 'Individual', foundation: true },
  { id: 'Q07', name: 'Opinions Count', level: 'Teamwork', foundation: false },
  { id: 'Q08', name: 'Mission or Purpose', level: 'Teamwork', foundation: false },
  { id: 'Q09', name: 'Committed to Quality', level: 'Teamwork', foundation: false },
  { id: 'Q10', name: 'Best Friend at Work', level: 'Teamwork', foundation: false },
  { id: 'Q11', name: 'Talk About Progress', level: 'Growth', foundation: false },
  { id: 'Q12', name: 'Learn and Grow', level: 'Growth', foundation: false },
]

/** Verbatim wording available in the PRD (Section 14). © Gallup, Inc. */
export const ITEM_WORDING: Partial<Record<string, string>> = {
  Q00: 'How satisfied are you with your company as a place to work?',
  Q05: 'My supervisor, or someone at work, seems to care about me as a person.',
  Q09: 'My associates or fellow employees are committed to doing quality work.',
  Q12: 'This last year, I have had opportunities at work to learn and grow.',
}

export const OUTCOMES: OutcomeDef[] = [
  { id: 'turnover', name: 'Voluntary turnover', intendedOutcome: 'Lower voluntary turnover', unit: 'pp', direction: -1, threshold: 5, decimals: 1 },
  { id: 'absenteeism', name: 'Absenteeism', intendedOutcome: 'Lower absenteeism', unit: 'pp', direction: -1, threshold: 1, decimals: 1 },
  { id: 'productivity', name: 'Productivity', intendedOutcome: 'Higher productivity', unit: 'pts', direction: 1, threshold: 3, decimals: 1 },
  { id: 'csat', name: 'Customer satisfaction', intendedOutcome: 'Higher customer satisfaction', unit: 'pts', direction: 1, threshold: 3, decimals: 1 },
]

/** Survey-item meaningful-change threshold (PRD Section 7). */
export const ITEM_THRESHOLD = 0.2

export const MENU: MenuOption[] = [
  {
    type: 'Weekly one-on-ones',
    description: '15 to 30 minutes with each member, weekly.',
    definitionOfDone: 'Every member has a one-on-one in at least 4 of every 5 weeks.',
    focusItem: 'Q05',
    outcome: 'turnover',
    status: 'Active',
  },
  {
    type: 'Recognition routine',
    description: 'Specific weekly recognition from the manager and peers.',
    definitionOfDone: 'Recognition is shared in every weekly huddle and names the specific contribution.',
    focusItem: 'Q04',
    outcome: 'productivity',
    status: 'Active',
  },
  {
    type: 'Coaching',
    description: 'A monthly development conversation per member, around one stretch goal.',
    definitionOfDone: 'Each member holds a monthly conversation and has a stretch goal on record.',
    focusItem: 'Q06',
    outcome: 'csat',
    status: 'Active',
  },
  {
    type: 'Workload rebalancing',
    description: 'Work reassigned fairly and matched to strengths.',
    definitionOfDone: 'Queues and case types are reassigned and reviewed with the team each month.',
    focusItem: 'Q03',
    outcome: 'turnover',
    status: 'Active',
  },
  {
    type: 'Work-schedule redesign',
    description: 'Shifts reworked with the team for predictability and easier swaps.',
    definitionOfDone: 'Schedules are published two weeks ahead and swaps follow the agreed process.',
    focusItem: 'Q02',
    outcome: 'absenteeism',
    status: 'Active',
  },
]

const q = (year: number, season: 1 | 2 | 3 | 4): Quarter => {
  const lastMonth = season * 3
  const mm = String(lastMonth).padStart(2, '0')
  const firstMonth = String(lastMonth - 2).padStart(2, '0')
  const nextYear = season === 4 ? year + 1 : year
  const nextMonth = season === 4 ? '01' : String(lastMonth + 1).padStart(2, '0')
  return {
    id: `${year}Q${season}`,
    label: `Q${season} ${year}`,
    short: `Q${season} '${String(year).slice(2)}`,
    season,
    surveyKind: season === 4 ? 'Annual survey' : 'Pulse survey',
    surveyOpens: `${year}-${mm}-01`,
    surveyCloses: `${year}-${mm}-14`,
    firstDay: `${year}-${firstMonth}-01`,
    arrives: `${nextYear}-${nextMonth}-01`,
  }
}

/** Loaded history: October 2023 to September 2026 (12 quarters). */
export const QUARTERS: Quarter[] = [
  q(2023, 4),
  q(2024, 1), q(2024, 2), q(2024, 3), q(2024, 4),
  q(2025, 1), q(2025, 2), q(2025, 3), q(2025, 4),
  q(2026, 1), q(2026, 2), q(2026, 3),
]

/** Prepared quarters that "Add next quarter" would load (FR-16). Used only for date arithmetic. */
export const FUTURE_QUARTERS: Quarter[] = [
  q(2026, 4), q(2027, 1), q(2027, 2), q(2027, 3),
  q(2027, 4), q(2028, 1), q(2028, 2), q(2028, 3),
]
