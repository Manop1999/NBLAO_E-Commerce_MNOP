/**
 * Shipping options a customer sees for one address and cart (P1-06, data model §11, D-18). Pure: the caller loads
 * the data (only active zones, rates, carriers and pickup points) and passes the time, so every rule is unit-tested.
 *
 * Rules, in order:
 * 1. Zone: a district-level area wins over a whole-province area; no area = no zone.
 * 2. Heavy or bulky goods (a product flagged "shipping quote required", or a cart heavier than the Admin's limit):
 *    DELIVERY and CARRIER_BRANCH become "contact us" with rfqSuggested. PICKUP stays available.
 * 3. DELIVERY: hidden when the zone has it switched off. No zone or no matching rate: "contact us".
 * 4. CARRIER_BRANCH: one option per active carrier, unless the zone has carriers switched off. Fee: the carrier's own
 *    rate first, then the zone's general rate (carrier_id null), then "contact us". When the customer pays the
 *    carrier at the branch and the shop has no rate of its own, the shop charges nothing ("free").
 * 5. PICKUP: free, when pickup is on and at least one pickup point is active.
 * 6. Unknown cart weight: only rates without a weight band (0 to no limit) apply.
 * Free shipping applies only when the goods subtotal is in the rate's currency (conversion is P3-03).
 *
 * The result is for display. At checkout (P3-03) the server recomputes it from the cart and never trusts the browser.
 */

export type FulfilmentMethodName = 'DELIVERY' | 'PICKUP' | 'CARRIER_BRANCH'

export interface ZoneData {
  id: string
  code: string
  nameLo: string
  nameEn: string
  nameTh: string | null
  deliveryEnabled: boolean
  carrierEnabled: boolean
  isRemote: boolean
}

export interface AreaData {
  zoneId: string
  provinceCode: string
  /** null = the whole province. */
  districtCode: string | null
}

export interface RateData {
  id: string
  zoneId: string
  method: FulfilmentMethodName
  carrierId: string | null
  minWeightGrams: number
  maxWeightGrams: number | null
  feeMinor: bigint
  currency: string
  freeFromMinor: bigint | null
  validFrom: Date
  validTo: Date | null
  sortOrder: number
}

export interface CarrierData {
  id: string
  code: string
  name: string
  phone: string | null
  websiteUrl: string | null
  feeCollectedAtBranch: boolean
}

export interface PickupPointData {
  code: string
  nameLo: string
  nameEn: string
  nameTh: string | null
  addressLo: string
  addressEn: string | null
  provinceCode: string
  districtCode: string
  phone: string | null
  openingHours: string | null
  mapUrl: string | null
}

export interface ShippingSettingsData {
  maxStandardWeightGrams: number | null
  pickupEnabled: boolean
}

/** Everything active, as loaded from the database. */
export interface ShippingSnapshot {
  zones: ZoneData[]
  areas: AreaData[]
  rates: RateData[]
  carriers: CarrierData[]
  pickupPoints: PickupPointData[]
  settings: ShippingSettingsData
}

export interface Amount {
  minor: bigint
  currency: string
}

export interface OptionsInput {
  provinceCode: string
  districtCode: string | null
  /** Total cart weight in grams; null when at least one item has no weight. */
  weightGrams: number | null
  /** At least one item is flagged "shipping quote required" (column added in P2-02). */
  quoteRequired: boolean
  /** Goods subtotal, for free shipping. */
  subtotal: Amount | null
  at: Date
}

export type OptionStatus = 'priced' | 'free' | 'contact'

export interface ShippingOption {
  method: FulfilmentMethodName
  status: OptionStatus
  fee?: Amount
  /** Rate that gave the fee (priced or free by threshold). */
  rateId?: string
  carrier?: CarrierData
  feeCollectedAtBranch?: boolean
  pickupPoints?: PickupPointData[]
  /** Heavy or flagged goods: suggest a quotation request (RFQ) instead. */
  rfqSuggested?: boolean
}

export interface OptionsResult {
  zone: ZoneData | null
  /** Heavy or flagged goods. */
  quoteRequired: boolean
  options: ShippingOption[]
}

export function findZone(snapshot: Pick<ShippingSnapshot, 'zones' | 'areas'>, provinceCode: string, districtCode: string | null): ZoneData | null {
  const byId = new Map(snapshot.zones.map(zone => [zone.id, zone]))
  const pick = (area: AreaData | undefined) => (area ? (byId.get(area.zoneId) ?? null) : null)
  if (districtCode) {
    const district = pick(snapshot.areas.find(area => area.provinceCode === provinceCode && area.districtCode === districtCode && byId.has(area.zoneId)))
    if (district) return district
  }
  return pick(snapshot.areas.find(area => area.provinceCode === provinceCode && area.districtCode === null && byId.has(area.zoneId)))
}

const inWeightBand = (rate: RateData, weightGrams: number | null) =>
  weightGrams === null
    ? rate.minWeightGrams === 0 && rate.maxWeightGrams === null
    : weightGrams >= rate.minWeightGrams && (rate.maxWeightGrams === null || weightGrams < rate.maxWeightGrams)

const inPeriod = (rate: RateData, at: Date) => rate.validFrom.getTime() <= at.getTime() && (rate.validTo === null || at.getTime() < rate.validTo.getTime())

/** The rate for one zone, method and carrier group (null = the general rate), or null. */
export function findRate(
  rates: readonly RateData[],
  zoneId: string,
  method: FulfilmentMethodName,
  carrierId: string | null,
  weightGrams: number | null,
  at: Date,
): RateData | null {
  const matching = rates
    .filter(rate => rate.zoneId === zoneId && rate.method === method && rate.carrierId === carrierId && inWeightBand(rate, weightGrams) && inPeriod(rate, at))
    .sort((a, b) => a.sortOrder - b.sortOrder || b.validFrom.getTime() - a.validFrom.getTime() || a.id.localeCompare(b.id))
  return matching[0] ?? null
}

function priced(method: FulfilmentMethodName, rate: RateData, subtotal: Amount | null): ShippingOption {
  const free = rate.freeFromMinor !== null && subtotal !== null && subtotal.currency === rate.currency && subtotal.minor >= rate.freeFromMinor
  if (free || rate.feeMinor === 0n) return { method, status: 'free', fee: { minor: 0n, currency: rate.currency }, rateId: rate.id }
  return { method, status: 'priced', fee: { minor: rate.feeMinor, currency: rate.currency }, rateId: rate.id }
}

export function isQuoteRequired(settings: ShippingSettingsData, input: Pick<OptionsInput, 'quoteRequired' | 'weightGrams'>): boolean {
  if (input.quoteRequired) return true
  const limit = settings.maxStandardWeightGrams
  return limit !== null && input.weightGrams !== null && input.weightGrams > limit
}

export function shippingOptions(snapshot: ShippingSnapshot, input: OptionsInput): OptionsResult {
  const zone = findZone(snapshot, input.provinceCode, input.districtCode)
  const heavy = isQuoteRequired(snapshot.settings, input)
  const options: ShippingOption[] = []

  if (!zone || zone.deliveryEnabled) {
    if (heavy) options.push({ method: 'DELIVERY', status: 'contact', rfqSuggested: true })
    else {
      const rate = zone ? findRate(snapshot.rates, zone.id, 'DELIVERY', null, input.weightGrams, input.at) : null
      options.push(rate ? priced('DELIVERY', rate, input.subtotal) : { method: 'DELIVERY', status: 'contact' })
    }
  }

  if (!zone || zone.carrierEnabled) {
    for (const carrier of snapshot.carriers) {
      const base = { method: 'CARRIER_BRANCH' as const, carrier, ...(carrier.feeCollectedAtBranch ? { feeCollectedAtBranch: true } : {}) }
      if (heavy) {
        options.push({ ...base, status: 'contact', rfqSuggested: true })
        continue
      }
      const rate = zone
        ? (findRate(snapshot.rates, zone.id, 'CARRIER_BRANCH', carrier.id, input.weightGrams, input.at) ??
          findRate(snapshot.rates, zone.id, 'CARRIER_BRANCH', null, input.weightGrams, input.at))
        : null
      if (rate) options.push({ ...priced('CARRIER_BRANCH', rate, input.subtotal), ...base })
      else options.push({ ...base, status: carrier.feeCollectedAtBranch ? 'free' : 'contact' })
    }
  }

  if (snapshot.settings.pickupEnabled && snapshot.pickupPoints.length > 0) {
    options.push({ method: 'PICKUP', status: 'free', pickupPoints: snapshot.pickupPoints })
  }

  return { zone, quoteRequired: heavy, options }
}

/** Two half-open ranges [aFrom, aTo) and [bFrom, bTo) overlap; null = unbounded above. */
export function rangesOverlap(aFrom: number, aTo: number | null, bFrom: number, bTo: number | null): boolean {
  return (bTo === null || aFrom < bTo) && (aTo === null || bFrom < aTo)
}

export interface RateBand {
  zoneId: string
  method: FulfilmentMethodName
  carrierId: string | null
  minWeightGrams: number
  maxWeightGrams: number | null
  validFrom: Date
  validTo: Date | null
}

/**
 * Two active rates clash when they share zone, method and carrier group (null is its own group: a general rate and a
 * carrier's own rate may cover the same band) and both their weight bands and their periods overlap.
 */
export function ratesClash(a: RateBand, b: RateBand): boolean {
  return (
    a.zoneId === b.zoneId &&
    a.method === b.method &&
    a.carrierId === b.carrierId &&
    rangesOverlap(a.minWeightGrams, a.maxWeightGrams, b.minWeightGrams, b.maxWeightGrams) &&
    rangesOverlap(a.validFrom.getTime(), a.validTo?.getTime() ?? null, b.validFrom.getTime(), b.validTo?.getTime() ?? null)
  )
}
