/**
 * Public, read-only master data API (P1-05): provinces, districts, villages and units of measure.
 * No authentication and no write routes. Only active rows are returned, addressed by code (internal ids stay
 * inside the server). Responses may be cached by the browser for an hour: the data changes rarely.
 *
 * An empty village list means "no list for this district yet": address forms then ask for the village as text
 * (decision D-21).
 */
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { PrismaClient } from '../generated/prisma/client.ts'
import { ApiError } from '../errors.ts'
import { PLACE_CODE } from './parseFile.ts'

export interface PlaceItem {
  code: string
  nameLo: string
  nameEn: string
  nameTh: string | null
}
export interface VillageItem {
  code: string | null
  nameLo: string
  nameEn: string | null
  nameTh: string | null
}
export interface UnitItem {
  code: string
  nameLo: string
  nameEn: string
  nameTh: string
  decimals: number
}

export interface MasterReader {
  provinces(): Promise<PlaceItem[]>
  /** null when the province does not exist or is inactive. */
  districts(provinceCode: string): Promise<{ province: PlaceItem; items: PlaceItem[] } | null>
  /** null when the district (or its province) does not exist or is inactive. */
  villages(districtCode: string): Promise<{ district: PlaceItem; items: VillageItem[] } | null>
  units(): Promise<UnitItem[]>
}

const placeSelect = { code: true, nameLo: true, nameEn: true, nameTh: true } as const
const order = [{ sortOrder: 'asc' as const }, { code: 'asc' as const }]

export function createPrismaMasterReader(prisma: PrismaClient): MasterReader {
  return {
    provinces: () => prisma.province.findMany({ where: { active: true }, select: placeSelect, orderBy: order }),
    async districts(provinceCode) {
      const province = await prisma.province.findFirst({ where: { code: provinceCode, active: true }, select: placeSelect })
      if (!province) return null
      const items = await prisma.district.findMany({ where: { province: { code: provinceCode }, active: true }, select: placeSelect, orderBy: order })
      return { province, items }
    },
    async villages(districtCode) {
      const district = await prisma.district.findFirst({ where: { code: districtCode, active: true, province: { active: true } }, select: placeSelect })
      if (!district) return null
      const items = await prisma.village.findMany({
        where: { district: { code: districtCode }, active: true },
        select: placeSelect,
        orderBy: [{ sortOrder: 'asc' }, { nameLo: 'asc' }],
      })
      return { district, items }
    },
    async units() {
      const rows = await prisma.unitOfMeasure.findMany({ where: { active: true }, select: { ...placeSelect, decimals: true }, orderBy: order })
      return rows
    },
  }
}

const provinceNotFound = () => new ApiError(404, 'province_not_found', 'This province was not found.')
const districtNotFound = () => new ApiError(404, 'district_not_found', 'This district was not found.')

const cacheable = (reply: FastifyReply) => reply.header('cache-control', 'public, max-age=3600')

/** Codes are matched as written in the official list (capital letters and digits). */
const validCode = (value: string) => PLACE_CODE.test(value)

export function registerMasterRoutes(app: FastifyInstance, reader: MasterReader): void {
  app.get('/api/master/provinces', async (_request, reply) => {
    cacheable(reply)
    return { items: await reader.provinces() }
  })

  app.get<{ Params: { code: string } }>('/api/master/provinces/:code/districts', async (request, reply) => {
    const code = request.params.code
    const found = validCode(code) ? await reader.districts(code) : null
    if (!found) throw provinceNotFound()
    cacheable(reply)
    return found
  })

  app.get<{ Params: { code: string } }>('/api/master/districts/:code/villages', async (request, reply) => {
    const code = request.params.code
    const found = validCode(code) ? await reader.villages(code) : null
    if (!found) throw districtNotFound()
    cacheable(reply)
    return found
  })

  app.get('/api/master/units', async (_request, reply) => {
    cacheable(reply)
    return { items: await reader.units() }
  })
}
