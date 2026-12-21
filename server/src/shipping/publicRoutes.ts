/**
 * Public, read-only shipping API (P1-06). No sign-in. Never cached (`no-store`, the app default): a fee the Admin
 * changes must show at once.
 *
 * - GET /api/shipping/options        options for an address and cart (display only; checkout recomputes, P3-03)
 * - GET /api/shipping/pickup-points  active pickup points
 * - GET /api/shipping/carriers       active carriers
 *
 * Money is `{ minor: "<integer string>", currency, decimals }`, like the catalog. Internal ids stay in the server.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { toPublicPrice, type PublicPrice } from '../catalog/dto.ts'
import { invalidQuery } from '../errors.ts'
import { PLACE_CODE } from '../master/parseFile.ts'
import { shippingOptions, type CarrierData, type ShippingOption, type ShippingSnapshot, type ZoneData } from './options.ts'
import { SHIPPING_CURRENCIES } from './validation.ts'

export interface ShippingReader {
  snapshot(): Promise<ShippingSnapshot>
}

const placeCode = z.string().regex(PLACE_CODE, { message: 'Choose a province or district from the list.' })

const optionsQuery = z
  .strictObject({
    province: placeCode,
    district: placeCode.optional(),
    weightGrams: z.coerce.number().int().min(0).max(100_000_000).optional(),
    quoteRequired: z.enum(['true', 'false', '1', '0']).optional(),
    subtotalMinor: z.string().regex(/^\d{1,18}$/, { message: 'Enter the amount as a whole number of minor units.' }).optional(),
    currency: z.enum(SHIPPING_CURRENCIES).optional(),
  })
  .refine(query => (query.subtotalMinor === undefined) === (query.currency === undefined), {
    message: 'Send the subtotal together with its currency.',
    path: ['currency'],
  })

export interface PublicCarrier {
  code: string
  name: string
  phone: string | null
  websiteUrl: string | null
  feeCollectedAtBranch: boolean
}

const publicCarrier = ({ code, name, phone, websiteUrl, feeCollectedAtBranch }: CarrierData): PublicCarrier => ({ code, name, phone, websiteUrl, feeCollectedAtBranch })
const publicZone = ({ code, nameLo, nameEn, nameTh, isRemote }: ZoneData) => ({ code, nameLo, nameEn, nameTh, isRemote })

function publicOption(option: ShippingOption) {
  const fee: PublicPrice | undefined = option.fee ? toPublicPrice(option.fee.minor, option.fee.currency) : undefined
  return {
    method: option.method,
    status: option.status,
    ...(fee ? { fee } : {}),
    ...(option.carrier ? { carrier: publicCarrier(option.carrier) } : {}),
    ...(option.feeCollectedAtBranch ? { feeCollectedAtBranch: true } : {}),
    ...(option.pickupPoints ? { pickupPoints: option.pickupPoints } : {}),
    ...(option.rfqSuggested ? { rfqSuggested: true } : {}),
  }
}

export function registerShippingPublicRoutes(app: FastifyInstance, reader: ShippingReader, now: () => Date = () => new Date()): void {
  app.get('/api/shipping/options', async request => {
    const parsed = optionsQuery.safeParse(request.query ?? {})
    if (!parsed.success) throw invalidQuery(parsed.error.issues.map(issue => ({ path: issue.path.join('.') || '(query)', message: issue.message })))
    const query = parsed.data
    const result = shippingOptions(await reader.snapshot(), {
      provinceCode: query.province,
      districtCode: query.district ?? null,
      weightGrams: query.weightGrams ?? null,
      quoteRequired: query.quoteRequired === 'true' || query.quoteRequired === '1',
      subtotal: query.subtotalMinor !== undefined && query.currency ? { minor: BigInt(query.subtotalMinor), currency: query.currency } : null,
      at: now(),
    })
    return { zone: result.zone ? publicZone(result.zone) : null, quoteRequired: result.quoteRequired, options: result.options.map(publicOption) }
  })

  app.get('/api/shipping/pickup-points', async () => {
    const snapshot = await reader.snapshot()
    const enabled = snapshot.settings.pickupEnabled
    return { enabled, items: enabled ? snapshot.pickupPoints : [] }
  })

  app.get('/api/shipping/carriers', async () => {
    const snapshot = await reader.snapshot()
    return { items: snapshot.carriers.map(publicCarrier) }
  })
}
