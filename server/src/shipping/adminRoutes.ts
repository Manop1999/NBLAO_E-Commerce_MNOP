/**
 * Admin shipping API under /api/admin/shipping (P1-06). Permission `shipping.manage` (Super Admin, Admin). The Admin
 * screen is src/admin/ApiShippingPanel.tsx.
 *
 * - GET   /api/admin/shipping                 everything (active and switched-off rows) in one response
 * - POST  /api/admin/shipping/zones           PATCH /zones/:id     PUT /zones/:id/areas (replaces the area list)
 * - POST  /api/admin/shipping/rates           PATCH /rates/:id
 * - POST  /api/admin/shipping/pickup-points   PATCH /pickup-points/:id
 * - POST  /api/admin/shipping/carriers        PATCH /carriers/:id
 * - PATCH /api/admin/shipping/settings
 *
 * Rules:
 * - Nothing is deleted: switching off is `active: false`. Codes, a rate's zone, method and carrier never change
 *   (switch the rate off and add a new one).
 * - Every change sends the `version` it was based on; a different version means someone else changed it first: 409.
 * - Active rates may not overlap (same zone, method and carrier group, overlapping weight band and period). The check
 *   runs in the transaction that writes, under a lock on the zone row, so two Admins cannot both add a clashing rate.
 * - Every change writes an OPERATIONAL audit event `shipping.*` in the same transaction. Details are flat and never
 *   use a key containing "code" (redactDetails drops those): the zone code is stored as `zone`, and so on.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { FulfilmentMethod, Prisma } from '../generated/prisma/client.ts'
import { recordAudit } from '../auth/audit.ts'
import type { AuthContext, Db } from '../auth/context.ts'
import { parseWith, type Guards, type StaffRequest } from '../auth/http.ts'
import { ApiError } from '../errors.ts'
import { ratesClash, type RateBand } from './options.ts'
import {
  carrierCreateBody,
  carrierUpdateBody,
  idParams,
  pickupCreateBody,
  pickupUpdateBody,
  rateCreateBody,
  rateUpdateBody,
  settingsBody,
  zoneAreasBody,
  zoneCreateBody,
  zoneUpdateBody,
} from './validation.ts'

const zoneNotFound = () => new ApiError(404, 'zone_not_found', 'This shipping zone was not found.')
const rateNotFound = () => new ApiError(404, 'rate_not_found', 'This shipping rate was not found.')
const pickupNotFound = () => new ApiError(404, 'pickup_point_not_found', 'This pickup point was not found.')
const carrierNotFound = () => new ApiError(404, 'carrier_not_found', 'This carrier was not found.')
const unknownCarrier = () => new ApiError(400, 'unknown_carrier', 'This carrier was not found.')
const unknownZone = () => new ApiError(400, 'unknown_zone', 'This shipping zone was not found.')
const unknownProvince = () => new ApiError(400, 'unknown_province', 'This province was not found.')
const unknownDistrict = () => new ApiError(400, 'unknown_district', 'This district was not found.')
const districtNotInProvince = () => new ApiError(400, 'district_not_in_province', 'This district is not in the selected province.')
const duplicateArea = () => new ApiError(400, 'duplicate_area', 'The same area is listed twice.')
const versionConflict = () => new ApiError(409, 'version_conflict', 'This item was changed by someone else. Reload and try again.')
const codeTaken = () => new ApiError(409, 'code_taken', 'This code is already in use.')
const rateOverlap = () => new ApiError(409, 'rate_overlap', 'Another active rate already covers this weight and period.')
const weightBandInvalid = () => new ApiError(400, 'invalid_weight_band', 'The highest weight must be more than the lowest weight.')
const periodInvalid = () => new ApiError(400, 'invalid_period', 'The end date must be after the start date.')
const deliveryWithCarrier = () => new ApiError(400, 'delivery_with_carrier', 'Delivery by NB LAO cannot have a carrier.')
const areaTaken = (issues: { path: string; message: string }[]) =>
  new ApiError(409, 'area_taken', 'This area already belongs to another shipping zone.', issues)

const isUniqueViolation = (error: unknown) => error instanceof Error && 'code' in error && (error as { code?: string }).code === 'P2002'

const placeSelect = { code: true, nameLo: true, nameEn: true } as const
const order = [{ sortOrder: 'asc' as const }, { code: 'asc' as const }]

const zoneInclude = {
  areas: { select: { province: { select: placeSelect }, district: { select: placeSelect } } },
  rates: { include: { carrier: { select: { code: true, name: true } } }, orderBy: [{ method: 'asc' }, { sortOrder: 'asc' }, { minWeightGrams: 'asc' }] },
} satisfies Prisma.ShippingZoneInclude

type ZoneRow = Prisma.ShippingZoneGetPayload<{ include: typeof zoneInclude }>
type RateRow = Prisma.ShippingRateGetPayload<{ include: { carrier: { select: { code: true; name: true } } } }>

const iso = (date: Date | null) => (date ? date.toISOString() : null)

function rateDto(rate: RateRow) {
  return {
    id: rate.id,
    zoneId: rate.zoneId,
    method: rate.method,
    carrierId: rate.carrierId,
    carrier: rate.carrier,
    minWeightGrams: rate.minWeightGrams,
    maxWeightGrams: rate.maxWeightGrams,
    feeMinor: rate.feeMinor.toString(),
    currency: rate.currency,
    freeFromMinor: rate.freeFromMinor?.toString() ?? null,
    validFrom: rate.validFrom.toISOString(),
    validTo: iso(rate.validTo),
    sortOrder: rate.sortOrder,
    active: rate.active,
    version: rate.version,
    updatedAt: rate.updatedAt.toISOString(),
  }
}

function zoneDto(zone: ZoneRow) {
  const { areas, rates, createdAt, updatedAt, updatedById: _updatedBy, ...rest } = zone
  return {
    ...rest,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    areas: areas
      .map(area => ({ province: area.province, district: area.district }))
      .sort((a, b) => a.province.code.localeCompare(b.province.code) || (a.district?.code ?? '').localeCompare(b.district?.code ?? '')),
    rates: rates.map(rateDto),
  }
}

const pickupInclude = { province: { select: placeSelect }, district: { select: placeSelect } } as const
type PickupRow = Prisma.PickupPointGetPayload<{ include: typeof pickupInclude }>
function pickupDto(row: PickupRow) {
  const { provinceId: _p, districtId: _d, updatedById: _u, createdAt, updatedAt, ...rest } = row
  return { ...rest, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() }
}

type CarrierRow = Prisma.CarrierGetPayload<object>
function carrierDto(row: CarrierRow) {
  const { updatedById: _u, createdAt, updatedAt, ...rest } = row
  return { ...rest, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() }
}

/** Audit details value: bigint and dates as text, null kept out by redactDetails. */
function plain(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  return null
}

/**
 * Flat audit details for a change: `changed` (field names) and `<field>_old` / `<field>_new` for each. A null value is
 * shown as "(empty)" so clearing a field stays visible.
 */
export function changeDetails(before: Record<string, unknown>, after: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const changed: string[] = []
  const details: Record<string, unknown> = {}
  for (const field of fields) {
    const oldValue = plain(before[field])
    const newValue = plain(after[field])
    if (oldValue === newValue) continue
    changed.push(field)
    details[`${field}_old`] = oldValue ?? '(empty)'
    details[`${field}_new`] = newValue ?? '(empty)'
  }
  return { changed, ...details }
}

type Compact<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & { [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined> }

/** Only the keys the request sent (undefined = keep the current value). */
function defined<T extends Record<string, unknown>>(value: T): Compact<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Compact<T>
}

async function lockZone(tx: Db, zoneId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "shipping_zones" WHERE "id" = ${zoneId}::uuid FOR UPDATE`
  return rows.length === 1
}

/** Throws rate_overlap when another active rate clashes with `band` (ignoring the rate `selfId`). */
async function assertNoOverlap(tx: Db, band: RateBand, selfId: string | null): Promise<void> {
  const others = await tx.shippingRate.findMany({
    where: { zoneId: band.zoneId, method: band.method as FulfilmentMethod, carrierId: band.carrierId, active: true, ...(selfId ? { id: { not: selfId } } : {}) },
    select: { zoneId: true, method: true, carrierId: true, minWeightGrams: true, maxWeightGrams: true, validFrom: true, validTo: true },
  })
  if (others.some(other => ratesClash(band, other))) throw rateOverlap()
}

function assertBand(band: { minWeightGrams: number; maxWeightGrams: number | null; validFrom: Date; validTo: Date | null }): void {
  if (band.maxWeightGrams !== null && band.maxWeightGrams <= band.minWeightGrams) throw weightBandInvalid()
  if (band.validTo !== null && band.validTo.getTime() <= band.validFrom.getTime()) throw periodInvalid()
}

/** Province and district ids for codes; the district must be in the province. */
async function resolvePlace(db: Db, provinceCode: string, districtCode: string | null): Promise<{ provinceId: string; districtId: string | null }> {
  const province = await db.province.findUnique({ where: { code: provinceCode }, select: { id: true } })
  if (!province) throw unknownProvince()
  if (districtCode === null) return { provinceId: province.id, districtId: null }
  const district = await db.district.findUnique({ where: { code: districtCode }, select: { id: true, provinceId: true } })
  if (!district) throw unknownDistrict()
  if (district.provinceId !== province.id) throw districtNotInProvince()
  return { provinceId: province.id, districtId: district.id }
}

const ZONE_FIELDS = ['nameLo', 'nameEn', 'nameTh', 'deliveryEnabled', 'carrierEnabled', 'isRemote', 'sortOrder', 'active'] as const
const RATE_FIELDS = ['minWeightGrams', 'maxWeightGrams', 'feeMinor', 'currency', 'freeFromMinor', 'validFrom', 'validTo', 'sortOrder', 'active'] as const
const PICKUP_FIELDS = ['nameLo', 'nameEn', 'nameTh', 'addressLo', 'addressEn', 'province', 'district', 'phone', 'openingHours', 'mapUrl', 'sortOrder', 'active'] as const
const CARRIER_FIELDS = ['name', 'phone', 'websiteUrl', 'trackingUrlTemplate', 'feeCollectedAtBranch', 'sortOrder', 'active'] as const

export function registerAdminShippingRoutes(app: FastifyInstance, ctx: AuthContext, guards: Guards): void {
  const guard = (request: FastifyRequest, reply: FastifyReply) => guards.staff(request, reply, { permission: 'shipping.manage' })
  const actorRef = (current: StaffRequest) => ({ type: 'STAFF' as const, id: current.actor.id, role: current.actor.role })
  const audit = (tx: Db, current: StaffRequest, type: string, entity: { type: string; id: string } | null, details: Record<string, unknown>) =>
    recordAudit(tx, { at: ctx.now(), category: 'OPERATIONAL', type, outcome: 'success', actor: actorRef(current), teamId: current.actor.teamId, entity, details })

  /** Runs `work` in a transaction; a unique violation (duplicate code) becomes 409 code_taken. */
  async function write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, onUnique: () => ApiError = codeTaken): Promise<T> {
    try {
      return await ctx.prisma.$transaction(work)
    } catch (error) {
      if (isUniqueViolation(error)) throw onUnique()
      throw error
    }
  }

  async function readAll() {
    const [zones, pickupPoints, carriers, settings] = await Promise.all([
      ctx.prisma.shippingZone.findMany({ include: zoneInclude, orderBy: order }),
      ctx.prisma.pickupPoint.findMany({ include: pickupInclude, orderBy: order }),
      ctx.prisma.carrier.findMany({ orderBy: order }),
      ctx.prisma.shippingSettings.findUnique({ where: { id: 1 } }),
    ])
    return {
      zones: zones.map(zoneDto),
      pickupPoints: pickupPoints.map(pickupDto),
      carriers: carriers.map(carrierDto),
      settings: settings
        ? { maxStandardWeightGrams: settings.maxStandardWeightGrams, pickupEnabled: settings.pickupEnabled, version: settings.version, updatedAt: settings.updatedAt.toISOString() }
        : null,
    }
  }

  app.get('/api/admin/shipping', async (request, reply) => {
    await guard(request, reply)
    return readAll()
  })

  // ---- zones --------------------------------------------------------------------------------------------------------

  app.post('/api/admin/shipping/zones', async (request, reply) => {
    const current = await guard(request, reply)
    const body = parseWith(zoneCreateBody, request.body)
    const zone = await write(async tx => {
      const created = await tx.shippingZone.create({ data: { ...defined(body), updatedById: current.actor.id }, include: zoneInclude })
      await audit(tx, current, 'shipping.zone_created', { type: 'shipping_zone', id: created.id }, {
        zone: created.code,
        nameEn: created.nameEn,
        deliveryEnabled: created.deliveryEnabled,
        carrierEnabled: created.carrierEnabled,
        isRemote: created.isRemote,
      })
      return created
    })
    return reply.code(201).send(zoneDto(zone))
  })

  app.patch('/api/admin/shipping/zones/:id', async (request, reply) => {
    const current = await guard(request, reply)
    const { id } = parseWith(idParams, request.params)
    const { version, ...changes } = parseWith(zoneUpdateBody, request.body)
    const zone = await write(async tx => {
      const before = await tx.shippingZone.findUnique({ where: { id } })
      if (!before) throw zoneNotFound()
      const updated = await tx.shippingZone.updateMany({ where: { id, version }, data: { ...defined(changes), version: { increment: 1 }, updatedById: current.actor.id } })
      if (updated.count !== 1) throw versionConflict()
      const after = await tx.shippingZone.findUniqueOrThrow({ where: { id }, include: zoneInclude })
      await audit(tx, current, 'shipping.zone_changed', { type: 'shipping_zone', id }, { zone: after.code, ...changeDetails(before, after, ZONE_FIELDS) })
      return after
    })
    return zoneDto(zone)
  })

  app.put('/api/admin/shipping/zones/:id/areas', async (request, reply) => {
    const current = await guard(request, reply)
    const { id } = parseWith(idParams, request.params)
    const body = parseWith(zoneAreasBody, request.body)
    const keys = body.areas.map(area => `${area.provinceCode}/${area.districtCode ?? '*'}`)
    if (new Set(keys).size !== keys.length) throw duplicateArea()

    const zone = await write(
      async tx => {
        if (!(await lockZone(tx, id))) throw zoneNotFound()
        const before = await tx.shippingZone.findUniqueOrThrow({ where: { id }, include: zoneInclude })
        if (before.version !== body.version) throw versionConflict()
        const resolved = []
        for (const area of body.areas) resolved.push(await resolvePlace(tx, area.provinceCode, area.districtCode ?? null))

        const taken = await tx.shippingZoneArea.findMany({
          where: {
            zoneId: { not: id },
            OR: resolved.map(area => (area.districtId ? { districtId: area.districtId } : { provinceId: area.provinceId, districtId: null })),
          },
          select: { provinceId: true, districtId: true, zone: { select: { code: true } } },
        })
        if (resolved.length > 0 && taken.length > 0) {
          const issues = resolved.flatMap((area, index) => {
            const other = taken.find(row => (area.districtId ? row.districtId === area.districtId : row.provinceId === area.provinceId && row.districtId === null))
            return other ? [{ path: `areas.${index}`, message: `${keys[index]} → ${other.zone.code}` }] : []
          })
          throw areaTaken(issues)
        }

        await tx.shippingZoneArea.deleteMany({ where: { zoneId: id } })
        if (resolved.length > 0) await tx.shippingZoneArea.createMany({ data: resolved.map(area => ({ zoneId: id, ...area })) })
        await tx.shippingZone.update({ where: { id }, data: { version: { increment: 1 }, updatedById: current.actor.id } })
        const after = await tx.shippingZone.findUniqueOrThrow({ where: { id }, include: zoneInclude })

        const label = (area: ZoneRow['areas'][number]) => (area.district ? `${area.province.code}/${area.district.code}` : area.province.code)
        const oldLabels = new Set(before.areas.map(label))
        const newLabels = new Set(after.areas.map(label))
        await audit(tx, current, 'shipping.zone_areas_changed', { type: 'shipping_zone', id }, {
          zone: after.code,
          areaCountOld: oldLabels.size,
          areaCountNew: newLabels.size,
          added: [...newLabels].filter(item => !oldLabels.has(item)).sort(),
          removed: [...oldLabels].filter(item => !newLabels.has(item)).sort(),
        })
        return after
      },
      () => areaTaken([]),
    )
    return zoneDto(zone)
  })

  // ---- rates --------------------------------------------------------------------------------------------------------

  app.post('/api/admin/shipping/rates', async (request, reply) => {
    const current = await guard(request, reply)
    const body = parseWith(rateCreateBody, request.body)
    const carrierId = body.carrierId ?? null
    if (body.method === 'DELIVERY' && carrierId) throw deliveryWithCarrier()
    const band = {
      zoneId: body.zoneId,
      method: body.method,
      carrierId,
      minWeightGrams: body.minWeightGrams ?? 0,
      maxWeightGrams: body.maxWeightGrams ?? null,
      validFrom: body.validFrom ? new Date(body.validFrom) : ctx.now(),
      validTo: body.validTo ? new Date(body.validTo) : null,
    }
    assertBand(band)
    const rate = await write(async tx => {
      if (!(await lockZone(tx, body.zoneId))) throw unknownZone()
      if (carrierId && !(await tx.carrier.findUnique({ where: { id: carrierId }, select: { id: true } }))) throw unknownCarrier()
      await assertNoOverlap(tx, band, null)
      const created = await tx.shippingRate.create({
        data: {
          ...band,
          feeMinor: BigInt(body.feeMinor),
          currency: body.currency,
          freeFromMinor: body.freeFromMinor ? BigInt(body.freeFromMinor) : null,
          sortOrder: body.sortOrder ?? 0,
          updatedById: current.actor.id,
        },
        include: { carrier: { select: { code: true, name: true } }, zone: { select: { code: true } } },
      })
      await audit(tx, current, 'shipping.rate_created', { type: 'shipping_rate', id: created.id }, {
        zone: created.zone.code,
        method: created.method,
        carrier: created.carrier?.code ?? '(all carriers)',
        minWeightGrams: created.minWeightGrams,
        maxWeightGrams: created.maxWeightGrams,
        feeMinor: created.feeMinor.toString(),
        currency: created.currency,
        freeFromMinor: created.freeFromMinor?.toString(),
        validFrom: created.validFrom.toISOString(),
        validTo: iso(created.validTo),
      })
      return created
    })
    return reply.code(201).send(rateDto(rate))
  })

  app.patch('/api/admin/shipping/rates/:id', async (request, reply) => {
    const current = await guard(request, reply)
    const { id } = parseWith(idParams, request.params)
    const { version, ...input } = parseWith(rateUpdateBody, request.body)
    const changes = defined({
      ...input,
      feeMinor: input.feeMinor === undefined ? undefined : BigInt(input.feeMinor),
      freeFromMinor: input.freeFromMinor === undefined ? undefined : input.freeFromMinor === null ? null : BigInt(input.freeFromMinor),
      validFrom: input.validFrom === undefined ? undefined : new Date(input.validFrom),
      validTo: input.validTo === undefined ? undefined : input.validTo === null ? null : new Date(input.validTo),
    })
    const rate = await write(async tx => {
      const existing = await tx.shippingRate.findUnique({ where: { id }, select: { zoneId: true } })
      if (!existing) throw rateNotFound()
      await lockZone(tx, existing.zoneId)
      const before = await tx.shippingRate.findUniqueOrThrow({ where: { id } })
      if (before.version !== version) throw versionConflict()
      const merged = { ...before, ...changes }
      assertBand(merged)
      if (merged.active) await assertNoOverlap(tx, merged, id)
      const updated = await tx.shippingRate.updateMany({ where: { id, version }, data: { ...changes, version: { increment: 1 }, updatedById: current.actor.id } })
      if (updated.count !== 1) throw versionConflict()
      const after = await tx.shippingRate.findUniqueOrThrow({ where: { id }, include: { carrier: { select: { code: true, name: true } }, zone: { select: { code: true } } } })
      await audit(tx, current, 'shipping.rate_changed', { type: 'shipping_rate', id }, {
        zone: after.zone.code,
        method: after.method,
        carrier: after.carrier?.code ?? '(all carriers)',
        ...changeDetails(before, after, RATE_FIELDS),
      })
      return after
    })
    return rateDto(rate)
  })

  // ---- pickup points ------------------------------------------------------------------------------------------------

  const pickupAudit = (row: PickupRow) => ({ ...row, province: row.province.code, district: row.district.code })

  app.post('/api/admin/shipping/pickup-points', async (request, reply) => {
    const current = await guard(request, reply)
    const { provinceCode, districtCode, ...body } = parseWith(pickupCreateBody, request.body)
    const point = await write(async tx => {
      const place = await resolvePlace(tx, provinceCode, districtCode)
      const created = await tx.pickupPoint.create({
        data: { ...defined(body), provinceId: place.provinceId, districtId: place.districtId!, updatedById: current.actor.id },
        include: pickupInclude,
      })
      await audit(tx, current, 'shipping.pickup_point_created', { type: 'pickup_point', id: created.id }, {
        pickupPoint: created.code,
        nameEn: created.nameEn,
        province: created.province.code,
        district: created.district.code,
      })
      return created
    })
    return reply.code(201).send(pickupDto(point))
  })

  app.patch('/api/admin/shipping/pickup-points/:id', async (request, reply) => {
    const current = await guard(request, reply)
    const { id } = parseWith(idParams, request.params)
    const { version, provinceCode, districtCode, ...changes } = parseWith(pickupUpdateBody, request.body)
    const point = await write(async tx => {
      const before = await tx.pickupPoint.findUnique({ where: { id }, include: pickupInclude })
      if (!before) throw pickupNotFound()
      let place: { provinceId: string; districtId: string | null } | null = null
      if (provinceCode !== undefined || districtCode !== undefined) {
        place = await resolvePlace(tx, provinceCode ?? before.province.code, districtCode ?? before.district.code)
      }
      const data = { ...defined(changes), ...(place ? { provinceId: place.provinceId, districtId: place.districtId! } : {}) }
      const updated = await tx.pickupPoint.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 }, updatedById: current.actor.id } })
      if (updated.count !== 1) throw versionConflict()
      const after = await tx.pickupPoint.findUniqueOrThrow({ where: { id }, include: pickupInclude })
      await audit(tx, current, 'shipping.pickup_point_changed', { type: 'pickup_point', id }, {
        pickupPoint: after.code,
        ...changeDetails(pickupAudit(before), pickupAudit(after), PICKUP_FIELDS),
      })
      return after
    })
    return pickupDto(point)
  })

  // ---- carriers -----------------------------------------------------------------------------------------------------

  app.post('/api/admin/shipping/carriers', async (request, reply) => {
    const current = await guard(request, reply)
    const body = parseWith(carrierCreateBody, request.body)
    const carrier = await write(async tx => {
      const created = await tx.carrier.create({ data: { ...defined(body), updatedById: current.actor.id } })
      await audit(tx, current, 'shipping.carrier_created', { type: 'carrier', id: created.id }, {
        carrier: created.code,
        name: created.name,
        feeCollectedAtBranch: created.feeCollectedAtBranch,
      })
      return created
    })
    return reply.code(201).send(carrierDto(carrier))
  })

  app.patch('/api/admin/shipping/carriers/:id', async (request, reply) => {
    const current = await guard(request, reply)
    const { id } = parseWith(idParams, request.params)
    const { version, ...changes } = parseWith(carrierUpdateBody, request.body)
    const carrier = await write(async tx => {
      const before = await tx.carrier.findUnique({ where: { id } })
      if (!before) throw carrierNotFound()
      const updated = await tx.carrier.updateMany({ where: { id, version }, data: { ...defined(changes), version: { increment: 1 }, updatedById: current.actor.id } })
      if (updated.count !== 1) throw versionConflict()
      const after = await tx.carrier.findUniqueOrThrow({ where: { id } })
      await audit(tx, current, 'shipping.carrier_changed', { type: 'carrier', id }, { carrier: after.code, ...changeDetails(before, after, CARRIER_FIELDS) })
      return after
    })
    return carrierDto(carrier)
  })

  // ---- settings -----------------------------------------------------------------------------------------------------

  app.patch('/api/admin/shipping/settings', async (request, reply) => {
    const current = await guard(request, reply)
    const { version, ...changes } = parseWith(settingsBody, request.body)
    const settings = await write(async tx => {
      const before = await tx.shippingSettings.findUniqueOrThrow({ where: { id: 1 } })
      const updated = await tx.shippingSettings.updateMany({ where: { id: 1, version }, data: { ...defined(changes), version: { increment: 1 }, updatedById: current.actor.id } })
      if (updated.count !== 1) throw versionConflict()
      const after = await tx.shippingSettings.findUniqueOrThrow({ where: { id: 1 } })
      await audit(tx, current, 'shipping.settings_changed', null, changeDetails(before, after, ['maxStandardWeightGrams', 'pickupEnabled']))
      return after
    })
    return { maxStandardWeightGrams: settings.maxStandardWeightGrams, pickupEnabled: settings.pickupEnabled, version: settings.version, updatedAt: settings.updatedAt.toISOString() }
  })
}
