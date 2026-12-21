/*
 * Admin › Audit log screen (P1-04): which controls a staff member gets, and the filter ↔ API query mapping. This
 * mirrors server/src/auth/adminAudit.ts and the session's permission codes only to avoid offering what the server
 * would refuse; the server applies the scope to every query.
 */
import type { StaffRole } from '../auth/types'
import type { StaffViewer } from './staffRules'

export type AuditCategory = 'SECURITY' | 'OPERATIONAL'
export type AuditOutcome = 'success' | 'failure' | 'denied'

/** One row of GET /api/admin/audit. */
export interface AuditItem {
  id: string
  at: string
  category: AuditCategory
  type: string
  outcome: AuditOutcome | string
  actorType: 'STAFF' | 'CUSTOMER' | 'SYSTEM' | null
  actorId: string | null
  actorRole: StaffRole | null
  actorHidden: boolean
  actorName: string | null
  subjectType: 'STAFF' | 'CUSTOMER' | null
  subjectId: string | null
  subjectName: string | null
  teamId: string | null
  entityType: string | null
  entityId: string | null
  details: Record<string, unknown> | null
}

/** Filters as the screen holds them; dates are local calendar days (yyyy-mm-dd). */
export interface AuditFilter {
  fromDay: string
  toDay: string
  category: '' | AuditCategory
  type: string
  outcome: '' | AuditOutcome
  actorId: string
  subjectId: string
}

const has = (viewer: StaffViewer | null | undefined, code: string) => Boolean(viewer?.permissions.includes(code))

export const canSeeAudit = (viewer: StaffViewer | null | undefined) => has(viewer, 'audit.view')
/** Super Admin only (server: audit.export, fresh 2FA, the export itself is audited). */
export const canExportAudit = (viewer: StaffViewer | null | undefined) => has(viewer, 'audit.export')
/** The staff list behind the "Performed by" choices needs staff.manage (Super Admin, Admin). */
export const canPickStaffActor = (viewer: StaffViewer | null | undefined) => has(viewer, 'staff.manage')

/** Categories the viewer may filter by; Managers read operational events only (server: 403 on SECURITY). */
export function categoriesFor(viewer: StaffViewer | null | undefined): AuditCategory[] {
  if (!canSeeAudit(viewer)) return []
  if (has(viewer, 'audit.view_security') || viewer?.role === 'ACCOUNTANT') return ['SECURITY', 'OPERATIONAL']
  return ['OPERATIONAL']
}

const pad = (value: number) => String(value).padStart(2, '0')
export const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** Default view: the last 7 days, including today. */
export function defaultFilter(now: Date): AuditFilter {
  const start = new Date(now)
  start.setDate(start.getDate() - 6)
  return { fromDay: dayOf(start), toDay: dayOf(now), category: '', type: '', outcome: '', actorId: '', subjectId: '' }
}

/** Start of a local day, or the last millisecond of it, as an ISO instant; null for an empty or invalid day. */
export function dayToIso(day: string, edge: 'start' | 'end'): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return null
  const date = edge === 'start' ? new Date(+match[1]!, +match[2]! - 1, +match[3]!, 0, 0, 0, 0) : new Date(+match[1]!, +match[2]! - 1, +match[3]!, 23, 59, 59, 999)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Query string for the list and the export (without paging). */
export function filterToQuery(filter: AuditFilter): URLSearchParams {
  const query = new URLSearchParams()
  const from = dayToIso(filter.fromDay, 'start')
  const to = dayToIso(filter.toDay, 'end')
  if (from) query.set('from', from)
  if (to) query.set('to', to)
  if (filter.category) query.set('category', filter.category)
  if (filter.type) query.set('type', filter.type)
  if (filter.outcome) query.set('outcome', filter.outcome)
  if (filter.actorId) query.set('actorId', filter.actorId)
  if (filter.subjectId) query.set('subjectId', filter.subjectId)
  return query
}

export const EXPORT_MAX_DAYS = 366

/** The export needs both days and a period of at most one year (server: export_range). */
export function exportRangeOk(filter: AuditFilter): boolean {
  const from = dayToIso(filter.fromDay, 'start')
  const to = dayToIso(filter.toDay, 'end')
  if (!from || !to) return false
  const span = Date.parse(to) - Date.parse(from)
  return span >= 0 && span <= EXPORT_MAX_DAYS * 24 * 60 * 60_000
}

export type ActorLabel =
  | { kind: 'name'; text: string; role: StaffRole | null }
  | { kind: 'role'; role: StaffRole } // a hidden Super Admin / Admin on a money event
  | { kind: 'system' }
  | { kind: 'unknown' }
  | { kind: 'id'; text: string; customer: boolean; role: StaffRole | null }

/** How the "Performed by" cell reads, from what the server chose to return. */
export function actorLabel(item: Pick<AuditItem, 'actorType' | 'actorId' | 'actorRole' | 'actorHidden' | 'actorName'>): ActorLabel {
  if (item.actorType === 'SYSTEM') return { kind: 'system' }
  if (item.actorHidden && item.actorRole) return { kind: 'role', role: item.actorRole }
  if (!item.actorId) return { kind: 'unknown' }
  if (item.actorName) return { kind: 'name', text: item.actorName, role: item.actorRole }
  return { kind: 'id', text: shortId(item.actorId), customer: item.actorType === 'CUSTOMER', role: item.actorRole }
}

export const shortId = (id: string) => id.slice(0, 8)

/** File name the server suggests in Content-Disposition, or a safe default. */
export function fileNameFrom(disposition: string | null, fallback = 'nblao-audit.csv'): string {
  const match = disposition ? /filename="([A-Za-z0-9._-]+)"/.exec(disposition) : null
  return match?.[1] ?? fallback
}
