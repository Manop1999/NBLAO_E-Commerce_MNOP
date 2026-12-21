import { describe, expect, it } from 'vitest'
import type { StaffRole } from '../../auth/types'
import { assignableRoles, canManageTeams, canSeeStaff, filterStaff, roleOptionsFor, rowActions, type StaffRow, type StaffViewer } from '../staffRules'

// Permission codes as the server grants them (server/src/auth/roles.ts), only the ones the staff screen reads.
const SUPER_ADMIN_CODES = ['staff.manage', 'roles.assign', 'teams.manage', 'staff.reset_password', 'staff.mfa_reset']
const ADMIN_CODES = ['staff.manage', 'roles.assign', 'teams.manage']
const sa: StaffViewer = { id: 'sa', role: 'SUPER_ADMIN', permissions: SUPER_ADMIN_CODES }
const admin: StaffViewer = { id: 'admin', role: 'ADMIN', permissions: ADMIN_CODES }
const others: StaffViewer[] = (['MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT'] as const).map(role => ({ id: role, role, permissions: ['orders.view'] }))

const row = (role: StaffRole, extra: Partial<StaffRow> = {}): StaffRow => ({
  id: `row-${role}`,
  email: `${role.toLowerCase()}@example.test`,
  displayName: `${role} person`,
  role,
  status: 'ACTIVE',
  team: null,
  mfaEnabled: true,
  setupPending: false,
  lastLoginAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...extra,
})

describe('staff screen access', () => {
  it('opens the Staff screen and teams only for Super Admin and Admin', () => {
    expect(canSeeStaff(sa)).toBe(true)
    expect(canSeeStaff(admin)).toBe(true)
    expect(canManageTeams(admin)).toBe(true)
    for (const viewer of others) {
      expect(canSeeStaff(viewer), viewer.role).toBe(false)
      expect(canManageTeams(viewer), viewer.role).toBe(false)
    }
    expect(canSeeStaff(null)).toBe(false)
  })

  it('offers every role to a Super Admin, the four non-privileged roles to an Admin, nothing to others', () => {
    expect(assignableRoles(sa)).toEqual(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT'])
    expect(assignableRoles(admin)).toEqual(['MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT'])
    for (const viewer of others) expect(assignableRoles(viewer)).toEqual([])
  })
})

describe('row actions', () => {
  it('lets a Super Admin do everything on another active, enrolled account', () => {
    expect(rowActions(sa, row('SALES'))).toEqual({ edit: true, changeRole: true, suspend: true, disable: true, reactivate: false, setupLink: false, resetLink: true, mfaReset: true })
    expect(rowActions(sa, row('ADMIN')).changeRole).toBe(true)
  })

  it('never offers an Admin password reset links or 2FA resets, nor any action on Admin/Super Admin rows', () => {
    const actions = rowActions(admin, row('ACCOUNTANT'))
    expect(actions).toMatchObject({ edit: true, changeRole: true, suspend: true, disable: true })
    expect(actions.resetLink).toBe(false)
    expect(actions.mfaReset).toBe(false)
    for (const role of ['ADMIN', 'SUPER_ADMIN'] as const) {
      expect(Object.values(rowActions(admin, row(role))).some(Boolean), role).toBe(false)
    }
  })

  it('never offers role or status changes, reset links or 2FA reset on your own row (name and team only)', () => {
    const own = row('SUPER_ADMIN', { id: sa.id })
    expect(rowActions(sa, own)).toEqual({ edit: true, changeRole: false, suspend: false, disable: false, reactivate: false, setupLink: false, resetLink: false, mfaReset: false })
    expect(roleOptionsFor(sa, own)).toEqual([])
    // An Admin's own account is Super Admin-managed (and not even listed for them by the server).
    expect(Object.values(rowActions(admin, row('ADMIN', { id: admin.id }))).some(Boolean)).toBe(false)
  })

  it('follows the account state: reactivate only when not active, setup link only while setup is pending, 2FA reset only when enrolled', () => {
    expect(rowActions(sa, row('SALES', { status: 'SUSPENDED' }))).toMatchObject({ suspend: false, disable: true, reactivate: true })
    expect(rowActions(sa, row('SALES', { status: 'DISABLED' }))).toMatchObject({ suspend: false, disable: false, reactivate: true })
    const pending = rowActions(admin, row('SALES', { setupPending: true, mfaEnabled: false }))
    expect(pending.setupLink).toBe(true)
    expect(rowActions(sa, row('SALES', { setupPending: true, mfaEnabled: false }))).toMatchObject({ setupLink: true, resetLink: false, mfaReset: false })
  })

  it('gives staff without staff.manage no actions at all', () => {
    for (const viewer of others) expect(Object.values(rowActions(viewer, row('SALES'))).some(Boolean), viewer.role).toBe(false)
  })

  it('keeps privileged accounts privileged and others non-privileged when changing roles', () => {
    expect(roleOptionsFor(sa, row('ADMIN'))).toEqual(['SUPER_ADMIN', 'ADMIN'])
    expect(roleOptionsFor(sa, row('SALES'))).toEqual(['MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT'])
    expect(roleOptionsFor(admin, row('WAREHOUSE'))).toEqual(['MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT'])
  })
})

describe('filtering', () => {
  const rows = [row('SALES', { displayName: 'Noy Phommachanh' }), row('WAREHOUSE', { status: 'SUSPENDED' }), row('ACCOUNTANT', { email: 'books@example.test' })]

  it('filters by role, status and a case-insensitive name/email search', () => {
    expect(filterStaff(rows, { role: '', status: '', query: '' })).toHaveLength(3)
    expect(filterStaff(rows, { role: 'SALES', status: '', query: '' }).map(r => r.role)).toEqual(['SALES'])
    expect(filterStaff(rows, { role: '', status: 'SUSPENDED', query: '' }).map(r => r.role)).toEqual(['WAREHOUSE'])
    expect(filterStaff(rows, { role: '', status: '', query: '  noy ' }).map(r => r.role)).toEqual(['SALES'])
    expect(filterStaff(rows, { role: '', status: '', query: 'BOOKS@' }).map(r => r.role)).toEqual(['ACCOUNTANT'])
    expect(filterStaff(rows, { role: 'SALES', status: 'SUSPENDED', query: '' })).toEqual([])
  })
})
