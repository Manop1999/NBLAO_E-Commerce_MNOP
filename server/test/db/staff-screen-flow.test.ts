/*
 * P1-03: the Admin › Staff screen's own call sequence, per role, against the real routes (src/admin/ApiStaffPanel.tsx):
 * list → invite (setup link) → edit → change role → suspend → reactivate → disable → setup/reset links → 2FA reset →
 * teams. It checks that every button the screen offers to a role works, and every button it hides is refused.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, removeStaleFixtures, type Browser } from './authHarness'

const h = createHarness()
type Person = { id: string; email: string; agent: Browser; secret: Buffer }
const people: Record<string, Person> = {}

async function fresh(name: string): Promise<Browser> {
  const person = people[name]!
  if ((await person.agent.refresh('staff')).statusCode !== 200) person.agent = (await h.signedInStaff(person.email, person.secret)).agent
  expect((await h.stepUp(person.agent, person.secret)).statusCode, `step-up ${name}`).toBe(200)
  return person.agent
}

beforeAll(async () => {
  await removeStaleFixtures(h.prisma, h.run)
  for (const [name, role] of [
    ['sa', 'SUPER_ADMIN'],
    ['sa2', 'SUPER_ADMIN'],
    ['admin', 'ADMIN'],
    ['manager', 'MANAGER'],
    ['sales', 'SALES'],
    ['warehouse', 'WAREHOUSE'],
    ['accountant', 'ACCOUNTANT'],
  ] as const) {
    const row = await h.staff(`flow-${name}`, role)
    const { agent, secret } = await h.signedInStaff(row.email)
    people[name] = { id: row.id, email: row.email, agent, secret: secret! }
  }
})
afterAll(() => h.cleanup())

type Row = { id: string; email: string; role: string; status: string; setupPending: boolean; mfaEnabled: boolean; team: { id: string } | null }
const listOf = async (agent: Browser) => ((await agent.get('/api/admin/staff')).json().items as Row[]).filter(row => row.email.startsWith(h.run))

describe('Admin › Staff screen flow (P1-03)', () => {
  it('Admin: list, invite, setup link, edit, role change, suspend, reactivate, disable, teams; no reset link or 2FA reset', async () => {
    const admin = await fresh('admin')
    const rows = await listOf(admin)
    expect(rows.map(row => row.role).sort()).toEqual(['ACCOUNTANT', 'MANAGER', 'SALES', 'WAREHOUSE'])

    const team = (await admin.post('/api/admin/teams', { name: `${h.run} Flow team` })).json().team as { id: string }
    expect(((await admin.get('/api/admin/teams')).json().items as { id: string }[]).some(item => item.id === team.id)).toBe(true)

    const invited = await admin.post('/api/admin/staff', { email: h.email('flow-new'), displayName: 'Flow New', role: 'ACCOUNTANT', teamId: team.id })
    expect(invited.statusCode).toBe(201)
    expect(invited.json().link.path).toMatch(/^account\/set-password#/)
    const id = invited.json().staff.id as string
    expect((await admin.post(`/api/admin/staff/${id}/setup-link`, {})).statusCode).toBe(201)

    expect((await admin.patch(`/api/admin/staff/${id}`, { displayName: 'Flow Renamed', teamId: null })).json().staff).toMatchObject({ displayName: 'Flow Renamed', team: null })
    expect((await admin.patch(`/api/admin/staff/${id}`, { role: 'SALES' })).json().staff.role).toBe('SALES')
    for (const status of ['SUSPENDED', 'ACTIVE', 'DISABLED'] as const) {
      expect((await admin.patch(`/api/admin/staff/${id}`, { status })).json().staff.status, status).toBe(status)
    }

    // Hidden for Admins on the screen, refused by the server.
    expect((await admin.post(`/api/admin/staff/${people.sales!.id}/reset-link`, {})).statusCode).toBe(403)
    expect((await admin.post(`/api/admin/staff/${people.sales!.id}/mfa-reset`, {})).statusCode).toBe(403)
    expect((await admin.post('/api/admin/staff', { email: h.email('flow-x'), displayName: 'X', role: 'ADMIN' })).statusCode).toBe(403)
    expect((await admin.patch(`/api/admin/staff/${people.sa!.id}`, { status: 'SUSPENDED' })).statusCode).toBe(403)
  })

  it('Super Admin: sees every role, issues reset links and resets 2FA; never changes their own role or status', async () => {
    const sa = await fresh('sa')
    const roles = new Set((await listOf(sa)).map(row => row.role))
    for (const role of ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT']) expect(roles.has(role), role).toBe(true)

    expect((await sa.post(`/api/admin/staff/${people.warehouse!.id}/reset-link`, {})).statusCode).toBe(201)
    expect((await sa.post(`/api/admin/staff/${people.warehouse!.id}/mfa-reset`, {})).json()).toEqual({ status: 'mfa_reset' })
    const after = (await listOf(sa)).find(row => row.id === people.warehouse!.id)!
    expect(after.mfaEnabled).toBe(false)

    expect((await sa.patch(`/api/admin/staff/${people.sa!.id}`, { displayName: 'Flow SA renamed' })).statusCode).toBe(200)
    expect((await sa.patch(`/api/admin/staff/${people.sa!.id}`, { status: 'SUSPENDED' })).json().error.code).toBe('self_change')
    expect((await sa.post(`/api/admin/staff/${people.sa!.id}/mfa-reset`, {})).json().error.code).toBe('self_change')
    // Privileged accounts stay privileged (the edit dialog only offers Super Admin / Admin for them).
    expect((await sa.patch(`/api/admin/staff/${people.admin!.id}`, { role: 'SALES' })).json().error.code).toBe('privileged_account_role')
  })

  it('Manager, Sales, Warehouse and Accountant cannot open the screen or use any of its calls', async () => {
    for (const name of ['manager', 'sales', 'accountant']) {
      const agent = people[name]!.agent
      for (const response of [
        await agent.get('/api/admin/staff'),
        await agent.get('/api/admin/teams'),
        await agent.post('/api/admin/staff', { email: h.email(`by-${name}`), displayName: 'X', role: 'SALES' }),
        await agent.patch(`/api/admin/staff/${people.sales!.id}`, { displayName: 'X' }),
      ]) {
        expect(response.statusCode, name).toBe(403)
      }
    }
    // Warehouse had its 2FA reset above, which ended all its sessions: it must sign in and enrol again.
    expect((await people.warehouse!.agent.get('/api/admin/staff')).statusCode).toBe(401)
  })
})
