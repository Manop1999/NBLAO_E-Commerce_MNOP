/**
 * Loads the active shipping data for shippingOptions() (options.ts). Only active rows of active zones are read;
 * zones and areas whose province or district is inactive are skipped.
 */
import type { PrismaClient } from '../generated/prisma/client.ts'
import type { Db } from '../auth/context.ts'
import type { PickupPointData, ShippingSnapshot } from './options.ts'

export const pickupPointSelect = {
  code: true,
  nameLo: true,
  nameEn: true,
  nameTh: true,
  addressLo: true,
  addressEn: true,
  phone: true,
  openingHours: true,
  mapUrl: true,
  province: { select: { code: true } },
  district: { select: { code: true } },
} as const

export function toPickupPointData(row: {
  code: string
  nameLo: string
  nameEn: string
  nameTh: string | null
  addressLo: string
  addressEn: string | null
  phone: string | null
  openingHours: string | null
  mapUrl: string | null
  province: { code: string }
  district: { code: string }
}): PickupPointData {
  const { province, district, ...rest } = row
  return { ...rest, provinceCode: province.code, districtCode: district.code }
}

const order = [{ sortOrder: 'asc' as const }, { code: 'asc' as const }]

export async function loadShippingSnapshot(db: Db | PrismaClient): Promise<ShippingSnapshot> {
  const [zones, areas, rates, carriers, pickupPoints, settings] = await Promise.all([
    db.shippingZone.findMany({
      where: { active: true },
      select: { id: true, code: true, nameLo: true, nameEn: true, nameTh: true, deliveryEnabled: true, carrierEnabled: true, isRemote: true },
      orderBy: order,
    }),
    db.shippingZoneArea.findMany({
      where: { zone: { active: true }, province: { active: true }, OR: [{ districtId: null }, { district: { active: true } }] },
      select: { zoneId: true, province: { select: { code: true } }, district: { select: { code: true } } },
    }),
    db.shippingRate.findMany({
      where: { active: true, zone: { active: true }, OR: [{ carrierId: null }, { carrier: { active: true } }] },
      select: {
        id: true,
        zoneId: true,
        method: true,
        carrierId: true,
        minWeightGrams: true,
        maxWeightGrams: true,
        feeMinor: true,
        currency: true,
        freeFromMinor: true,
        validFrom: true,
        validTo: true,
        sortOrder: true,
      },
    }),
    db.carrier.findMany({
      where: { active: true },
      select: { id: true, code: true, name: true, phone: true, websiteUrl: true, feeCollectedAtBranch: true },
      orderBy: order,
    }),
    db.pickupPoint.findMany({ where: { active: true }, select: pickupPointSelect, orderBy: order }),
    db.shippingSettings.findUnique({ where: { id: 1 }, select: { maxStandardWeightGrams: true, pickupEnabled: true } }),
  ])
  return {
    zones,
    areas: areas.map(area => ({ zoneId: area.zoneId, provinceCode: area.province.code, districtCode: area.district?.code ?? null })),
    rates,
    carriers,
    pickupPoints: pickupPoints.map(toPickupPointData),
    settings: settings ?? { maxStandardWeightGrams: null, pickupEnabled: false },
  }
}
