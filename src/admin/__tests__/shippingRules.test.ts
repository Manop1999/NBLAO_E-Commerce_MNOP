import { describe, expect, it } from 'vitest'
import {
  amountToMinor,
  areaOwner,
  canManageShipping,
  emptyRateForm,
  formatFee,
  gramsToKg,
  kgToGrams,
  minorToAmount,
  previewQuery,
  rateBody,
  rateFormFrom,
  type ShippingRateRow,
  type ShippingZoneRow,
} from '../shippingRules'
import type { StaffViewer } from '../staffRules'

const viewer = (role: StaffViewer['role'], permissions: string[]): StaffViewer => ({ id: 'v', role, permissions })

describe('who sees Admin › Shipping', () => {
  it('needs shipping.manage (Super Admin, Admin)', () => {
    expect(canManageShipping(viewer('ADMIN', ['shipping.manage']))).toBe(true)
    expect(canManageShipping(viewer('MANAGER', ['catalog.view', 'audit.view']))).toBe(false)
    expect(canManageShipping(null)).toBe(false)
  })
})

describe('money and weight in forms', () => {
  it('turns typed amounts into minor units, refusing more decimals than the currency has', () => {
    expect(amountToMinor('25,000', 'LAK')).toBe('25000')
    expect(amountToMinor('25000.5', 'LAK')).toBeNull()
    expect(amountToMinor('12.5', 'USD')).toBe('1250')
    expect(amountToMinor('12.505', 'THB')).toBeNull()
    expect(amountToMinor('-1', 'LAK')).toBeNull()
    expect(amountToMinor('abc', 'LAK')).toBeNull()
  })

  it('shows minor units as typed amounts and as display text', () => {
    expect(minorToAmount('1250', 'USD')).toBe('12.50')
    expect(minorToAmount('5', 'USD')).toBe('0.05')
    expect(minorToAmount('25000', 'LAK')).toBe('25000')
    expect(formatFee('2500000', 'LAK')).toBe('₭2,500,000 LAK')
    expect(formatFee('123456', 'THB')).toBe('฿1,234.56 THB')
    expect(formatFee('0', 'USD')).toBe('$0.00 USD')
  })

  it('takes weights in kg with up to 3 decimals and keeps grams whole', () => {
    expect(kgToGrams('1.5')).toBe(1500)
    expect(kgToGrams('0.001')).toBe(1)
    expect(kgToGrams('')).toBeNull()
    expect(kgToGrams('1.0005')).toBeUndefined()
    expect(kgToGrams('-1')).toBeUndefined()
    expect(gramsToKg(1500)).toBe('1.5')
    expect(gramsToKg(30_000)).toBe('30')
    expect(gramsToKg(1)).toBe('0.001')
    expect(gramsToKg(null)).toBe('')
  })
})

describe('rate form', () => {
  const form = { ...emptyRateForm(), fee: '20,000', weightToKg: '5' }

  it('builds the request body in minor units and grams', () => {
    expect(rateBody(form)).toEqual({ body: { minWeightGrams: 0, maxWeightGrams: 5000, feeMinor: '20000', currency: 'LAK', freeFromMinor: null, validTo: null } })
    expect(rateBody({ ...form, freeFrom: '1,000,000' })).toMatchObject({ body: { freeFromMinor: '1000000' } })
  })

  it('reports the first problem instead of sending a bad value', () => {
    expect(rateBody({ ...form, fee: '' })).toEqual({ problem: 'problemAmount' })
    expect(rateBody({ ...form, fee: '1.5' })).toEqual({ problem: 'problemAmount' })
    expect(rateBody({ ...form, freeFrom: 'x' })).toEqual({ problem: 'problemAmount' })
    expect(rateBody({ ...form, weightToKg: '1.23456' })).toEqual({ problem: 'problemWeight' })
    expect(rateBody({ ...form, weightFromKg: '5', weightToKg: '5' })).toEqual({ problem: 'problemWeightBand' })
    expect(rateBody({ ...form, validFrom: '2027-02-01T00:00', validTo: '2027-01-01T00:00' })).toEqual({ problem: 'problemPeriod' })
  })

  it('round-trips an existing rate through the form', () => {
    const rate: ShippingRateRow = {
      id: 'r1',
      zoneId: 'z1',
      method: 'CARRIER_BRANCH',
      carrierId: 'c1',
      carrier: { code: 'A', name: 'A' },
      minWeightGrams: 2500,
      maxWeightGrams: null,
      feeMinor: '1250',
      currency: 'USD',
      freeFromMinor: '10000',
      validFrom: '2027-01-01T00:00:00.000Z',
      validTo: null,
      sortOrder: 0,
      active: true,
      version: 3,
    }
    const result = rateBody(rateFormFrom(rate))
    expect(result).toMatchObject({ body: { minWeightGrams: 2500, maxWeightGrams: null, feeMinor: '1250', currency: 'USD', freeFromMinor: '10000', validFrom: '2027-01-01T00:00:00.000Z', validTo: null } })
  })
})

describe('zone areas', () => {
  const zone = (id: string, code: string, areas: { province: string; district: string | null }[]): ShippingZoneRow => ({
    id,
    code,
    nameLo: code,
    nameEn: code,
    nameTh: null,
    deliveryEnabled: true,
    carrierEnabled: true,
    isRemote: false,
    sortOrder: 0,
    active: true,
    version: 1,
    rates: [],
    areas: areas.map(area => ({ province: { code: area.province, nameLo: '', nameEn: '' }, district: area.district ? { code: area.district, nameLo: '', nameEn: '' } : null })),
  })
  const zones = [zone('z1', 'CITY', [{ province: '01', district: null }]), zone('z2', 'FAR', [{ province: '01', district: '0105' }])]

  it('names the other zone that already holds an area; a whole province and its districts are separate areas', () => {
    expect(areaOwner(zones, { provinceCode: '01', districtCode: null }, 'z2')).toBe('CITY')
    expect(areaOwner(zones, { provinceCode: '01', districtCode: '0105' }, 'z1')).toBe('FAR')
    expect(areaOwner(zones, { provinceCode: '01', districtCode: '0101' }, 'z2')).toBeNull()
    expect(areaOwner(zones, { provinceCode: '01', districtCode: null }, 'z1')).toBeNull()
  })
})

describe('customer preview query', () => {
  it('sends codes, grams and the subtotal in minor units', () => {
    expect(previewQuery({ provinceCode: '01', districtCode: '0101', weightKg: '2.5', quoteRequired: true, total: '1,000,000', currency: 'LAK' })).toBe(
      'province=01&district=0101&weightGrams=2500&quoteRequired=true&subtotalMinor=1000000&currency=LAK',
    )
    expect(previewQuery({ provinceCode: '01', districtCode: '', weightKg: '', quoteRequired: false, total: '', currency: 'LAK' })).toBe('province=01')
    expect(previewQuery({ provinceCode: '', districtCode: '', weightKg: '', quoteRequired: false, total: '', currency: 'LAK' })).toBeNull()
    expect(previewQuery({ provinceCode: '01', districtCode: '', weightKg: 'x', quoteRequired: false, total: '', currency: 'LAK' })).toBeNull()
  })
})
