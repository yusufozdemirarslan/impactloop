// The demo account (one account with every PRD Section 4 role, D35) and the test-only accounts. Never seeded when APP_ENV=production.
import bcrypt from 'bcryptjs'
import type { Role } from '../../shared/domain'
import type { Db } from '../db'

export interface DemoAccount {
  name: string
  email: string
  role: Role
  password: string
  /** Holds every role and switches between them; `role` is the one it signs in as. */
  allRoles?: boolean
  unitIds?: string[]
  teamIds?: string[]
}

/**
 * The only account (D35). It holds every role: it signs in as the HR business partner of all four sites and
 * switches to manager (Teams C and G), leader, reviewer or administrator. Each role keeps its own limits.
 */
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { name: 'Jordan Ellery', email: 'jordan.ellery@example.com', role: 'hrbp', password: 'Harbor-Lantern-4821', allRoles: true, unitIds: ['ashford', 'bellmont', 'carrow', 'dunmore'], teamIds: ['C', 'G'] },
]

/** Seeded only when APP_ENV=test: one role each, with the narrower scopes the role and isolation tests check against. */
export const TEST_ACCOUNTS: DemoAccount[] = [
  { name: 'Sam Whitlock', email: 'sam.whitlock@example.com', role: 'manager', password: 'Willow-Signal-2648', teamIds: ['C', 'G'] },
  { name: 'Avery Lindqvist', email: 'avery.lindqvist@example.com', role: 'leader', password: 'Summit-Orchard-3416' },
  { name: 'Morgan Adeyemi', email: 'morgan.adeyemi@example.com', role: 'reviewer', password: 'Falcon-Tide-8253' },
  { name: 'Riley Tanaka', email: 'riley.tanaka@example.com', role: 'admin', password: 'Beacon-Quarry-6107' },
  { name: 'Priya Raman', email: 'priya.raman@example.com', role: 'hrbp', password: 'Cedar-Meadow-7395', unitIds: ['carrow', 'dunmore'] },
  { name: 'Dana Okafor', email: 'dana.okafor@example.com', role: 'manager', password: 'Copper-Ridge-5170', teamIds: ['D'] },
  { name: 'Luis Ortega', email: 'luis.ortega@example.com', role: 'manager', password: 'Granite-Bloom-9032', teamIds: ['QQ'] },
]

export const BCRYPT_COST = 10

export async function seedAccounts(db: Db) {
  if (process.env.APP_ENV === 'production') return 0
  const accounts = process.env.APP_ENV === 'test' ? [...DEMO_ACCOUNTS, ...TEST_ACCOUNTS] : DEMO_ACCOUNTS
  for (const a of accounts) {
    const allRoles = !!a.allRoles
    const user = await db.user.upsert({
      where: { email: a.email },
      update: { name: a.name, role: a.role, allRoles, active: true },
      create: { email: a.email, name: a.name, role: a.role, allRoles, passwordHash: await bcrypt.hash(a.password, BCRYPT_COST) },
    })
    for (const unitId of a.unitIds ?? []) await db.userUnit.upsert({ where: { userId_unitId: { userId: user.id, unitId } }, update: {}, create: { userId: user.id, unitId } })
    for (const teamId of a.teamIds ?? []) await db.managerTeam.upsert({ where: { userId_teamId: { userId: user.id, teamId } }, update: {}, create: { userId: user.id, teamId } })
  }
  return accounts.length
}
