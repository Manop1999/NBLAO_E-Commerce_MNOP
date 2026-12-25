import { describe, expect, it } from 'vitest'
import { changeDetails } from '../../src/shipping/adminRoutes.ts'
import { redactDetails } from '../../src/auth/audit.ts'
import {
  carrierCreateBody,
  isHttpsUrl,
  pickupCreateBody,
  rateCreateBody,
  rateUpdateBody,
  settingsBody,
  zoneAreasBody,
  zoneCreateBody,
} from '../../src/shipping/validation.ts'

const ZONE_ID = '0b9d7c3e-58b1-4d3a-9a54-0e1f6f1d2a11'
const CARRIER_ID = '5c4e2a1b-7d8f-4e6a-8b9c-1a2b3c4d5e6f'
const messages = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues.map(issue => issue.message) ?? []

describe('shipping request bodies', () => {
  it('accepts codes of capital letters, digits, "_" and "-" only', () => {
    expect(zoneCreateBody.safeParse({ code: 'VTE-CITY_1', nameLo: 'ນະຄອນຫຼວງ', nameEn: 'Capital' }).success).toBe(true)
    for (const code of ['vte', 'VTE CITY', '', 'A'.repeat(33), 'ວຽງ']) {
      expect(zoneCreateBody.safeParse({ code, nameLo: 'x', nameEn: 'x' }).success, code).toBe(false)
    }
  })

  it('needs both Lao and English names, trims them and turns an empty Thai name into null', () => {
    expect(messages(zoneCreateBody.safeParse({ code: 'A', nameLo: '  ', nameEn: 'x' }))).toContain('Enter a name.')
    const parsed = zoneCreateBody.parse({ code: 'A', nameLo: ' ເຂດ ', nameEn: 'Zone', nameTh: '' })
    expect(parsed).toMatchObject({ nameLo: 'ເຂດ', nameTh: null })
  })

  it('takes money only as a string of whole minor units, never a float or a negative amount', () => {
    const base = { zoneId: ZONE_ID, method: 'DELIVERY', currency: 'LAK' }
    expect(rateCreateBody.safeParse({ ...base, feeMinor: '25000' }).success).toBe(true)
    expect(rateCreateBody.safeParse({ ...base, feeMinor: '0' }).success).toBe(true)
    for (const feeMinor of ['-1', '12.5', '1e5', '', 25000, '1'.repeat(16)]) {
      expect(rateCreateBody.safeParse({ ...base, feeMinor }).success, String(feeMinor)).toBe(false)
    }
  })

  it('accepts only LAK, THB and USD', () => {
    const base = { zoneId: ZONE_ID, method: 'DELIVERY', feeMinor: '1' }
    for (const currency of ['LAK', 'THB', 'USD']) expect(rateCreateBody.safeParse({ ...base, currency }).success).toBe(true)
    expect(messages(rateCreateBody.safeParse({ ...base, currency: 'EUR' }))).toContain('Choose LAK, THB or USD.')
  })

  it('refuses a rate for pickup and a delivery rate with a carrier', () => {
    const base = { zoneId: ZONE_ID, feeMinor: '1', currency: 'LAK' }
    expect(messages(rateCreateBody.safeParse({ ...base, method: 'PICKUP' }))).toContain('Pickup is free and has no fee. Choose delivery or carrier.')
    expect(messages(rateCreateBody.safeParse({ ...base, method: 'DELIVERY', carrierId: CARRIER_ID }))).toContain('Delivery by NB LAO cannot have a carrier.')
    expect(rateCreateBody.safeParse({ ...base, method: 'CARRIER_BRANCH', carrierId: CARRIER_ID }).success).toBe(true)
    expect(rateCreateBody.safeParse({ ...base, method: 'CARRIER_BRANCH', carrierId: null }).success).toBe(true)
  })

  it('never lets a rate change its zone, method or carrier', () => {
    for (const key of ['zoneId', 'method', 'carrierId']) {
      expect(rateUpdateBody.safeParse({ version: 1, [key]: key === 'method' ? 'DELIVERY' : ZONE_ID }).success, key).toBe(false)
    }
  })

  it('accepts whole, non-negative weights in grams only', () => {
    const base = { zoneId: ZONE_ID, method: 'DELIVERY', feeMinor: '1', currency: 'LAK' }
    expect(rateCreateBody.safeParse({ ...base, minWeightGrams: 0, maxWeightGrams: 5000 }).success).toBe(true)
    expect(rateCreateBody.safeParse({ ...base, minWeightGrams: -1 }).success).toBe(false)
    expect(rateCreateBody.safeParse({ ...base, maxWeightGrams: 1.5 }).success).toBe(false)
    expect(settingsBody.safeParse({ version: 1, maxStandardWeightGrams: 0 }).success).toBe(false)
    expect(settingsBody.safeParse({ version: 1, maxStandardWeightGrams: null }).success).toBe(true)
  })

  it('accepts https links only, and a tracking link must contain {tracking}', () => {
    expect(isHttpsUrl('https://example.la/track')).toBe(true)
    for (const url of ['http://example.la', 'javascript:alert(1)', 'example.la', 'https://']) expect(isHttpsUrl(url), url).toBe(false)
    const base = { code: 'ANS', name: 'Anousith' }
    expect(carrierCreateBody.safeParse({ ...base, trackingUrlTemplate: 'https://track.example.la/?no={tracking}' }).success).toBe(true)
    expect(messages(carrierCreateBody.safeParse({ ...base, trackingUrlTemplate: 'https://track.example.la/' }))).toContain(
      'The tracking link must contain {tracking} where the tracking number goes.',
    )
    expect(messages(carrierCreateBody.safeParse({ ...base, websiteUrl: 'http://example.la' }))).toContain('Enter a link that starts with https://.')
    expect(carrierCreateBody.parse({ ...base, websiteUrl: '' }).websiteUrl).toBeNull()
    expect(messages(pickupCreateBody.safeParse({ code: 'P1', nameLo: 'x', nameEn: 'x', addressLo: 'x', provinceCode: '01', districtCode: '0101', mapUrl: 'http://maps.example' }))).toContain(
      'Enter a link that starts with https://.',
    )
  })

  it('takes areas as province and district codes from the official list', () => {
    expect(zoneAreasBody.safeParse({ version: 1, areas: [{ provinceCode: '01' }, { provinceCode: '01', districtCode: '0105' }] }).success).toBe(true)
    expect(zoneAreasBody.safeParse({ version: 1, areas: [{ provinceCode: 'vte' }] }).success).toBe(false)
    expect(zoneAreasBody.safeParse({ version: 1, areas: [] }).success).toBe(true)
  })
})

describe('audit details of a change', () => {
  it('lists changed fields with old and new values, flat and kept by redactDetails', () => {
    const details = changeDetails(
      { feeMinor: 20_000n, validTo: null, active: true, nameLo: 'ເກົ່າ' },
      { feeMinor: 25_000n, validTo: new Date('2027-02-01T00:00:00.000Z'), active: true, nameLo: 'ເກົ່າ' },
      ['feeMinor', 'validTo', 'active', 'nameLo'],
    )
    expect(details).toEqual({
      changed: ['feeMinor', 'validTo'],
      feeMinor_old: '20000',
      feeMinor_new: '25000',
      validTo_old: '(empty)',
      validTo_new: '2027-02-01T00:00:00.000Z',
    })
    expect(redactDetails(details)).toEqual(details)
  })
})
