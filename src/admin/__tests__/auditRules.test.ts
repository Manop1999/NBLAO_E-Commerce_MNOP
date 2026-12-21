import { describe, expect, it } from 'vitest'
import { actorLabel, canExportAudit, canPickStaffActor, canSeeAudit, categoriesFor, dayToIso, defaultFilter, exportRangeOk, fileNameFrom, filterToQuery, type AuditFilter } from '../auditRules'
import type { StaffViewer } from '../staffRules'

// Permission codes per role, as the server's session reports them (server/src/auth/roles.ts), audit-relevant part.
const viewer = (role: StaffViewer['role'], permissions: string[]): StaffViewer => ({ id: `id-${role}`, role, permissions })
const SA = viewer('SUPER_ADMIN', ['audit.view', 'audit.view_security', 'audit.export', 'staff.manage', 'teams.manage'])
const ADMIN = viewer('ADMIN', ['audit.view', 'audit.view_security', 'staff.manage', 'teams.manage'])
const MANAGER = viewer('MANAGER', ['audit.view', 'customers.view'])
const ACCOUNTANT = viewer('ACCOUNTANT', ['audit.view', 'payments.verify'])
const SALES = viewer('SALES', ['customers.view'])
const WAREHOUSE = viewer('WAREHOUSE', ['inventory.adjust'])

describe('audit screen access (P1-04)', () => {
  it('shows the section to Super Admin, Admin, Manager and Accountant only', () => {
    expect([SA, ADMIN, MANAGER, ACCOUNTANT].every(canSeeAudit)).toBe(true)
    expect([SALES, WAREHOUSE, null, undefined].some(canSeeAudit)).toBe(false)
  })

  it('offers the CSV export to Super Admins only', () => {
    expect(canExportAudit(SA)).toBe(true)
    expect([ADMIN, MANAGER, ACCOUNTANT, SALES].some(canExportAudit)).toBe(false)
  })

  it('lists staff as actor choices only for staff managers', () => {
    expect(canPickStaffActor(SA) && canPickStaffActor(ADMIN)).toBe(true)
    expect(canPickStaffActor(MANAGER) || canPickStaffActor(ACCOUNTANT)).toBe(false)
  })

  it('limits the category filter like the server', () => {
    expect(categoriesFor(SA)).toEqual(['SECURITY', 'OPERATIONAL'])
    expect(categoriesFor(ACCOUNTANT)).toEqual(['SECURITY', 'OPERATIONAL'])
    expect(categoriesFor(MANAGER)).toEqual(['OPERATIONAL'])
    expect(categoriesFor(SALES)).toEqual([])
  })
})

describe('audit filters', () => {
  const base: AuditFilter = { fromDay: '2026-12-15', toDay: '2026-12-21', category: '', type: '', outcome: '', actorId: '', subjectId: '' }

  it('defaults to the last 7 days', () => {
    expect(defaultFilter(new Date(2026, 11, 21, 15, 0))).toMatchObject({ fromDay: '2026-12-15', toDay: '2026-12-21' })
  })

  it('turns local days into whole-day ISO instants and drops empty filters', () => {
    const query = filterToQuery({ ...base, category: 'SECURITY', type: 'payment.verified', outcome: 'denied', actorId: 'a', subjectId: 's' })
    expect(query.get('from')).toBe(new Date(2026, 11, 15, 0, 0, 0, 0).toISOString())
    expect(query.get('to')).toBe(new Date(2026, 11, 21, 23, 59, 59, 999).toISOString())
    expect(Object.fromEntries([...query].filter(([key]) => key !== 'from' && key !== 'to'))).toEqual({ category: 'SECURITY', type: 'payment.verified', outcome: 'denied', actorId: 'a', subjectId: 's' })
    expect([...filterToQuery({ ...base, fromDay: '', toDay: '' }).keys()]).toEqual([])
    expect(dayToIso('21/12/2026', 'start')).toBeNull()
  })

  it('allows an export of at most one year with both days set', () => {
    expect(exportRangeOk(base)).toBe(true)
    expect(exportRangeOk({ ...base, fromDay: '2025-12-21' })).toBe(true)
    expect(exportRangeOk({ ...base, fromDay: '2025-01-01' })).toBe(false)
    expect(exportRangeOk({ ...base, fromDay: '' })).toBe(false)
    expect(exportRangeOk({ ...base, fromDay: '2026-12-22' })).toBe(false)
  })
})

describe('audit actor label', () => {
  const item = { actorType: 'STAFF' as const, actorId: 'abcdef1234', actorRole: 'SALES' as const, actorHidden: false, actorName: null }

  it('reads system, unknown, masked role, name and id', () => {
    expect(actorLabel({ ...item, actorType: 'SYSTEM', actorId: null, actorRole: null })).toEqual({ kind: 'system' })
    expect(actorLabel({ ...item, actorType: null, actorId: null, actorRole: null })).toEqual({ kind: 'unknown' })
    expect(actorLabel({ ...item, actorId: null, actorRole: 'ADMIN', actorHidden: true })).toEqual({ kind: 'role', role: 'ADMIN' })
    expect(actorLabel({ ...item, actorName: 'Test Sales' })).toEqual({ kind: 'name', text: 'Test Sales', role: 'SALES' })
    expect(actorLabel(item)).toEqual({ kind: 'id', text: 'abcdef12', customer: false, role: 'SALES' })
    expect(actorLabel({ ...item, actorType: 'CUSTOMER', actorRole: null })).toMatchObject({ kind: 'id', customer: true })
  })
})

describe('export file name', () => {
  it('uses the server name only when it is a plain file name', () => {
    expect(fileNameFrom('attachment; filename="nblao-audit-2026-12-15-2026-12-21.csv"')).toBe('nblao-audit-2026-12-15-2026-12-21.csv')
    expect(fileNameFrom('attachment; filename="../evil.csv"')).toBe('nblao-audit.csv')
    expect(fileNameFrom(null)).toBe('nblao-audit.csv')
  })
})
