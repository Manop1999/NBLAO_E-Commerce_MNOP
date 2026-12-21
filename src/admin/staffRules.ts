/*
 * Which staff-management buttons the Admin › Staff screen shows (P1-03). This mirrors the server rules in
 * server/src/auth/roles.ts (D-STAFF) and the session's permission codes, only to avoid offering actions the server
 * would refuse. The server checks everything again; hiding a button is never the protection.
 */
import type { StaffRole } from '../auth/types'

export type StaffStatus = 'ACTIVE' | 'SUSPENDED' | 'DISABLED'

export const ALL_STAFF_ROLES: readonly StaffRole[] = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT']
/** Roles only a Super Admin may create, change, disable or assign; they also need a reserved-namespace address. */
export const PRIVILEGED_STAFF_ROLES: ReadonlySet<StaffRole> = new Set(['SUPER_ADMIN', 'ADMIN'])
/** Roles an Admin may see and manage (server: ADMIN_MANAGEABLE_ROLES). */
export const ADMIN_MANAGEABLE_ROLES: readonly StaffRole[] = ['MANAGER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT']

export const ROLE_LABELS: Record<StaffRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  SALES: 'Sales',
  WAREHOUSE: 'Warehouse',
  ACCOUNTANT: 'Accountant',
}

export const STATUS_LABELS: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  DISABLED: 'Disabled',
}

/** One row of GET /api/admin/staff. */
export interface StaffRow {
  id: string
  email: string
  displayName: string
  role: StaffRole
  status: StaffStatus
  team: { id: string; name: string } | null
  mfaEnabled: boolean
  setupPending: boolean
  lastLoginAt: string | null
  createdAt: string
}

/** The signed-in staff member, as the session reports it. */
export interface StaffViewer {
  id: string
  role: StaffRole
  permissions: readonly string[]
}

export interface RowActions {
  edit: boolean
  changeRole: boolean
  suspend: boolean
  disable: boolean
  reactivate: boolean
  setupLink: boolean
  resetLink: boolean
  mfaReset: boolean
}

const has = (viewer: StaffViewer, code: string) => viewer.permissions.includes(code)

/** Whether the viewer may open the Staff screen at all (Super Admin, Admin). */
export const canSeeStaff = (viewer: StaffViewer | null | undefined): boolean => Boolean(viewer && has(viewer, 'staff.manage'))
export const canManageTeams = (viewer: StaffViewer | null | undefined): boolean => Boolean(viewer && has(viewer, 'teams.manage'))

/** Roles the viewer may give to a new account. */
export function assignableRoles(viewer: StaffViewer): StaffRole[] {
  if (!has(viewer, 'staff.manage') || !has(viewer, 'roles.assign')) return []
  return viewer.role === 'SUPER_ADMIN' ? [...ALL_STAFF_ROLES] : [...ADMIN_MANAGEABLE_ROLES]
}

/**
 * Roles the viewer may switch an existing account to. A privileged account (reserved address) stays privileged and a
 * non-privileged one stays non-privileged: crossing needs a separate account (server rule and DB CHECK).
 */
export function roleOptionsFor(viewer: StaffViewer, row: StaffRow): StaffRole[] {
  if (!rowActions(viewer, row).changeRole) return []
  const privileged = PRIVILEGED_STAFF_ROLES.has(row.role)
  return assignableRoles(viewer).filter(role => PRIVILEGED_STAFF_ROLES.has(role) === privileged)
}

/** Buttons for one staff row. Nobody changes their own role or status; Admins never act on Admin/Super Admin rows. */
export function rowActions(viewer: StaffViewer, row: StaffRow): RowActions {
  const self = row.id === viewer.id
  const manage = has(viewer, 'staff.manage') && (viewer.role === 'SUPER_ADMIN' || !PRIVILEGED_STAFF_ROLES.has(row.role))
  const other = manage && !self
  return {
    edit: manage,
    changeRole: other && has(viewer, 'roles.assign'),
    suspend: other && row.status === 'ACTIVE',
    disable: other && row.status !== 'DISABLED',
    reactivate: other && row.status !== 'ACTIVE',
    setupLink: manage && row.setupPending,
    resetLink: other && has(viewer, 'staff.reset_password') && !row.setupPending,
    mfaReset: other && has(viewer, 'staff.mfa_reset') && row.mfaEnabled,
  }
}

export interface StaffFilter {
  role: '' | StaffRole
  status: '' | StaffStatus
  query: string
}

export function filterStaff(rows: readonly StaffRow[], filter: StaffFilter): StaffRow[] {
  const query = filter.query.trim().toLowerCase()
  return rows.filter(
    row =>
      (!filter.role || row.role === filter.role) &&
      (!filter.status || row.status === filter.status) &&
      (!query || row.displayName.toLowerCase().includes(query) || row.email.toLowerCase().includes(query)),
  )
}
