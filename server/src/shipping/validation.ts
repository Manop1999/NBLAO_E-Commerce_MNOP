/**
 * Request bodies of the Admin shipping API (P1-06). Messages are written for people and translated on the frontend
 * (src/authTranslations.ts). Money is sent as a string of integer minor units (D-01): never a float.
 */
import { z } from 'zod'
import { PLACE_CODE } from '../master/parseFile.ts'

export const SHIPPING_CURRENCIES = ['LAK', 'THB', 'USD'] as const
export type ShippingCurrency = (typeof SHIPPING_CURRENCIES)[number]

/** Same rule as the CHECK constraints: 1-32 capital letters, digits, "_" or "-". */
export const SHIPPING_CODE = /^[A-Z0-9_-]{1,32}$/

/** Largest weight accepted, in grams (100 tonnes). */
export const MAX_WEIGHT_GRAMS = 100_000_000

const uuid = z.uuid()
const code = z.string().trim().regex(SHIPPING_CODE, { message: 'Use 1-32 capital letters, digits, "_" or "-" for the code.' })
const name = z.string().trim().min(1, { message: 'Enter a name.' }).max(100, { message: 'Keep the name to 100 characters or fewer.' })
const TOO_LONG = {
  50: { message: 'Keep this to 50 characters or fewer.' },
  100: { message: 'Keep this to 100 characters or fewer.' },
  200: { message: 'Keep this to 200 characters or fewer.' },
  300: { message: 'Keep this to 300 characters or fewer.' },
} as const
const optionalText = (max: keyof typeof TOO_LONG) =>
  z
    .string()
    .trim()
    .max(max, TOO_LONG[max])
    .transform(value => (value === '' ? null : value))
    .nullable()
const httpsUrl = z
  .string()
  .trim()
  .max(500, { message: 'Keep the link to 500 characters or fewer.' })
  .refine(value => value === '' || isHttpsUrl(value), { message: 'Enter a link that starts with https://.' })
  .transform(value => (value === '' ? null : value))
  .nullable()
const trackingUrl = httpsUrl.refine(value => value === null || value.includes('{tracking}'), {
  message: 'The tracking link must contain {tracking} where the tracking number goes.',
})
const placeCode = z.string().regex(PLACE_CODE, { message: 'Choose a province or district from the list.' })
const sortOrder = z.number().int().min(0).max(1_000_000)
const version = z.number().int().min(1)
const weight = z.number().int({ message: 'Enter the weight in whole grams.' }).min(0, { message: 'The weight cannot be negative.' }).max(MAX_WEIGHT_GRAMS)
export const minorAmount = z.string().regex(/^\d{1,15}$/, { message: 'Enter the amount as a whole number of minor units, 0 or more.' })
const isoDate = z.iso.datetime({ message: 'Enter a valid date and time.' })

export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname !== ''
  } catch {
    return false
  }
}

const zoneFields = {
  nameLo: name,
  nameEn: name,
  nameTh: optionalText(100).optional(),
  deliveryEnabled: z.boolean().optional(),
  carrierEnabled: z.boolean().optional(),
  isRemote: z.boolean().optional(),
  sortOrder: sortOrder.optional(),
}
export const zoneCreateBody = z.strictObject({ code, ...zoneFields })
export const zoneUpdateBody = z.strictObject({
  version,
  ...zoneFields,
  nameLo: name.optional(),
  nameEn: name.optional(),
  active: z.boolean().optional(),
})

export const zoneAreasBody = z.strictObject({
  version,
  areas: z
    .array(z.strictObject({ provinceCode: placeCode, districtCode: placeCode.nullable().optional() }))
    .max(500, { message: 'A zone can have at most 500 areas.' }),
})

const rateBand = {
  minWeightGrams: weight.optional(),
  maxWeightGrams: weight.nullable().optional(),
  feeMinor: minorAmount,
  currency: z.enum(SHIPPING_CURRENCIES, { message: 'Choose LAK, THB or USD.' }),
  freeFromMinor: minorAmount.nullable().optional(),
  validFrom: isoDate.optional(),
  validTo: isoDate.nullable().optional(),
  sortOrder: sortOrder.optional(),
}

export const rateCreateBody = z
  .strictObject({
    zoneId: uuid,
    method: z.enum(['DELIVERY', 'CARRIER_BRANCH'], { message: 'Pickup is free and has no fee. Choose delivery or carrier.' }),
    carrierId: uuid.nullable().optional(),
    ...rateBand,
  })
  .refine(body => body.method !== 'DELIVERY' || !body.carrierId, {
    message: 'Delivery by NB LAO cannot have a carrier.',
    path: ['carrierId'],
  })

export const rateUpdateBody = z.strictObject({
  version,
  ...rateBand,
  feeMinor: minorAmount.optional(),
  currency: rateBand.currency.optional(),
  active: z.boolean().optional(),
})

const pickupFields = {
  nameLo: name,
  nameEn: name,
  nameTh: optionalText(100).optional(),
  addressLo: z.string().trim().min(1, { message: 'Enter the address.' }).max(300, { message: 'Keep this to 300 characters or fewer.' }),
  addressEn: optionalText(300).optional(),
  provinceCode: placeCode,
  districtCode: placeCode,
  phone: optionalText(50).optional(),
  openingHours: optionalText(200).optional(),
  mapUrl: httpsUrl.optional(),
  sortOrder: sortOrder.optional(),
}
export const pickupCreateBody = z.strictObject({ code, ...pickupFields })
export const pickupUpdateBody = z.strictObject({
  version,
  ...pickupFields,
  nameLo: name.optional(),
  nameEn: name.optional(),
  addressLo: pickupFields.addressLo.optional(),
  provinceCode: placeCode.optional(),
  districtCode: placeCode.optional(),
  active: z.boolean().optional(),
})

const carrierFields = {
  name,
  phone: optionalText(50).optional(),
  websiteUrl: httpsUrl.optional(),
  trackingUrlTemplate: trackingUrl.optional(),
  feeCollectedAtBranch: z.boolean().optional(),
  sortOrder: sortOrder.optional(),
}
export const carrierCreateBody = z.strictObject({ code, ...carrierFields })
export const carrierUpdateBody = z.strictObject({ version, ...carrierFields, name: name.optional(), active: z.boolean().optional() })

export const settingsBody = z.strictObject({
  version,
  maxStandardWeightGrams: weight.min(1, { message: 'The weight limit must be at least 1 gram.' }).nullable().optional(),
  pickupEnabled: z.boolean().optional(),
})

export const idParams = z.strictObject({ id: uuid })
