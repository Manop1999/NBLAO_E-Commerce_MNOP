/**
 * Audit log, read-only, under /api/admin/audit (P1-04). The Admin › Audit log screen is src/admin/ApiAuditPanel.tsx.
 *
 * - GET /api/admin/audit           list with filters and keyset paging (permission audit.view)
 * - GET /api/admin/audit/types     event types inside the caller's scope, for the action filter
 * - GET /api/admin/audit/export.csv  CSV export (audit.export = Super Admin only, fresh 2FA); the export itself is
 *                                  written to the audit log, in the same transaction as the read, before sending.
 *
 * Who sees what (all in the database query, through `auditWhere`, shared by list, types and export):
 * - The role scope from `auditScope()` (roles.ts): Super Admin and Admin everything, Manager operational events of
 *   their team and team-less ones, Accountant payment/invoice/exchange-rate events.
 * - A non-Super-Admin never sees events about a Super Admin or Admin account, nor events performed by one, with one
 *   exception (P1-04, option 2): money events (ACCOUNTANT_AUDIT_TYPE_PREFIXES) stay visible so the money trail is
 *   complete. Their privileged actor is masked: no id and no name, only the role at the time of the event.
 * - Names are added only where the caller may see the account: staff inside `staffVisibilityScope()` (or the caller),
 *   customers inside `customerScope()` for callers with customers.view. Otherwise only ids.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AuditEvent, Prisma, StaffRole } from '../generated/prisma/client.ts'
import { toCsvDocument, type CsvValue } from '../csv/write.ts'
import { ApiError } from '../errors.ts'
import { recordAudit } from './audit.ts'
import type { AuthContext, Db } from './context.ts'
import { parseWith, type Guards, type StaffRequest } from './http.ts'
import { ACCOUNTANT_AUDIT_TYPE_PREFIXES, auditScope, customerScope, PRIVILEGED_ROLES, staffVisibilityScope, type StaffActor } from './roles.ts'
import { isStepUpFresh } from './sessions.ts'

const uuid = z.uuid()
const DAY_MS = 24 * 60 * 60_000
export const EXPORT_MAX_DAYS = 366
export const EXPORT_MAX_ROWS = 50_000

const cursor = z
  .string()
  .max(200)
  .transform((value, issue) => {
    const decoded = decodeCursor(value)
    if (!decoded) issue.addIssue({ code: 'custom', message: 'The list position is invalid. Reload the list.' })
    return decoded ?? { at: new Date(0), id: '' }
  })

const filterFields = {
  category: z.enum(['SECURITY', 'OPERATIONAL']).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  subjectId: uuid.optional(),
  actorId: uuid.optional(),
  type: z.string().trim().min(1).max(100).optional(),
  typePrefix: z.string().trim().min(1).max(100).optional(),
  outcome: z.enum(['success', 'failure', 'denied']).optional(),
  entityType: z.string().trim().min(1).max(50).optional(),
  entityId: uuid.optional(),
}
const listQuery = z.strictObject({ ...filterFields, before: cursor.optional(), limit: z.coerce.number().int().min(1).max(200).default(100) })
const exportQuery = z.strictObject({ ...filterFields, from: z.iso.datetime(), to: z.iso.datetime() })
export type AuditFilters = Omit<z.infer<typeof listQuery>, 'before' | 'limit'>

export function encodeCursor(row: { at: Date; id: string }): string {
  return Buffer.from(`${row.at.toISOString()}|${row.id}`, 'utf8').toString('base64url')
}

export function decodeCursor(value: string): { at: Date; id: string } | null {
  const [at, id, extra] = Buffer.from(value, 'base64url').toString('utf8').split('|')
  if (extra !== undefined || !at || !id || !uuid.safeParse(id).success) return null
  const date = new Date(at)
  return Number.isNaN(date.getTime()) || date.toISOString() !== at ? null : { at: date, id }
}

const moneyEvents: Prisma.AuditEventWhereInput = { OR: ACCOUNTANT_AUDIT_TYPE_PREFIXES.map(prefix => ({ type: { startsWith: prefix } })) }

export const isMoneyEventType = (type: string) => ACCOUNTANT_AUDIT_TYPE_PREFIXES.some(prefix => type.startsWith(prefix))

/**
 * The rows a staff member may read with the given filters, as one Prisma where. `privilegedIds` are the ids of all
 * Super Admin and Admin accounts (ignored for a Super Admin). Returns null when the caller may not read the log.
 */
export function auditWhere(actor: StaffActor, filters: Partial<AuditFilters>, privilegedIds: readonly string[]): Prisma.AuditEventWhereInput | null {
  const scope = auditScope(actor)
  if (!scope) return null
  const and: Prisma.AuditEventWhereInput[] = [scope]
  if (actor.role !== 'SUPER_ADMIN' && privilegedIds.length > 0) {
    const ids = [...privilegedIds]
    and.push({ OR: [{ subjectId: null }, { subjectType: 'CUSTOMER' }, { subjectId: { notIn: ids } }] })
    const actorNotPrivileged: Prisma.AuditEventWhereInput = { OR: [{ actorId: null }, { actorType: { not: 'STAFF' } }, { actorId: { notIn: ids } }] }
    and.push({ OR: [actorNotPrivileged, moneyEvents] })
    // Hidden accounts cannot be used as an actor filter: masked rows must not be findable by id.
    if (filters.actorId && ids.includes(filters.actorId)) and.push({ id: { in: [] } })
  }
  if (filters.category) and.push({ category: filters.category })
  if (filters.subjectId) and.push({ subjectId: filters.subjectId })
  if (filters.actorId) and.push({ actorId: filters.actorId })
  if (filters.type) and.push({ type: filters.type })
  if (filters.typePrefix) and.push({ type: { startsWith: filters.typePrefix } })
  if (filters.outcome) and.push({ outcome: filters.outcome })
  if (filters.entityType) and.push({ entityType: filters.entityType })
  if (filters.entityId) and.push({ entityId: filters.entityId })
  if (filters.from || filters.to) and.push({ at: { ...(filters.from ? { gte: new Date(filters.from) } : {}), ...(filters.to ? { lte: new Date(filters.to) } : {}) } })
  return { AND: and }
}

/** Names the caller may see, and every staff actor's current role (fallback for rows without a role snapshot). */
async function lookups(db: Db, current: StaffRequest, rows: readonly AuditEvent[]) {
  const staffIds = new Set<string>()
  const customerIds = new Set<string>()
  for (const row of rows) {
    if (row.actorType === 'STAFF' && row.actorId) staffIds.add(row.actorId)
    if (row.subjectType === 'STAFF' && row.subjectId) staffIds.add(row.subjectId)
    if (row.actorType === 'CUSTOMER' && row.actorId) customerIds.add(row.actorId)
    if (row.subjectType === 'CUSTOMER' && row.subjectId) customerIds.add(row.subjectId)
  }
  const staffRows = staffIds.size ? await db.staffUser.findMany({ where: { id: { in: [...staffIds] } }, select: { id: true, role: true, displayName: true } }) : []
  const visibility = staffVisibilityScope(current.actor)
  const visibleStaff = new Set(
    staffIds.size && visibility
      ? (await db.staffUser.findMany({ where: { AND: [{ id: { in: [...staffIds] } }, visibility] }, select: { id: true } })).map(row => row.id)
      : [],
  )
  visibleStaff.add(current.actor.id)
  const customers = customerScope(current.actor)
  const customerRows =
    customerIds.size && customers && current.permissions.has('customers.view')
      ? await db.customer.findMany({ where: { AND: [{ id: { in: [...customerIds] } }, customers] }, select: { id: true, firstName: true, lastName: true, email: true } })
      : []
  return {
    roleOf: new Map(staffRows.map(row => [row.id, row.role] as const)),
    staffName: new Map(staffRows.filter(row => visibleStaff.has(row.id)).map(row => [row.id, row.displayName] as const)),
    customerName: new Map(customerRows.map(row => [row.id, `${row.firstName} ${row.lastName} <${row.email}>`] as const)),
  }
}

type Lookups = Awaited<ReturnType<typeof lookups>>

function present(current: StaffRequest, row: AuditEvent, names: Lookups, privilegedIds: ReadonlySet<string>) {
  const staffActor = row.actorType === 'STAFF' && row.actorId
  const actorRole: StaffRole | null = staffActor ? (row.actorRole ?? names.roleOf.get(row.actorId!) ?? null) : null
  // Only reachable for money events (auditWhere hides every other event by a privileged account from non-SA callers).
  const actorHidden = Boolean(staffActor && current.actor.role !== 'SUPER_ADMIN' && privilegedIds.has(row.actorId!))
  const nameOf = (type: string | null, id: string | null) =>
    !id ? null : type === 'STAFF' ? (names.staffName.get(id) ?? null) : type === 'CUSTOMER' ? (names.customerName.get(id) ?? null) : null
  return {
    id: row.id,
    at: row.at.toISOString(),
    category: row.category,
    type: row.type,
    outcome: row.outcome,
    actorType: row.actorType,
    actorId: actorHidden ? null : row.actorId,
    actorRole,
    actorHidden,
    actorName: actorHidden ? null : nameOf(row.actorType, row.actorId),
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    subjectName: nameOf(row.subjectType, row.subjectId),
    teamId: row.teamId,
    entityType: row.entityType,
    entityId: row.entityId,
    details: row.details,
  }
}

export type AuditItem = ReturnType<typeof present>

export const CSV_COLUMNS = [
  'at', 'category', 'type', 'outcome', 'actor_type', 'actor_id', 'actor_role', 'actor_name',
  'subject_type', 'subject_id', 'subject_name', 'team_id', 'entity_type', 'entity_id', 'details',
] as const

export function csvRow(item: AuditItem): CsvValue[] {
  return [
    item.at, item.category, item.type, item.outcome, item.actorType, item.actorId, item.actorRole, item.actorName,
    item.subjectType, item.subjectId, item.subjectName, item.teamId, item.entityType, item.entityId, JSON.stringify(item.details ?? {}),
  ]
}

export function registerAdminAuditRoutes(app: FastifyInstance, ctx: AuthContext, guards: Guards): void {
  async function privilegedIdsOf(db: Db, current: StaffRequest): Promise<string[]> {
    if (current.actor.role === 'SUPER_ADMIN') return []
    return (await db.staffUser.findMany({ where: { role: { in: [...PRIVILEGED_ROLES] } }, select: { id: true } })).map(row => row.id)
  }

  function assertCategoryAllowed(current: StaffRequest, category: AuditFilters['category']) {
    // Accountants read payment/invoice events, which are SECURITY events; their scope already limits the rows by type.
    if (category === 'SECURITY' && !current.permissions.has('audit.view_security') && current.actor.role !== 'ACCOUNTANT') {
      throw new ApiError(403, 'forbidden', 'Security events need the audit.view_security permission')
    }
  }

  function whereOrForbidden(current: StaffRequest, filters: Partial<AuditFilters>, privilegedIds: readonly string[]) {
    const where = auditWhere(current.actor, filters, privilegedIds)
    if (!where) throw new ApiError(403, 'forbidden', 'You do not have permission for this action')
    return where
  }

  app.get('/api/admin/audit', async (request, reply) => {
    const current = await guards.staff(request, reply, { permission: 'audit.view' })
    const { before, limit, ...filters } = parseWith(listQuery, request.query)
    assertCategoryAllowed(current, filters.category)
    const privilegedIds = await privilegedIdsOf(ctx.prisma, current)
    const where = whereOrForbidden(current, filters, privilegedIds)
    const page: Prisma.AuditEventWhereInput = before ? { OR: [{ at: { lt: before.at } }, { at: before.at, id: { lt: before.id } }] } : {}
    const rows = await ctx.prisma.auditEvent.findMany({ where: { AND: [where, page] }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: limit + 1 })
    const items = rows.slice(0, limit)
    const names = await lookups(ctx.prisma, current, items)
    const hidden = new Set(privilegedIds)
    return {
      items: items.map(row => present(current, row, names, hidden)),
      nextCursor: rows.length > limit ? encodeCursor(items[items.length - 1]!) : null,
    }
  })

  app.get('/api/admin/audit/types', async (request, reply) => {
    const current = await guards.staff(request, reply, { permission: 'audit.view' })
    parseWith(z.strictObject({}), request.query)
    const where = whereOrForbidden(current, {}, await privilegedIdsOf(ctx.prisma, current))
    const rows = await ctx.prisma.auditEvent.findMany({ where, distinct: ['type'], select: { type: true }, orderBy: { type: 'asc' } })
    return { items: rows.map(row => row.type) }
  })

  app.get('/api/admin/audit/export.csv', async (request, reply) => {
    const current = await guards.staff(request, reply, { permission: 'audit.view' })
    const now = ctx.now()
    if (!current.permissions.has('audit.export')) {
      await recordAudit(ctx.prisma, { at: now, category: 'SECURITY', type: 'audit_exported', outcome: 'denied', actor: { type: 'STAFF', id: current.actor.id, role: current.actor.role }, details: { reason: 'permission' } })
      throw new ApiError(403, 'forbidden', 'You do not have permission for this action')
    }
    if (!isStepUpFresh(current.session, now)) throw new ApiError(403, 'step_up_required', 'Confirm with your authenticator code to continue')
    const filters = parseWith(exportQuery, request.query)
    const from = new Date(filters.from)
    const to = new Date(filters.to)
    if (to.getTime() < from.getTime() || to.getTime() - from.getTime() > EXPORT_MAX_DAYS * DAY_MS) {
      throw new ApiError(400, 'export_range', 'Choose a period of at most one year.')
    }
    const csv = await ctx.prisma.$transaction(
      async tx => {
        const privilegedIds = await privilegedIdsOf(tx, current)
        const where = whereOrForbidden(current, filters, privilegedIds)
        const count = await tx.auditEvent.count({ where })
        if (count > EXPORT_MAX_ROWS) throw new ApiError(422, 'export_too_large', 'Too many events for one export. Narrow the filters.')
        const rows = await tx.auditEvent.findMany({ where, orderBy: [{ at: 'asc' }, { id: 'asc' }] })
        const names = await lookups(tx, current, rows)
        await recordAudit(tx, {
          at: now,
          category: 'SECURITY',
          type: 'audit_exported',
          outcome: 'success',
          actor: { type: 'STAFF', id: current.actor.id, role: current.actor.role },
          details: { ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)), rows: rows.length },
        })
        return toCsvDocument([[...CSV_COLUMNS], ...rows.map(row => csvRow(present(current, row, names, new Set(privilegedIds))))])
      },
      { timeout: 60_000 },
    )
    const day = (value: Date) => value.toISOString().slice(0, 10)
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="nblao-audit-${day(from)}-${day(to)}.csv"`)
      .header('Cache-Control', 'no-store')
      .send(csv)
  })
}
