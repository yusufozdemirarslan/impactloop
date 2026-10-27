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

// [team id, unit, function, nominal headcount]. Teams C, F, H, K and M sit in the first HR business partner's sites.
const SPECS: [string, string, 'cs' | 'df', number][] = [
  ['A', 'ashford', 'cs', 15], ['B', 'ashford', 'cs', 12], ['C', 'ashford', 'cs', 18], ['E', 'ashford', 'cs', 13], ['F', 'ashford', 'cs', 14],
  ['G', 'ashford', 'cs', 10], ['H', 'ashford', 'cs', 14], ['J', 'ashford', 'cs', 12], ['L', 'ashford', 'cs', 5], ['M', 'ashford', 'cs', 9],
  ['D', 'ashford', 'df', 11], ['K', 'ashford', 'df', 3],
  ['P', 'bellmont', 'cs', 13], ['Q', 'bellmont', 'cs', 16], ['R', 'bellmont', 'cs', 12], ['S', 'bellmont', 'cs', 15], ['T', 'bellmont', 'cs', 14],
  ['V', 'bellmont', 'cs', 12], ['W', 'bellmont', 'cs', 13], ['X', 'bellmont', 'cs', 10],
  ['N', 'bellmont', 'df', 11], ['U', 'bellmont', 'df', 5], ['Y', 'bellmont', 'df', 11], ['Z', 'bellmont', 'df', 9],
  ['AA', 'carrow', 'cs', 14], ['BB', 'carrow', 'cs', 11], ['CC', 'carrow', 'cs', 16], ['DD', 'carrow', 'cs', 12], ['EE', 'carrow', 'cs', 9],
  ['FF', 'carrow', 'cs', 13], ['GG', 'carrow', 'cs', 17], ['HH', 'carrow', 'cs', 12], ['JJ', 'carrow', 'cs', 10],
  ['KK', 'carrow', 'df', 12], ['LL', 'carrow', 'df', 4], ['MM', 'carrow', 'df', 10],
  ['NN', 'dunmore', 'cs', 13], ['PP', 'dunmore', 'cs', 12], ['QQ', 'dunmore', 'cs', 20], ['RR', 'dunmore', 'cs', 11], ['SS', 'dunmore', 'cs', 15],
  ['TT', 'dunmore', 'cs', 8], ['UU', 'dunmore', 'cs', 13], ['VV', 'dunmore', 'cs', 12], ['WW', 'dunmore', 'cs', 14],
  ['XX', 'dunmore', 'df', 10], ['YY', 'dunmore', 'df', 13], ['ZZ', 'dunmore', 'df', 9],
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

export const TEAMS: TeamDef[] = SPECS.map(([id, unitId, f, n]) => {
  const dep = DEPARTMENTS.find((d) => d.id === `${unitId}-${f}`)!
  return {
    id,
    name: `Team ${id}`,
    unitId,
    unitName: UNITS.find((u) => u.id === unitId)!.name,
    departmentId: dep.id,
    departmentName: dep.name,
    function: FN[f],
    nominalHeadcount: n,
  }
})

export const sizeBand = (n: number) => (n < 10 ? 'Under 10 members' : '10 or more members')
