import { describe, expect, it } from 'vitest'
import { auditWhere, CSV_COLUMNS, csvRow, decodeCursor, encodeCursor, isMoneyEventType, type AuditItem } from '../../src/auth/adminAudit'
import type { StaffActor } from '../../src/auth/roles'

const actor = (role: StaffActor['role'], teamId: string | null = null): StaffActor => ({ id: '00000000-0000-4000-8000-000000000001', role, teamId })
const PRIVILEGED = ['00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb']

describe('auditWhere (P1-04)', () => {
  it('gives no rows to roles without audit access', () => {
    expect(auditWhere(actor('SALES'), {}, PRIVILEGED)).toBeNull()
    expect(auditWhere(actor('WAREHOUSE'), {}, PRIVILEGED)).toBeNull()
  })

  it('applies no privileged-account filter for a Super Admin', () => {
    expect(auditWhere(actor('SUPER_ADMIN'), {}, PRIVILEGED)).toEqual({ AND: [{}] })
  })

  it('hides privileged subjects always, and privileged actors except on money events, for every other reader', () => {
    for (const role of ['ADMIN', 'MANAGER', 'ACCOUNTANT'] as const) {
      const where = JSON.stringify(auditWhere(actor(role, 'team-1'), {}, PRIVILEGED))
      expect(where, role).toContain('"subjectId":{"notIn":')
      expect(where, role).toContain('"actorId":{"notIn":')
      expect(where, role).toContain('"type":{"startsWith":"payment."}')
    }
  })

  it('turns an actor filter on a hidden account into an empty result for non-Super-Admins', () => {
    expect(JSON.stringify(auditWhere(actor('ACCOUNTANT'), { actorId: PRIVILEGED[0] }, PRIVILEGED))).toContain('{"id":{"in":[]}}')
    expect(JSON.stringify(auditWhere(actor('SUPER_ADMIN'), { actorId: PRIVILEGED[0] }, PRIVILEGED))).not.toContain('{"id":{"in":[]}}')
  })

  it('adds every filter', () => {
    const where = auditWhere(actor('SUPER_ADMIN'), { type: 't', typePrefix: 'p', outcome: 'denied', entityType: 'order', entityId: 'e', subjectId: 's', category: 'SECURITY', from: '2026-01-01T00:00:00Z' }, [])
    expect(where).toEqual({
      AND: [{}, { category: 'SECURITY' }, { subjectId: 's' }, { type: 't' }, { type: { startsWith: 'p' } }, { outcome: 'denied' }, { entityType: 'order' }, { entityId: 'e' }, { at: { gte: new Date('2026-01-01T00:00:00Z') } }],
    })
  })

  it('knows the money event types', () => {
    expect(isMoneyEventType('payment.verified')).toBe(true)
    expect(isMoneyEventType('fx_rate.set')).toBe(true)
    expect(isMoneyEventType('staff_created')).toBe(false)
  })
})

describe('audit cursor', () => {
  it('round-trips and rejects anything else', () => {
    const row = { at: new Date('2026-12-21T10:00:00.123Z'), id: '00000000-0000-4000-8000-000000000001' }
    expect(decodeCursor(encodeCursor(row))).toEqual(row)
    expect(decodeCursor('garbage')).toBeNull()
    expect(decodeCursor(Buffer.from('2026-12-21T10:00:00Z|00000000-0000-4000-8000-000000000001').toString('base64url'))).toBeNull()
    expect(decodeCursor(Buffer.from(`${row.at.toISOString()}|not-a-uuid`).toString('base64url'))).toBeNull()
    expect(decodeCursor(Buffer.from(`${row.at.toISOString()}|${row.id}|x`).toString('base64url'))).toBeNull()
  })
})

describe('audit CSV row', () => {
  it('has one value per column, details as JSON', () => {
    const item = {
      id: 'i', at: '2026-12-21T10:00:00.000Z', category: 'SECURITY', type: 'payment.verified', outcome: 'success', actorType: 'STAFF', actorId: 'a',
      actorRole: 'ADMIN', actorHidden: false, actorName: 'Test', subjectType: null, subjectId: null, subjectName: null, teamId: null,
      entityType: 'payment', entityId: 'p', details: { amount: 5 },
    } as unknown as AuditItem
    const row = csvRow(item)
    expect(row.length).toBe(CSV_COLUMNS.length)
    expect(row[CSV_COLUMNS.indexOf('details')]).toBe('{"amount":5}')
    expect(row[CSV_COLUMNS.indexOf('actor_role')]).toBe('ADMIN')
  })
})
