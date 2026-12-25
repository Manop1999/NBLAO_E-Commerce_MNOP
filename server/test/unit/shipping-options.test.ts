import { describe, expect, it } from 'vitest'
import { permissionsFor, STAFF_ROLES } from '../../src/auth/roles.ts'
import {
  findZone,
  rangesOverlap,
  ratesClash,
  shippingOptions,
  type CarrierData,
  type OptionsInput,
  type RateData,
  type ShippingSnapshot,
  type ZoneData,
} from '../../src/shipping/options.ts'

const AT = new Date('2027-01-15T03:00:00.000Z')

const zone = (id: string, extra: Partial<ZoneData> = {}): ZoneData => ({
  id,
  code: id.toUpperCase(),
  nameLo: `ເຂດ ${id}`,
  nameEn: `Zone ${id}`,
  nameTh: null,
  deliveryEnabled: true,
  carrierEnabled: true,
  isRemote: false,
  ...extra,
})

let rateSeq = 0
const rate = (extra: Partial<RateData> & Pick<RateData, 'zoneId' | 'method'>): RateData => ({
  id: `r${++rateSeq}`,
  carrierId: null,
  minWeightGrams: 0,
  maxWeightGrams: null,
  feeMinor: 20_000n,
  currency: 'LAK',
  freeFromMinor: null,
  validFrom: new Date('2026-01-01T00:00:00.000Z'),
  validTo: null,
  sortOrder: 0,
  ...extra,
})

const carrier = (id: string, extra: Partial<CarrierData> = {}): CarrierData => ({
  id,
  code: id.toUpperCase(),
  name: `Carrier ${id}`,
  phone: null,
  websiteUrl: null,
  feeCollectedAtBranch: false,
  ...extra,
})

const pickup = {
  code: 'VTE-HQ',
  nameLo: 'ສຳນັກງານໃຫຍ່',
  nameEn: 'Head office',
  nameTh: null,
  addressLo: 'ວຽງຈັນ',
  addressEn: null,
  provinceCode: '01',
  districtCode: '0101',
  phone: null,
  openingHours: null,
  mapUrl: null,
}

const empty = (): ShippingSnapshot => ({ zones: [], areas: [], rates: [], carriers: [], pickupPoints: [], settings: { maxStandardWeightGrams: null, pickupEnabled: true } })

const input = (extra: Partial<OptionsInput> = {}): OptionsInput => ({
  provinceCode: '01',
  districtCode: '0101',
  weightGrams: 1_000,
  quoteRequired: false,
  subtotal: null,
  at: AT,
  ...extra,
})

/** Vientiane Capital as a whole (city) plus district 0105 as a separate remote zone. */
function vientiane(): ShippingSnapshot {
  return {
    ...empty(),
    zones: [zone('city'), zone('remote', { isRemote: true })],
    areas: [
      { zoneId: 'city', provinceCode: '01', districtCode: null },
      { zoneId: 'remote', provinceCode: '01', districtCode: '0105' },
    ],
  }
}

const byMethod = (snapshot: ShippingSnapshot, extra: Partial<OptionsInput> = {}) => shippingOptions(snapshot, input(extra))

describe('findZone', () => {
  it('prefers a district-level area over the whole province', () => {
    const snapshot = vientiane()
    expect(findZone(snapshot, '01', '0105')?.id).toBe('remote')
    expect(findZone(snapshot, '01', '0101')?.id).toBe('city')
    expect(findZone(snapshot, '01', null)?.id).toBe('city')
    expect(findZone(snapshot, '02', '0201')).toBeNull()
  })

  it('ignores areas of zones that are not in the snapshot (switched off)', () => {
    const snapshot = vientiane()
    snapshot.zones = snapshot.zones.filter(item => item.id !== 'remote')
    expect(findZone(snapshot, '01', '0105')?.id).toBe('city')
  })
})

describe('shippingOptions', () => {
  it('with an empty database offers delivery as "contact us" and nothing else', () => {
    const result = byMethod(empty())
    expect(result.zone).toBeNull()
    expect(result.options).toEqual([{ method: 'DELIVERY', status: 'contact' }])
  })

  it('prices delivery from the matching rate and marks the zone', () => {
    const snapshot = vientiane()
    snapshot.rates = [rate({ zoneId: 'remote', method: 'DELIVERY', feeMinor: 50_000n })]
    const result = byMethod(snapshot, { districtCode: '0105' })
    expect(result.zone?.isRemote).toBe(true)
    expect(result.options[0]).toMatchObject({ method: 'DELIVERY', status: 'priced', fee: { minor: 50_000n, currency: 'LAK' } })
  })

  it('offers delivery as "contact us" when the zone has no rate', () => {
    expect(byMethod(vientiane()).options).toEqual([{ method: 'DELIVERY', status: 'contact' }])
  })

  it('hides delivery in a zone where it is switched off', () => {
    const snapshot = vientiane()
    snapshot.zones[0] = zone('city', { deliveryEnabled: false })
    snapshot.rates = [rate({ zoneId: 'city', method: 'DELIVERY' })]
    expect(byMethod(snapshot).options.map(option => option.method)).not.toContain('DELIVERY')
  })

  it('picks the rate of the weight band: min inclusive, max exclusive', () => {
    const snapshot = vientiane()
    snapshot.rates = [
      rate({ zoneId: 'city', method: 'DELIVERY', maxWeightGrams: 5_000, feeMinor: 10_000n }),
      rate({ zoneId: 'city', method: 'DELIVERY', minWeightGrams: 5_000, maxWeightGrams: 20_000, feeMinor: 30_000n }),
    ]
    expect(byMethod(snapshot, { weightGrams: 4_999 }).options[0]?.fee?.minor).toBe(10_000n)
    expect(byMethod(snapshot, { weightGrams: 5_000 }).options[0]?.fee?.minor).toBe(30_000n)
    expect(byMethod(snapshot, { weightGrams: 20_000 }).options[0]).toEqual({ method: 'DELIVERY', status: 'contact' })
  })

  it('uses only rates valid at the given time', () => {
    const snapshot = vientiane()
    snapshot.rates = [
      rate({ zoneId: 'city', method: 'DELIVERY', feeMinor: 10_000n, validTo: new Date('2027-01-01T00:00:00.000Z') }),
      rate({ zoneId: 'city', method: 'DELIVERY', feeMinor: 15_000n, validFrom: new Date('2027-01-01T00:00:00.000Z') }),
      rate({ zoneId: 'city', method: 'DELIVERY', feeMinor: 99_000n, validFrom: new Date('2027-02-01T00:00:00.000Z') }),
    ]
    expect(byMethod(snapshot).options[0]?.fee?.minor).toBe(15_000n)
    expect(byMethod(snapshot, { at: new Date('2026-12-31T23:59:59.000Z') }).options[0]?.fee?.minor).toBe(10_000n)
  })

  it('with an unknown cart weight uses only a rate without a weight band', () => {
    const snapshot = vientiane()
    snapshot.rates = [rate({ zoneId: 'city', method: 'DELIVERY', maxWeightGrams: 5_000 })]
    expect(byMethod(snapshot, { weightGrams: null }).options[0]?.status).toBe('contact')
    snapshot.rates.push(rate({ zoneId: 'city', method: 'DELIVERY', minWeightGrams: 0, maxWeightGrams: null, feeMinor: 40_000n, sortOrder: 1 }))
    expect(byMethod(snapshot, { weightGrams: null }).options[0]).toMatchObject({ status: 'priced', fee: { minor: 40_000n } })
  })

  it('makes shipping free from the threshold, only for a subtotal in the same currency', () => {
    const snapshot = vientiane()
    snapshot.rates = [rate({ zoneId: 'city', method: 'DELIVERY', freeFromMinor: 1_000_000n })]
    expect(byMethod(snapshot, { subtotal: { minor: 999_999n, currency: 'LAK' } }).options[0]?.status).toBe('priced')
    expect(byMethod(snapshot, { subtotal: { minor: 1_000_000n, currency: 'LAK' } }).options[0]).toMatchObject({ status: 'free', fee: { minor: 0n, currency: 'LAK' } })
    expect(byMethod(snapshot, { subtotal: { minor: 5_000_000n, currency: 'USD' } }).options[0]?.status).toBe('priced')
  })

  it('turns heavy carts into "contact us" with an RFQ suggestion, but keeps pickup', () => {
    const snapshot = vientiane()
    snapshot.settings = { maxStandardWeightGrams: 30_000, pickupEnabled: true }
    snapshot.rates = [rate({ zoneId: 'city', method: 'DELIVERY' }), rate({ zoneId: 'city', method: 'CARRIER_BRANCH' })]
    snapshot.carriers = [carrier('a')]
    snapshot.pickupPoints = [pickup]
    const light = byMethod(snapshot, { weightGrams: 30_000 })
    expect(light.quoteRequired).toBe(false)
    expect(light.options.map(option => option.status)).toEqual(['priced', 'priced', 'free'])
    const heavy = byMethod(snapshot, { weightGrams: 30_001 })
    expect(heavy.quoteRequired).toBe(true)
    expect(heavy.options).toEqual([
      { method: 'DELIVERY', status: 'contact', rfqSuggested: true },
      { method: 'CARRIER_BRANCH', status: 'contact', rfqSuggested: true, carrier: snapshot.carriers[0] },
      { method: 'PICKUP', status: 'free', pickupPoints: [pickup] },
    ])
  })

  it('treats a product flagged "shipping quote required" like a heavy cart, even with an unknown weight', () => {
    const snapshot = vientiane()
    snapshot.rates = [rate({ zoneId: 'city', method: 'DELIVERY' })]
    const result = byMethod(snapshot, { quoteRequired: true, weightGrams: null })
    expect(result.quoteRequired).toBe(true)
    expect(result.options).toEqual([{ method: 'DELIVERY', status: 'contact', rfqSuggested: true }])
  })

  it('heavy goods in a zone without delivery still hide delivery', () => {
    const snapshot = vientiane()
    snapshot.zones[0] = zone('city', { deliveryEnabled: false })
    expect(byMethod(snapshot, { quoteRequired: true }).options).toEqual([])
  })

  describe('carrier branch', () => {
    it("uses the carrier's own rate first, then the zone's general rate, then contact", () => {
      const snapshot = vientiane()
      snapshot.carriers = [carrier('a'), carrier('b')]
      snapshot.rates = [
        rate({ zoneId: 'city', method: 'CARRIER_BRANCH', carrierId: 'a', feeMinor: 25_000n }),
        rate({ zoneId: 'city', method: 'CARRIER_BRANCH', carrierId: null, feeMinor: 35_000n }),
      ]
      const options = byMethod(snapshot).options.filter(option => option.method === 'CARRIER_BRANCH')
      expect(options.map(option => [option.carrier?.id, option.status, option.fee?.minor])).toEqual([
        ['a', 'priced', 25_000n],
        ['b', 'priced', 35_000n],
      ])
      snapshot.rates = snapshot.rates.filter(item => item.carrierId !== null)
      const withoutGeneral = byMethod(snapshot).options.filter(option => option.method === 'CARRIER_BRANCH')
      expect(withoutGeneral.map(option => [option.carrier?.id, option.status])).toEqual([
        ['a', 'priced'],
        ['b', 'contact'],
      ])
    })

    it("falls back to the general rate when the carrier's own rate does not cover the weight", () => {
      const snapshot = vientiane()
      snapshot.carriers = [carrier('a')]
      snapshot.rates = [
        rate({ zoneId: 'city', method: 'CARRIER_BRANCH', carrierId: 'a', maxWeightGrams: 2_000, feeMinor: 25_000n }),
        rate({ zoneId: 'city', method: 'CARRIER_BRANCH', carrierId: null, feeMinor: 35_000n }),
      ]
      expect(byMethod(snapshot, { weightGrams: 1_000 }).options[1]?.fee?.minor).toBe(25_000n)
      expect(byMethod(snapshot, { weightGrams: 3_000 }).options[1]?.fee?.minor).toBe(35_000n)
    })

    it('never uses a delivery rate or another zone for a carrier', () => {
      const snapshot = vientiane()
      snapshot.carriers = [carrier('a')]
      snapshot.rates = [rate({ zoneId: 'city', method: 'DELIVERY' }), rate({ zoneId: 'remote', method: 'CARRIER_BRANCH' })]
      expect(byMethod(snapshot).options[1]).toMatchObject({ method: 'CARRIER_BRANCH', status: 'contact' })
    })

    it('is hidden in a zone where carriers are switched off', () => {
      const snapshot = vientiane()
      snapshot.zones[0] = zone('city', { carrierEnabled: false })
      snapshot.carriers = [carrier('a')]
      expect(byMethod(snapshot).options.map(option => option.method)).toEqual(['DELIVERY'])
    })

    it('shows every carrier as "contact us" for an address outside every zone', () => {
      const snapshot = vientiane()
      snapshot.carriers = [carrier('a')]
      const result = byMethod(snapshot, { provinceCode: '09', districtCode: '0901' })
      expect(result.zone).toBeNull()
      expect(result.options.map(option => [option.method, option.status])).toEqual([
        ['DELIVERY', 'contact'],
        ['CARRIER_BRANCH', 'contact'],
      ])
    })

    it('with the fee paid at the branch and no shop rate, the shop charges nothing', () => {
      const snapshot = vientiane()
      snapshot.carriers = [carrier('a', { feeCollectedAtBranch: true })]
      expect(byMethod(snapshot).options[1]).toEqual({ method: 'CARRIER_BRANCH', status: 'free', carrier: snapshot.carriers[0], feeCollectedAtBranch: true })
      snapshot.rates = [rate({ zoneId: 'city', method: 'CARRIER_BRANCH', carrierId: 'a', feeMinor: 5_000n })]
      expect(byMethod(snapshot).options[1]).toMatchObject({ status: 'priced', feeCollectedAtBranch: true, fee: { minor: 5_000n } })
    })
  })

  it('offers free pickup only when pickup is on and a pickup point is active', () => {
    const snapshot = vientiane()
    expect(byMethod(snapshot).options.map(option => option.method)).not.toContain('PICKUP')
    snapshot.pickupPoints = [pickup]
    expect(byMethod(snapshot).options.at(-1)).toEqual({ method: 'PICKUP', status: 'free', pickupPoints: [pickup] })
    snapshot.settings = { ...snapshot.settings, pickupEnabled: false }
    expect(byMethod(snapshot).options.map(option => option.method)).not.toContain('PICKUP')
  })
})

describe('rate overlap', () => {
  const band = (extra: Partial<Parameters<typeof ratesClash>[0]> = {}) => ({
    zoneId: 'city',
    method: 'CARRIER_BRANCH' as const,
    carrierId: 'a' as string | null,
    minWeightGrams: 0,
    maxWeightGrams: 5_000 as number | null,
    validFrom: new Date('2027-01-01T00:00:00.000Z'),
    validTo: null as Date | null,
    ...extra,
  })

  it('treats ranges as half-open', () => {
    expect(rangesOverlap(0, 5, 5, 10)).toBe(false)
    expect(rangesOverlap(0, 6, 5, 10)).toBe(true)
    expect(rangesOverlap(0, null, 100, null)).toBe(true)
    expect(rangesOverlap(10, null, 0, 10)).toBe(false)
  })

  it('clashes only with the same zone, method and carrier group', () => {
    expect(ratesClash(band(), band())).toBe(true)
    expect(ratesClash(band(), band({ carrierId: null }))).toBe(false) // a carrier's own rate and the general rate coexist
    expect(ratesClash(band({ carrierId: null }), band({ carrierId: null }))).toBe(true)
    expect(ratesClash(band(), band({ carrierId: 'b' }))).toBe(false)
    expect(ratesClash(band(), band({ zoneId: 'remote' }))).toBe(false)
    expect(ratesClash(band({ method: 'DELIVERY', carrierId: null }), band({ carrierId: null }))).toBe(false)
  })

  it('needs both the weight bands and the periods to overlap', () => {
    expect(ratesClash(band(), band({ minWeightGrams: 5_000, maxWeightGrams: null }))).toBe(false)
    expect(ratesClash(band({ validTo: new Date('2027-02-01T00:00:00.000Z') }), band({ validFrom: new Date('2027-02-01T00:00:00.000Z') }))).toBe(false)
    expect(ratesClash(band({ validTo: new Date('2027-02-02T00:00:00.000Z') }), band({ validFrom: new Date('2027-02-01T00:00:00.000Z') }))).toBe(true)
  })
})

describe('shipping.manage permission', () => {
  it('belongs to Super Admin and Admin only', () => {
    const holders = STAFF_ROLES.filter(role => permissionsFor(role).has('shipping.manage'))
    expect(holders).toEqual(['SUPER_ADMIN', 'ADMIN'])
  })
})
