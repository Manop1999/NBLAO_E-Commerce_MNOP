/*
 * Admin › Shipping screen (P1-06): who sees it, the shapes of the API, and the form ↔ API conversions. Money is kept
 * as integer minor units (strings from the API, D-01) and weights as whole grams; the Admin types amounts and kilograms
 * as normal decimal numbers. The server (server/src/shipping/adminRoutes.ts) checks everything again.
 */
import { parseDecimalToMinor } from '../commerce/money'
import type { StaffViewer } from './staffRules'

export type ShippingCurrency = 'LAK' | 'THB' | 'USD'
export type RateMethod = 'DELIVERY' | 'CARRIER_BRANCH'
export type FulfilmentMethod = RateMethod | 'PICKUP'

export const SHIPPING_CURRENCIES: readonly ShippingCurrency[] = ['LAK', 'THB', 'USD']
export const CURRENCY_DECIMALS: Readonly<Record<ShippingCurrency, number>> = { LAK: 0, THB: 2, USD: 2 }
export const CURRENCY_SYMBOLS: Readonly<Record<ShippingCurrency, string>> = { LAK: '₭', THB: '฿', USD: '$' }

export const SHIPPING_CODE = /^[A-Z0-9_-]{1,32}$/

export interface Place {
  code: string
  nameLo: string
  nameEn: string
}

export interface ShippingRateRow {
  id: string
  zoneId: string
  method: RateMethod
  carrierId: string | null
  carrier: { code: string; name: string } | null
  minWeightGrams: number
  maxWeightGrams: number | null
  feeMinor: string
  currency: ShippingCurrency
  freeFromMinor: string | null
  validFrom: string
  validTo: string | null
  sortOrder: number
  active: boolean
  version: number
}

export interface ShippingZoneRow {
  id: string
  code: string
  nameLo: string
  nameEn: string
  nameTh: string | null
  deliveryEnabled: boolean
  carrierEnabled: boolean
  isRemote: boolean
  sortOrder: number
  active: boolean
  version: number
  areas: { province: Place; district: Place | null }[]
  rates: ShippingRateRow[]
}

export interface PickupPointRow {
  id: string
  code: string
  nameLo: string
  nameEn: string
  nameTh: string | null
  addressLo: string
  addressEn: string | null
  province: Place
  district: Place
  phone: string | null
  openingHours: string | null
  mapUrl: string | null
  sortOrder: number
  active: boolean
  version: number
}

export interface CarrierRow {
  id: string
  code: string
  name: string
  phone: string | null
  websiteUrl: string | null
  trackingUrlTemplate: string | null
  feeCollectedAtBranch: boolean
  sortOrder: number
  active: boolean
  version: number
}

export interface ShippingSettingsRow {
  maxStandardWeightGrams: number | null
  pickupEnabled: boolean
  version: number
}

export interface AdminShippingData {
  zones: ShippingZoneRow[]
  pickupPoints: PickupPointRow[]
  carriers: CarrierRow[]
  settings: ShippingSettingsRow | null
}

/** One option of GET /api/shipping/options (customer view). */
export interface PreviewOption {
  method: FulfilmentMethod
  status: 'priced' | 'free' | 'contact'
  fee?: { minor: string; currency: ShippingCurrency; decimals: number }
  carrier?: { code: string; name: string }
  feeCollectedAtBranch?: boolean
  pickupPoints?: { code: string; nameLo: string; nameEn: string }[]
  rfqSuggested?: boolean
}

export interface PreviewResult {
  zone: { code: string; nameLo: string; nameEn: string; isRemote: boolean } | null
  quoteRequired: boolean
  options: PreviewOption[]
}

/** Super Admin and Admin (server: shipping.manage). */
export const canManageShipping = (viewer: StaffViewer | null | undefined) => Boolean(viewer?.permissions.includes('shipping.manage'))

/** "25,000" or "12.50" → minor units as a string; null when invalid or more precise than the currency. */
export function amountToMinor(text: string, currency: ShippingCurrency): string | null {
  const minor = parseDecimalToMinor(text, CURRENCY_DECIMALS[currency])
  return minor === null ? null : String(minor)
}

/** Minor units → plain decimal text for a form field ("1250" USD → "12.50"). */
export function minorToAmount(minor: string, currency: ShippingCurrency): string {
  const decimals = CURRENCY_DECIMALS[currency]
  const digits = minor.replace(/^0+(?=\d)/, '').padStart(decimals + 1, '0')
  return decimals ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : digits
}

/** Minor units → display text with grouping and symbol ("25000" LAK → "₭25,000 LAK"). */
export function formatFee(minor: string, currency: ShippingCurrency): string {
  const [whole = '0', fraction] = minorToAmount(minor, currency).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${CURRENCY_SYMBOLS[currency]}${grouped}${fraction ? `.${fraction}` : ''} ${currency}`
}

/** "1.5" kg → 1500 g; "" → null (no value); undefined when invalid. */
export function kgToGrams(text: string): number | null | undefined {
  if (text.trim() === '') return null
  const grams = parseDecimalToMinor(text, 3)
  return grams === null ? undefined : grams
}

export function gramsToKg(grams: number | null): string {
  if (grams === null) return ''
  const whole = Math.floor(grams / 1000)
  const rest = grams % 1000
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(3, '0').replace(/0+$/, '')}`
}

/** yyyy-mm-ddThh:mm (datetime-local, local time) ↔ ISO. */
export function localToIso(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function isoToLocal(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export interface RateForm {
  method: RateMethod
  carrierId: string
  weightFromKg: string
  weightToKg: string
  fee: string
  currency: ShippingCurrency
  freeFrom: string
  validFrom: string
  validTo: string
}

export type RateProblem = 'problemAmount' | 'problemWeight' | 'problemWeightBand' | 'problemPeriod'

export const emptyRateForm = (): RateForm => ({ method: 'DELIVERY', carrierId: '', weightFromKg: '0', weightToKg: '', fee: '', currency: 'LAK', freeFrom: '', validFrom: '', validTo: '' })

export function rateFormFrom(rate: ShippingRateRow): RateForm {
  return {
    method: rate.method,
    carrierId: rate.carrierId ?? '',
    weightFromKg: gramsToKg(rate.minWeightGrams),
    weightToKg: gramsToKg(rate.maxWeightGrams),
    fee: minorToAmount(rate.feeMinor, rate.currency),
    currency: rate.currency,
    freeFrom: rate.freeFromMinor === null ? '' : minorToAmount(rate.freeFromMinor, rate.currency),
    validFrom: isoToLocal(rate.validFrom),
    validTo: isoToLocal(rate.validTo),
  }
}

/**
 * The request body for a rate form, or the first problem. Delivery never carries a carrier (server CHECK). Empty
 * "valid from" means now (the server's clock) for a new rate and "unchanged" for an existing one.
 */
export function rateBody(form: RateForm): { body: Record<string, unknown> } | { problem: RateProblem } {
  const feeMinor = amountToMinor(form.fee, form.currency)
  const freeFromMinor = form.freeFrom.trim() === '' ? null : amountToMinor(form.freeFrom, form.currency)
  if (feeMinor === null || (freeFromMinor === null && form.freeFrom.trim() !== '')) return { problem: 'problemAmount' }
  const min = kgToGrams(form.weightFromKg)
  const max = kgToGrams(form.weightToKg)
  if (min === undefined || max === undefined) return { problem: 'problemWeight' }
  const minWeightGrams = min ?? 0
  if (max !== null && max <= minWeightGrams) return { problem: 'problemWeightBand' }
  const validFrom = localToIso(form.validFrom)
  const validTo = localToIso(form.validTo)
  if ((form.validFrom && !validFrom) || (form.validTo && !validTo)) return { problem: 'problemPeriod' }
  const start = validFrom ? new Date(validFrom).getTime() : Date.now()
  if (validTo && new Date(validTo).getTime() <= start) return { problem: 'problemPeriod' }
  return {
    body: {
      minWeightGrams,
      maxWeightGrams: max,
      feeMinor,
      currency: form.currency,
      freeFromMinor,
      ...(validFrom ? { validFrom } : {}),
      validTo,
    },
  }
}

export interface AreaChoice {
  provinceCode: string
  districtCode: string | null
}

export const areaKey = (area: AreaChoice) => `${area.provinceCode}/${area.districtCode ?? '*'}`

/** Code of the other zone that already holds this area, or null (whole province vs. district are separate areas). */
export function areaOwner(zones: readonly ShippingZoneRow[], area: AreaChoice, selfZoneId: string): string | null {
  for (const zone of zones) {
    if (zone.id === selfZoneId) continue
    if (zone.areas.some(item => item.province.code === area.provinceCode && (item.district?.code ?? null) === area.districtCode)) return zone.code
  }
  return null
}

/** Query string of the customer preview. */
export function previewQuery(input: { provinceCode: string; districtCode: string; weightKg: string; quoteRequired: boolean; total: string; currency: ShippingCurrency }): string | null {
  if (!input.provinceCode) return null
  const params = new URLSearchParams({ province: input.provinceCode })
  if (input.districtCode) params.set('district', input.districtCode)
  const grams = kgToGrams(input.weightKg)
  if (grams === undefined) return null
  if (grams !== null) params.set('weightGrams', String(grams))
  if (input.quoteRequired) params.set('quoteRequired', 'true')
  if (input.total.trim() !== '') {
    const minor = amountToMinor(input.total, input.currency)
    if (minor === null) return null
    params.set('subtotalMinor', minor)
    params.set('currency', input.currency)
  }
  return params.toString()
}
