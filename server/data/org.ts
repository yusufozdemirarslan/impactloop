// The synthetic organization (PRD Section 8): Corvane Bank's contact centers. All names are invented.
import type { FunctionName } from '../../shared/domain'

export const ORG_NAME = 'Corvane Bank'
export const WORKSPACE = 'Corvane Bank · Contact Centers'

export const UNITS = [
  { id: 'ashford', name: 'Ashford Center' },
  { id: 'bellmont', name: 'Bellmont Center' },
  { id: 'carrow', name: 'Carrow Center' },
  { id: 'dunmore', name: 'Dunmore Center' },
]

const FN: Record<'cs' | 'df', FunctionName> = { cs: 'Customer service', df: 'Card disputes and fraud' }
const FN_LABEL: Record<'cs' | 'df', string> = { cs: 'Customer Service', df: 'Card Disputes and Fraud' }

export const DEPARTMENTS = UNITS.flatMap((u) =>
  (['cs', 'df'] as const).map((f) => ({ id: `${u.id}-${f}`, name: `${u.name.replace(' Center', '')} ${FN_LABEL[f]}`, unitId: u.id, function: FN[f] })),
)

// [team id, display name, unit, function, nominal headcount]. Names are invented bank teams; ids stay the letters (D201). Teams C, F, H, K and M sit in the first HR business partner's sites.
const SPECS: [string, string, string, 'cs' | 'df', number][] = [
  ['A', 'Retail Lending Operations', 'ashford', 'cs', 15], ['B', 'Auto Loan Servicing', 'ashford', 'cs', 12], ['C', 'Mortgage Servicing', 'ashford', 'cs', 18], ['E', 'Online Banking Support', 'ashford', 'cs', 13], ['F', 'Credit Card Services', 'ashford', 'cs', 14],
  ['G', 'Deposit Account Services', 'ashford', 'cs', 10], ['H', 'Small Business Banking', 'ashford', 'cs', 14], ['J', 'Student Loan Servicing', 'ashford', 'cs', 12], ['L', 'Wealth Advisory', 'ashford', 'cs', 5], ['M', 'Home Equity Lending', 'ashford', 'cs', 9],
  ['D', 'Card Fraud Detection', 'ashford', 'df', 11], ['K', 'Identity Theft Response', 'ashford', 'df', 3],
  ['P', 'Premier Client Services', 'bellmont', 'cs', 13], ['Q', 'Mobile App Support', 'bellmont', 'cs', 16], ['R', 'Account Opening', 'bellmont', 'cs', 12], ['S', 'Consumer Lending', 'bellmont', 'cs', 15], ['T', 'Bill Pay Support', 'bellmont', 'cs', 14],
  ['V', 'Investment Services', 'bellmont', 'cs', 12], ['W', 'Overdraft Services', 'bellmont', 'cs', 13], ['X', 'Payroll Services', 'bellmont', 'cs', 10],
  ['N', 'Chargeback Operations', 'bellmont', 'df', 11], ['U', 'Account Takeover Response', 'bellmont', 'df', 5], ['Y', 'Dispute Resolution', 'bellmont', 'df', 11], ['Z', 'Fraud Claims', 'bellmont', 'df', 9],
  ['AA', 'Commercial Banking', 'carrow', 'cs', 14], ['BB', 'Treasury Services', 'carrow', 'cs', 11], ['CC', 'Retirement Accounts', 'carrow', 'cs', 16], ['DD', 'International Banking', 'carrow', 'cs', 12], ['EE', 'Account Maintenance', 'carrow', 'cs', 9],
  ['FF', 'Card Rewards Services', 'carrow', 'cs', 13], ['GG', 'Merchant Services', 'carrow', 'cs', 17], ['HH', 'Estate Settlement', 'carrow', 'cs', 12], ['JJ', 'Foreign Exchange Services', 'carrow', 'cs', 10],
  ['KK', 'Transaction Monitoring', 'carrow', 'df', 12], ['LL', 'Scam Recovery', 'carrow', 'df', 4], ['MM', 'Merchant Disputes', 'carrow', 'df', 10],
  ['NN', 'Client Onboarding', 'dunmore', 'cs', 13], ['PP', 'Savings Accounts', 'dunmore', 'cs', 12], ['QQ', 'Digital Wallet Support', 'dunmore', 'cs', 20], ['RR', 'Loan Collections', 'dunmore', 'cs', 11], ['SS', 'Branch Support Desk', 'dunmore', 'cs', 15],
  ['TT', 'Safe Deposit Services', 'dunmore', 'cs', 8], ['UU', 'Priority Client Care', 'dunmore', 'cs', 13], ['VV', 'Credit Limit Services', 'dunmore', 'cs', 12], ['WW', 'Complaint Resolution', 'dunmore', 'cs', 14],
  ['XX', 'Wire Fraud Investigations', 'dunmore', 'df', 10], ['YY', 'Fraud Prevention', 'dunmore', 'df', 13], ['ZZ', 'Stolen Card Services', 'dunmore', 'df', 9],
]

export interface TeamDef {
  id: string
  name: string
  unitId: string
  unitName: string
  departmentId: string
  departmentName: string
  function: FunctionName
  nominalHeadcount: number
}

export const TEAMS: TeamDef[] = SPECS.map(([id, name, unitId, f, n]) => {
  const dep = DEPARTMENTS.find((d) => d.id === `${unitId}-${f}`)!
  return {
    id,
    name,
    unitId,
    unitName: UNITS.find((u) => u.id === unitId)!.name,
    departmentId: dep.id,
    departmentName: dep.name,
    function: FN[f],
    nominalHeadcount: n,
  }
})

/** A team's display name by id, for code's own sentences. */
export const teamName = (id: string) => TEAMS.find((t) => t.id === id)?.name ?? id

export const sizeBand = (n: number) => (n < 10 ? 'Under 10 members' : '10 or more members')
