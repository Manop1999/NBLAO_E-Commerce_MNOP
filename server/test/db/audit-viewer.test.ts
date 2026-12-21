/*
 * P1-04: Admin › Audit log viewer API (src/auth/adminAudit.ts) per role: scope, filters, keyset paging, names only
 * where the caller may see the account, money events by Super Admin/Admin visible to Admin and Accountant with the
 * actor masked to a role (option 2), the actor role snapshot, CSV export (Super Admin only, fresh 2FA, itself
 * audited) and the new columns' constraints.
 *
 * Every event checked here is written by this file inside a fresh audit window and found by its own entity id, so
 * rows of other runs in the shared test database never decide a result.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { recordAudit, type AuditInput } from '../../src/auth/audit'
import { createHarness, removeStaleFixtures, type Browser } from './authHarness'

const h = createHarness()
type Person = { id: string; email: string; agent: Browser; secret: Buffer; name: string }
const people: Record<string, Person> = {}
let teamA: { id: string }
let customerA: { id: string; email: string }
let from: string
let to: string

type Item = {
  id: string
  at: string
  type: string
  outcome: string
  category: string
  actorType: string | null
  actorId: string | null
  actorRole: string | null
  actorHidden: boolean
  actorName: string | null
  subjectId: string | null
  subjectName: string | null
  entityType: string | null
  entityId: string | null
}

async function agentOf(name: string): Promise<Browser> {
  const person = people[name]!
  if ((await person.agent.refresh('staff')).statusCode !== 200) person.agent = (await h.signedInStaff(person.email, person.secret)).agent
  return person.agent
}

/** Writes one event at the harness clock with its own entity id; returns that id. */
async function event(input: Omit<AuditInput, 'at' | 'entity'>): Promise<string> {
  const entityId = randomUUID()
  await recordAudit(h.prisma, { ...input, at: new Date(h.clock.ms), entity: { type: 'test_entity', id: entityId } })
  h.advance(1_000)
  return entityId
}

/** Every page of the caller's view of this file's window. */
async function readAll(name: string, extra = ''): Promise<Item[]> {
  const agent = await agentOf(name)
  const items: Item[] = []
  let cursor: string | null = null
  for (let page = 0; page < 50; page += 1) {
    const response = await agent.get(`/api/admin/audit?from=${from}&to=${to}&limit=200${extra}${cursor ? `&before=${cursor}` : ''}`)
    expect(response.statusCode, `${name} ${extra} ${response.body}`).toBe(200)
    const body = response.json() as { items: Item[]; nextCursor: string | null }
    items.push(...body.items)
    cursor = body.nextCursor
    if (!cursor) return items
  }
  throw new Error('too many pages')
}

const byEntity = (items: Item[], entityId: string) => items.find(item => item.entityId === entityId)

const ids: Record<string, string> = {}

beforeAll(async () => {
  await removeStaleFixtures(h.prisma, h.run)
  teamA = await h.team('audit-a')
  for (const [name, role, teamId] of [
    ['sa', 'SUPER_ADMIN', null],
    ['admin', 'ADMIN', null],
    ['manager', 'MANAGER', teamA.id],
    ['accountant', 'ACCOUNTANT', null],
    ['sales', 'SALES', teamA.id],
    ['warehouse', 'WAREHOUSE', null],
  ] as const) {
    const row = await h.staff(`audit-${name}`, role, { teamId })
    const { agent, secret } = await h.signedInStaff(row.email)
    people[name] = { id: row.id, email: row.email, agent, secret: secret!, name: row.displayName }
  }
  customerA = await h.customer('audit-customer', { teamId: teamA.id })

  from = (await h.freshAuditWindow()).toISOString()
  const staff = (name: string) => ({ type: 'STAFF' as const, id: people[name]!.id })
  const customer = { type: 'CUSTOMER' as const, id: customerA.id }
  ids.paymentByAdmin = await event({ category: 'SECURITY', type: 'payment.verified', outcome: 'success', actor: staff('admin'), subject: customer })
  ids.paymentBySa = await event({ category: 'SECURITY', type: 'payment.verified', outcome: 'success', actor: staff('sa'), subject: customer })
  ids.rateByAccountant = await event({ category: 'SECURITY', type: 'fx_rate.set', outcome: 'success', actor: staff('accountant') })
  ids.noteByManager = await event({ category: 'OPERATIONAL', type: 'test.customer_note', outcome: 'success', actor: staff('manager'), subject: customer, teamId: teamA.id })
  ids.noteBySales = await event({ category: 'OPERATIONAL', type: 'test.customer_note', outcome: 'failure', actor: staff('sales'), subject: customer, teamId: teamA.id })
  ids.adminAboutSales = await event({ category: 'SECURITY', type: 'test.staff_change', outcome: 'success', actor: staff('admin'), subject: staff('sales') })
  ids.saAboutAdmin = await event({ category: 'SECURITY', type: 'test.staff_change', outcome: 'success', actor: staff('sa'), subject: staff('admin') })
  ids.system = await event({ category: 'OPERATIONAL', type: 'test.system_job', outcome: 'success', actor: { type: 'SYSTEM' } })
  ids.formula = await event({ category: 'SECURITY', type: '=HYPERLINK("http://example.test")', outcome: 'success', actor: staff('sa') })
  to = new Date(h.clock.ms + 30 * 24 * 60 * 60_000).toISOString()
})
afterAll(() => h.cleanup())

describe('audit log viewer: who sees which rows (P1-04)', () => {
  it('Super Admin sees every row with ids, role snapshots and names', async () => {
    const items = await readAll('sa')
    for (const key of Object.keys(ids)) expect(byEntity(items, ids[key]!), key).toBeDefined()
    expect(byEntity(items, ids.paymentByAdmin!)).toMatchObject({ actorId: people.admin!.id, actorRole: 'ADMIN', actorHidden: false, actorName: people.admin!.name, entityType: 'test_entity' })
    expect(byEntity(items, ids.paymentByAdmin!)!.subjectName).toContain(customerA.email)
    expect(byEntity(items, ids.system!)).toMatchObject({ actorType: 'SYSTEM', actorId: null, actorRole: null, actorName: null })
  })

  it('Accountant sees money events only; a privileged actor is masked to its role; no customer names', async () => {
    const items = await readAll('accountant')
    expect(byEntity(items, ids.paymentByAdmin!)).toMatchObject({ actorId: null, actorRole: 'ADMIN', actorHidden: true, actorName: null, subjectName: null })
    expect(byEntity(items, ids.paymentBySa!)).toMatchObject({ actorId: null, actorRole: 'SUPER_ADMIN', actorHidden: true })
    expect(byEntity(items, ids.rateByAccountant!)).toMatchObject({ actorId: people.accountant!.id, actorName: people.accountant!.name, actorHidden: false })
    for (const key of ['noteByManager', 'noteBySales', 'adminAboutSales', 'saAboutAdmin', 'system', 'formula']) expect(byEntity(items, ids[key]!), key).toBeUndefined()
    expect(items.every(item => /^(payment\.|invoice\.|fx_rate\.)/.test(item.type))).toBe(true)
    const privileged = [people.sa!.id, people.admin!.id]
    expect(items.some(item => privileged.includes(item.actorId ?? '') || privileged.includes(item.subjectId ?? ''))).toBe(false)
  })

  it('Admin sees money events by privileged accounts masked, never other events by or about them', async () => {
    const items = await readAll('admin')
    expect(byEntity(items, ids.paymentBySa!)).toMatchObject({ actorId: null, actorRole: 'SUPER_ADMIN', actorHidden: true, actorName: null })
    expect(byEntity(items, ids.paymentBySa!)!.subjectName).toContain(customerA.email)
    expect(byEntity(items, ids.paymentByAdmin!)).toMatchObject({ actorId: null, actorRole: 'ADMIN', actorHidden: true })
    expect(byEntity(items, ids.adminAboutSales!), 'by an Admin, not a money event').toBeUndefined()
    expect(byEntity(items, ids.saAboutAdmin!)).toBeUndefined()
    expect(byEntity(items, ids.formula!), 'by a Super Admin').toBeUndefined()
    expect(byEntity(items, ids.noteByManager!)).toMatchObject({ actorId: people.manager!.id, actorName: people.manager!.name, actorRole: 'MANAGER' })
    expect(byEntity(items, ids.system!)).toBeDefined()
    const privileged = [people.sa!.id, people.admin!.id]
    expect(items.some(item => privileged.includes(item.actorId ?? '') || privileged.includes(item.subjectId ?? ''))).toBe(false)
  })

  it('Manager sees operational events of the team and team-less ones; names only of self and team customers', async () => {
    const items = await readAll('manager')
    expect(byEntity(items, ids.noteByManager!)).toMatchObject({ actorName: people.manager!.name })
    expect(byEntity(items, ids.noteByManager!)!.subjectName).toContain(customerA.email)
    expect(byEntity(items, ids.noteBySales!)).toMatchObject({ actorId: people.sales!.id, actorRole: 'SALES', actorName: null })
    expect(byEntity(items, ids.system!)).toBeDefined()
    for (const key of ['paymentByAdmin', 'paymentBySa', 'rateByAccountant', 'adminAboutSales', 'saAboutAdmin', 'formula']) expect(byEntity(items, ids[key]!), key).toBeUndefined()
    expect(items.every(item => item.category === 'OPERATIONAL')).toBe(true)
    expect((await (await agentOf('manager')).get('/api/admin/audit?category=SECURITY')).statusCode).toBe(403)
  })

  it('Sales and Warehouse have no access', async () => {
    for (const name of ['sales', 'warehouse']) {
      const agent = await agentOf(name)
      for (const url of ['/api/admin/audit', '/api/admin/audit/types', `/api/admin/audit/export.csv?from=${from}&to=${to}`]) {
        expect((await agent.get(url)).statusCode, `${name} ${url}`).toBe(403)
      }
    }
  })
})

describe('audit log viewer: filters, paging and types', () => {
  it('filters by actor, action, prefix, outcome, entity and subject', async () => {
    const byAdmin = await readAll('sa', `&actorId=${people.admin!.id}`)
    expect(byAdmin.every(item => item.actorId === people.admin!.id)).toBe(true)
    expect(byEntity(byAdmin, ids.paymentByAdmin!)).toBeDefined()
    expect(byEntity(byAdmin, ids.adminAboutSales!)).toBeDefined()

    const notes = await readAll('sa', '&type=test.customer_note')
    expect(notes.map(item => item.entityId).sort()).toEqual([ids.noteByManager, ids.noteBySales].sort())
    expect((await readAll('sa', '&typePrefix=test.')).every(item => item.type.startsWith('test.'))).toBe(true)
    expect((await readAll('sa', '&type=test.customer_note&outcome=failure')).map(item => item.entityId)).toEqual([ids.noteBySales])
    expect((await readAll('sa', `&entityType=test_entity&entityId=${ids.system}`)).map(item => item.type)).toEqual(['test.system_job'])
    expect((await readAll('manager', `&actorId=${people.sales!.id}`)).map(item => item.entityId)).toEqual([ids.noteBySales])
    expect((await readAll('sa', `&subjectId=${people.admin!.id}&typePrefix=test.`)).map(item => item.entityId)).toEqual([ids.saAboutAdmin])
  })

  it('never lets a non-Super-Admin filter by a hidden account, even for masked money events', async () => {
    expect(await readAll('accountant', `&actorId=${people.admin!.id}`)).toEqual([])
    expect(await readAll('admin', `&actorId=${people.sa!.id}`)).toEqual([])
    expect(await readAll('admin', `&actorId=${people.admin!.id}`)).toEqual([])
  })

  it('pages with a stable keyset cursor, without duplicates or gaps, also when events share a timestamp', async () => {
    const at = new Date(h.clock.ms)
    const entityIds: string[] = []
    for (let index = 0; index < 5; index += 1) {
      const entityId = randomUUID()
      entityIds.push(entityId)
      await recordAudit(h.prisma, { at, category: 'OPERATIONAL', type: 'test.same_instant', outcome: 'success', actor: { type: 'SYSTEM' }, entity: { type: 'test_entity', id: entityId } })
    }
    h.advance(1_000)
    const agent = await agentOf('sa')
    const seen: Item[] = []
    let cursor: string | null = null
    for (let page = 0; page < 10; page += 1) {
      const body = (await agent.get(`/api/admin/audit?type=test.same_instant&from=${from}&to=${to}&limit=2${cursor ? `&before=${cursor}` : ''}`)).json() as { items: Item[]; nextCursor: string | null }
      expect(body.items.length).toBeLessThanOrEqual(2)
      seen.push(...body.items)
      cursor = body.nextCursor
      if (!cursor) break
    }
    expect(seen.map(item => item.entityId).sort()).toEqual([...entityIds].sort())
    expect(new Set(seen.map(item => item.id)).size).toBe(5)
    const order = seen.map(item => item.id)
    expect(order).toEqual([...order].sort().reverse())

    expect((await agent.get('/api/admin/audit?before=not-a-cursor')).statusCode).toBe(400)
    expect((await agent.get(`/api/admin/audit?before=${Buffer.from('2026-01-01T00:00:00.000Z|x').toString('base64url')}`)).statusCode).toBe(400)
  })

  it('lists the event types inside the caller scope only', async () => {
    const typesOf = async (name: string) => ((await (await agentOf(name)).get('/api/admin/audit/types')).json().items as string[])
    const accountant = await typesOf('accountant')
    expect(accountant).toContain('payment.verified')
    expect(accountant.every(type => /^(payment\.|invoice\.|fx_rate\.)/.test(type))).toBe(true)
    const manager = await typesOf('manager')
    expect(manager).toContain('test.customer_note')
    expect(manager).not.toContain('payment.verified')
    expect(await typesOf('sa')).toContain('test.staff_change')
  })
})

describe('audit log: role snapshot and new columns', () => {
  it('stores the staff role at the time of the event and keeps it after a role change; older rows fall back to the current role', async () => {
    const person = await h.staff('audit-snapshot', 'SALES', { teamId: teamA.id })
    const snapshot = await event({ category: 'OPERATIONAL', type: 'test.snapshot', outcome: 'success', actor: { type: 'STAFF', id: person.id }, teamId: teamA.id })
    const legacy = randomUUID()
    // A row written before P1-04 has no actor_role.
    await h.prisma.auditEvent.create({ data: { at: new Date(h.clock.ms), category: 'OPERATIONAL', type: 'test.snapshot', outcome: 'success', actorType: 'STAFF', actorId: person.id, teamId: teamA.id, entityType: 'test_entity', entityId: legacy } })
    h.advance(1_000)
    expect((await h.prisma.auditEvent.findFirstOrThrow({ where: { entityId: snapshot } })).actorRole).toBe('SALES')
    await h.prisma.staffUser.update({ where: { id: person.id }, data: { role: 'WAREHOUSE' } })
    const items = await readAll('sa', '&type=test.snapshot')
    expect(byEntity(items, snapshot)!.actorRole, 'role at the time').toBe('SALES')
    expect(byEntity(items, legacy)!.actorRole, 'fallback: current role').toBe('WAREHOUSE')
  })

  it('enforces the new constraints and stays append-only', async () => {
    const base = { at: new Date(h.clock.ms), category: 'OPERATIONAL' as const, type: 'test.constraint', outcome: 'success' }
    await expect(h.prisma.auditEvent.create({ data: { ...base, actorType: 'CUSTOMER', actorId: customerA.id, actorRole: 'SALES' } })).rejects.toThrow()
    await expect(h.prisma.auditEvent.create({ data: { ...base, actorType: 'SYSTEM', actorId: randomUUID() } })).rejects.toThrow()
    await expect(h.prisma.auditEvent.create({ data: { ...base, entityType: 'order' } })).rejects.toThrow()
    await expect(h.prisma.auditEvent.create({ data: { ...base, entityId: randomUUID() } })).rejects.toThrow()
    const row = await h.prisma.auditEvent.findFirstOrThrow({ where: { entityId: ids.system } })
    await expect(h.prisma.auditEvent.update({ where: { id: row.id }, data: { outcome: 'failure' } })).rejects.toThrow()
    await expect(h.prisma.auditEvent.delete({ where: { id: row.id } })).rejects.toThrow()
  })
})

describe('audit log CSV export', () => {
  const exportUrl = (extra = '') => `/api/admin/audit/export.csv?from=${from}&to=${to}${extra}`

  it('is refused to everyone but a Super Admin, and the refusal is recorded', async () => {
    for (const name of ['admin', 'manager', 'accountant']) {
      const response = await (await agentOf(name)).get(exportUrl())
      expect(response.statusCode, name).toBe(403)
      expect(response.json().error.code).toBe('forbidden')
      const denied = await h.prisma.auditEvent.findMany({ where: { type: 'audit_exported', outcome: 'denied', actorId: people[name]!.id } })
      expect(denied.length, name).toBe(1)
    }
  })

  it('needs a fresh 2FA, a period of at most one year, and writes the export to the audit log', async () => {
    const sa = await agentOf('sa')
    h.advance(6 * 60_000)
    expect((await sa.get(exportUrl())).json().error.code).toBe('step_up_required')
    expect((await h.stepUp(sa, people.sa!.secret)).statusCode).toBe(200)

    expect((await sa.get('/api/admin/audit/export.csv')).statusCode, 'from/to required').toBe(400)
    const longRange = await sa.get(`/api/admin/audit/export.csv?from=2025-01-01T00:00:00.000Z&to=2026-01-03T00:00:00.000Z`)
    expect(longRange.statusCode).toBe(400)
    expect(longRange.json().error.code).toBe('export_range')

    const response = await sa.get(exportUrl('&typePrefix=test.'))
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toContain('text/csv')
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="nblao-audit-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv"$/)
    expect(response.headers['cache-control']).toBe('no-store')
    const text = response.body
    expect(text.startsWith('﻿')).toBe(true)
    const lines = text.slice(1).split('\r\n')
    expect(lines[0]).toBe('at,category,type,outcome,actor_type,actor_id,actor_role,actor_name,subject_type,subject_id,subject_name,team_id,entity_type,entity_id,details')
    expect(text).toContain(ids.noteBySales)
    expect(text).not.toContain(ids.paymentByAdmin) // filtered out by typePrefix
    const rows = lines.filter(line => line.includes('test_entity')).length

    const formula = await sa.get(exportUrl('&typePrefix=%3DHYPERLINK'))
    expect(formula.body).toContain(`'=HYPERLINK`)
    expect(formula.body).not.toMatch(/,=HYPERLINK/)

    const exports = await h.prisma.auditEvent.findMany({ where: { type: 'audit_exported', outcome: 'success', actorId: people.sa!.id }, orderBy: { at: 'asc' } })
    expect(exports.length).toBe(2)
    expect(exports[0]).toMatchObject({ category: 'SECURITY', actorRole: 'SUPER_ADMIN' })
    expect(exports[0]!.details).toMatchObject({ from, to, typePrefix: 'test.', rows })
  })
})
