/*
 * P1-06: shipping zones, fees, pickup points, carriers and settings. Admin API (src/shipping/adminRoutes.ts) per role,
 * zone areas, rate overlap with carrier groups, versions, CHECK constraints, audit events, and the public options API
 * (src/shipping/publicRoutes.ts) against the real database.
 *
 * Every row this file creates has a code starting with TAG (also its own provinces and districts), and afterAll
 * removes them and restores the shared settings row, so other runs and other files never see them.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, removeStaleFixtures, type Browser } from './authHarness'

const h = createHarness()
const PREFIX = 'ZZSHIP'
const TAG = `${PREFIX}${Math.random().toString(36).slice(2, 7).toUpperCase().padEnd(5, '0')}`
const agents: Record<string, Browser> = {}
const staffIds: Record<string, string> = {}
let auditFrom: Date
let originalSettings: { maxStandardWeightGrams: number | null; pickupEnabled: boolean }

/** Fixture places: province P1 (districts D11, D12) and P2 (district D21). */
const P1 = `${TAG}P1`
const P2 = `${TAG}P2`
const D11 = `${TAG}D11`
const D12 = `${TAG}D12`
const D21 = `${TAG}D21`

type Json = Record<string, unknown>
const ok = (response: { statusCode: number; body: string }, status = 200) => {
  expect(response.statusCode, response.body).toBe(status)
  return JSON.parse(response.body) as Json
}
const errorCode = (response: { body: string }) => (JSON.parse(response.body) as { error: { code: string } }).error.code

async function removeShippingFixtures(where: { startsWith: string; not?: { startsWith: string } }) {
  const codes = { code: where }
  await h.prisma.shippingRate.deleteMany({ where: { OR: [{ zone: codes }, { carrier: codes }] } })
  await h.prisma.shippingZoneArea.deleteMany({ where: { OR: [{ zone: codes }, { province: codes }, { district: codes }] } })
  await h.prisma.shippingZone.deleteMany({ where: codes })
  await h.prisma.pickupPoint.deleteMany({ where: { OR: [codes, { province: codes }, { district: codes }] } })
  await h.prisma.carrier.deleteMany({ where: codes })
  await h.prisma.district.deleteMany({ where: codes })
  await h.prisma.province.deleteMany({ where: codes })
}

const nonFixture = { code: { not: { startsWith: PREFIX } } }

beforeAll(async () => {
  await removeStaleFixtures(h.prisma, h.run)
  await removeShippingFixtures({ startsWith: PREFIX })
  const settings = await h.prisma.shippingSettings.findUniqueOrThrow({ where: { id: 1 } })
  originalSettings = { maxStandardWeightGrams: settings.maxStandardWeightGrams, pickupEnabled: settings.pickupEnabled }
  await h.prisma.shippingSettings.update({ where: { id: 1 }, data: { maxStandardWeightGrams: null, pickupEnabled: true } })

  const p1 = await h.prisma.province.create({ data: { code: P1, nameLo: 'ແຂວງທົດສອບ 1', nameEn: 'Test province 1' } })
  const p2 = await h.prisma.province.create({ data: { code: P2, nameLo: 'ແຂວງທົດສອບ 2', nameEn: 'Test province 2' } })
  await h.prisma.district.createMany({
    data: [
      { code: D11, provinceId: p1.id, nameLo: 'ເມືອງ 11', nameEn: 'District 11' },
      { code: D12, provinceId: p1.id, nameLo: 'ເມືອງ 12', nameEn: 'District 12' },
      { code: D21, provinceId: p2.id, nameLo: 'ເມືອງ 21', nameEn: 'District 21' },
    ],
  })

  // Before signing in: the window moves the clock, which would expire the sessions.
  auditFrom = await h.freshAuditWindow()
  for (const [name, role] of [
    ['sa', 'SUPER_ADMIN'],
    ['admin', 'ADMIN'],
    ['manager', 'MANAGER'],
    ['sales', 'SALES'],
    ['warehouse', 'WAREHOUSE'],
    ['accountant', 'ACCOUNTANT'],
  ] as const) {
    const row = await h.staff(`ship-${name}`, role)
    staffIds[name] = row.id
    agents[name] = (await h.signedInStaff(row.email)).agent
  }
})

afterAll(async () => {
  await removeShippingFixtures({ startsWith: TAG })
  await h.prisma.shippingSettings.update({ where: { id: 1 }, data: originalSettings })
  await h.cleanup()
})

const options = async (query: string) => {
  const response = await h.app.inject({ method: 'GET', url: `/api/shipping/options?${query}` })
  return { response, body: ok(response) as { zone: Json | null; quoteRequired: boolean; options: Json[] } }
}

describe('shipping: nothing is seeded (P1-06)', () => {
  it('has no zone, rate, pickup point or carrier besides the fixtures of this file, and one settings row', async () => {
    expect(await h.prisma.shippingZone.count({ where: nonFixture })).toBe(0)
    expect(await h.prisma.shippingRate.count({ where: { zone: nonFixture } })).toBe(0)
    expect(await h.prisma.pickupPoint.count({ where: nonFixture })).toBe(0)
    expect(await h.prisma.carrier.count({ where: nonFixture })).toBe(0)
    expect(await h.prisma.shippingSettings.count()).toBe(1)
  })

  it('the public options API answers "contact us" without sign-in and is never cached', async () => {
    const { response, body } = await options(`province=${P1}&district=${D11}&weightGrams=1000`)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(body).toEqual({ zone: null, quoteRequired: false, options: [{ method: 'DELIVERY', status: 'contact' }] })
    const carriers = await h.app.inject({ method: 'GET', url: '/api/shipping/carriers' })
    expect(ok(carriers)).toEqual({ items: [] })
    expect(ok(await h.app.inject({ method: 'GET', url: '/api/shipping/pickup-points' }))).toEqual({ enabled: true, items: [] })
  })

  it('rejects bad query values', async () => {
    for (const query of ['', 'province=bad code', `province=${P1}&weightGrams=-1`, `province=${P1}&subtotalMinor=100`, `province=${P1}&currency=EUR&subtotalMinor=1`, `province=${P1}&x=1`]) {
      const response = await h.app.inject({ method: 'GET', url: `/api/shipping/options?${query}` })
      expect(response.statusCode, query).toBe(400)
      expect(errorCode(response)).toBe('invalid_query')
    }
  })
})

describe('shipping admin: permissions', () => {
  it('needs sign-in', async () => {
    expect((await h.browser().get('/api/admin/shipping')).statusCode).toBe(401)
  })

  it('Manager, Sales, Warehouse and Accountant get 403 on every read and write', async () => {
    for (const name of ['manager', 'sales', 'warehouse', 'accountant']) {
      const agent = agents[name]!
      expect((await agent.get('/api/admin/shipping')).statusCode, name).toBe(403)
      expect((await agent.post('/api/admin/shipping/zones', { code: `${TAG}-X`, nameLo: 'x', nameEn: 'x' })).statusCode, name).toBe(403)
      expect((await agent.post('/api/admin/shipping/carriers', { code: `${TAG}-X`, name: 'x' })).statusCode, name).toBe(403)
      expect((await agent.patch('/api/admin/shipping/settings', { version: 1, pickupEnabled: false })).statusCode, name).toBe(403)
      expect((await agent.put(`/api/admin/shipping/zones/${randomUUID()}/areas`, { version: 1, areas: [] })).statusCode, name).toBe(403)
    }
    expect(await h.prisma.shippingZone.count({ where: { code: `${TAG}-X` } })).toBe(0)
  })

  it('Super Admin and Admin can read everything', async () => {
    for (const name of ['sa', 'admin']) {
      const body = ok(await agents[name]!.get('/api/admin/shipping'))
      expect(body).toHaveProperty('zones')
      expect(body).toHaveProperty('settings.version')
    }
  })
})

const ids: Record<string, string> = {}
const versions: Record<string, number> = {}

describe('shipping admin: zones and areas', () => {
  it('creates zones (Super Admin and Admin), refuses a duplicate code', async () => {
    const city = ok(await agents.sa!.post('/api/admin/shipping/zones', { code: `${TAG}-CITY`, nameLo: 'ໃນເມືອງ', nameEn: 'City', deliveryEnabled: true }), 201)
    expect(city).toMatchObject({ code: `${TAG}-CITY`, deliveryEnabled: true, carrierEnabled: true, isRemote: false, active: true, version: 1, areas: [], rates: [] })
    const remote = ok(await agents.admin!.post('/api/admin/shipping/zones', { code: `${TAG}-FAR`, nameLo: 'ຫ່າງໄກ', nameEn: 'Remote', isRemote: true }), 201)
    ids.city = city.id as string
    ids.remote = remote.id as string
    versions.city = 1
    versions.remote = 1
    const duplicate = await agents.admin!.post('/api/admin/shipping/zones', { code: `${TAG}-CITY`, nameLo: 'x', nameEn: 'x' })
    expect(duplicate.statusCode).toBe(409)
    expect(errorCode(duplicate)).toBe('code_taken')
  })

  it('sets areas: whole province, or districts; a district must be in its province', async () => {
    const set = ok(await agents.admin!.put(`/api/admin/shipping/zones/${ids.city}/areas`, { version: versions.city, areas: [{ provinceCode: P1 }] }))
    expect(set.areas).toEqual([{ province: { code: P1, nameLo: 'ແຂວງທົດສອບ 1', nameEn: 'Test province 1' }, district: null }])
    versions.city = set.version as number
    expect(versions.city).toBe(2)

    const remote = ok(await agents.admin!.put(`/api/admin/shipping/zones/${ids.remote}/areas`, { version: versions.remote, areas: [{ provinceCode: P1, districtCode: D12 }, { provinceCode: P2, districtCode: D21 }] }))
    versions.remote = remote.version as number

    const wrong = await agents.admin!.put(`/api/admin/shipping/zones/${ids.remote}/areas`, { version: versions.remote, areas: [{ provinceCode: P2, districtCode: D11 }] })
    expect(wrong.statusCode).toBe(400)
    expect(errorCode(wrong)).toBe('district_not_in_province')
    const unknown = await agents.admin!.put(`/api/admin/shipping/zones/${ids.remote}/areas`, { version: versions.remote, areas: [{ provinceCode: `${TAG}P9` }] })
    expect(errorCode(unknown)).toBe('unknown_province')
    const twice = await agents.admin!.put(`/api/admin/shipping/zones/${ids.remote}/areas`, { version: versions.remote, areas: [{ provinceCode: P2 }, { provinceCode: P2 }] })
    expect(errorCode(twice)).toBe('duplicate_area')
  })

  it('an area belongs to one zone only (whole province and district alike)', async () => {
    const province = await agents.admin!.put(`/api/admin/shipping/zones/${ids.remote}/areas`, { version: versions.remote, areas: [{ provinceCode: P1 }] })
    expect(province.statusCode).toBe(409)
    expect(errorCode(province)).toBe('area_taken')
    expect(JSON.parse(province.body).error.issues[0].message).toContain(`${TAG}-CITY`)
    const district = await agents.admin!.put(`/api/admin/shipping/zones/${ids.city}/areas`, { version: versions.city, areas: [{ provinceCode: P1 }, { provinceCode: P2, districtCode: D21 }] })
    expect(errorCode(district)).toBe('area_taken')
    // The database refuses it too, even without the server check.
    const zone = await h.prisma.shippingZone.findUniqueOrThrow({ where: { id: ids.city! } })
    const p1 = await h.prisma.province.findUniqueOrThrow({ where: { code: P1 } })
    await expect(h.prisma.shippingZoneArea.create({ data: { zoneId: ids.remote!, provinceId: p1.id, districtId: null } })).rejects.toThrow()
    expect(zone.version).toBe(versions.city)
  })

  it('refuses a stale version with 409 and changes nothing', async () => {
    const stale = await agents.admin!.patch(`/api/admin/shipping/zones/${ids.city}`, { version: 1, nameEn: 'Changed' })
    expect(stale.statusCode).toBe(409)
    expect(errorCode(stale)).toBe('version_conflict')
    const staleAreas = await agents.admin!.put(`/api/admin/shipping/zones/${ids.city}/areas`, { version: 1, areas: [] })
    expect(errorCode(staleAreas)).toBe('version_conflict')
    expect((await h.prisma.shippingZone.findUniqueOrThrow({ where: { id: ids.city! } })).nameEn).toBe('City')
    const updated = ok(await agents.admin!.patch(`/api/admin/shipping/zones/${ids.city}`, { version: versions.city, nameTh: 'ในเมือง' }))
    versions.city = updated.version as number
    expect(updated).toMatchObject({ nameTh: 'ในเมือง', version: 3 })
    expect(errorCode(await agents.admin!.patch(`/api/admin/shipping/zones/${randomUUID()}`, { version: 1, nameEn: 'x' }))).toBe('zone_not_found')
  })
})

describe('shipping admin: carriers and rates', () => {
  it('creates carriers; a tracking link must be https with {tracking}', async () => {
    const a = ok(await agents.admin!.post('/api/admin/shipping/carriers', { code: `${TAG}-A`, name: 'Carrier A', trackingUrlTemplate: 'https://track.example.test/?no={tracking}' }), 201)
    const b = ok(await agents.admin!.post('/api/admin/shipping/carriers', { code: `${TAG}-B`, name: 'Carrier B', feeCollectedAtBranch: true }), 201)
    ids.carrierA = a.id as string
    ids.carrierB = b.id as string
    versions.carrierB = b.version as number
    expect((await agents.admin!.post('/api/admin/shipping/carriers', { code: `${TAG}-C`, name: 'C', trackingUrlTemplate: 'https://track.example.test/' })).statusCode).toBe(400)
  })

  it('refuses a delivery rate with a carrier, a pickup rate, an unknown carrier or zone, and a bad weight band', async () => {
    const base = { zoneId: ids.city, feeMinor: '20000', currency: 'LAK' }
    const deliveryCarrier = await agents.admin!.post('/api/admin/shipping/rates', { ...base, method: 'DELIVERY', carrierId: ids.carrierA })
    expect(deliveryCarrier.statusCode).toBe(400)
    expect(JSON.parse(deliveryCarrier.body).error.issues[0].message).toBe('Delivery by NB LAO cannot have a carrier.')
    expect((await agents.admin!.post('/api/admin/shipping/rates', { ...base, method: 'PICKUP' })).statusCode).toBe(400)
    expect(errorCode(await agents.admin!.post('/api/admin/shipping/rates', { ...base, method: 'CARRIER_BRANCH', carrierId: randomUUID() }))).toBe('unknown_carrier')
    expect(errorCode(await agents.admin!.post('/api/admin/shipping/rates', { ...base, zoneId: randomUUID(), method: 'DELIVERY' }))).toBe('unknown_zone')
    expect(errorCode(await agents.admin!.post('/api/admin/shipping/rates', { ...base, method: 'DELIVERY', minWeightGrams: 5000, maxWeightGrams: 5000 }))).toBe('invalid_weight_band')
    expect(
      errorCode(await agents.admin!.post('/api/admin/shipping/rates', { ...base, method: 'DELIVERY', validFrom: '2027-02-01T00:00:00.000Z', validTo: '2027-01-01T00:00:00.000Z' })),
    ).toBe('invalid_period')
  })

  it("a carrier's own rate and the general rate may cover the same band; two rates of one group may not", async () => {
    const base = { zoneId: ids.city, method: 'CARRIER_BRANCH', currency: 'LAK', minWeightGrams: 0, maxWeightGrams: 5000 }
    const own = ok(await agents.admin!.post('/api/admin/shipping/rates', { ...base, carrierId: ids.carrierA, feeMinor: '25000' }), 201)
    const general = ok(await agents.admin!.post('/api/admin/shipping/rates', { ...base, carrierId: null, feeMinor: '35000' }), 201)
    expect(own).toMatchObject({ carrierId: ids.carrierA, feeMinor: '25000', carrier: { code: `${TAG}-A` } })
    expect(general).toMatchObject({ carrierId: null, feeMinor: '35000' })
    ids.ownRate = own.id as string
    versions.ownRate = own.version as number

    const clashOwn = await agents.admin!.post('/api/admin/shipping/rates', { ...base, carrierId: ids.carrierA, feeMinor: '1', minWeightGrams: 4000, maxWeightGrams: 8000 })
    expect(clashOwn.statusCode).toBe(409)
    expect(errorCode(clashOwn)).toBe('rate_overlap')
    expect(errorCode(await agents.admin!.post('/api/admin/shipping/rates', { ...base, feeMinor: '1' }))).toBe('rate_overlap')
    // Another carrier, the next band, or a delivery rate do not clash.
    ok(await agents.admin!.post('/api/admin/shipping/rates', { ...base, carrierId: ids.carrierB, feeMinor: '5000' }), 201)
    ok(await agents.admin!.post('/api/admin/shipping/rates', { ...base, carrierId: ids.carrierA, feeMinor: '45000', minWeightGrams: 5000, maxWeightGrams: null }), 201)
    const delivery = ok(await agents.admin!.post('/api/admin/shipping/rates', { zoneId: ids.city, method: 'DELIVERY', feeMinor: '20000', currency: 'LAK', freeFromMinor: '1000000' }), 201)
    ids.deliveryRate = delivery.id as string
    versions.deliveryRate = delivery.version as number
  })

  it('checks overlap again when a rate is changed or switched back on, and refuses a stale version', async () => {
    const off = ok(await agents.admin!.patch(`/api/admin/shipping/rates/${ids.ownRate}`, { version: versions.ownRate, active: false }))
    versions.ownRate = off.version as number
    const replacement = ok(
      await agents.admin!.post('/api/admin/shipping/rates', { zoneId: ids.city, method: 'CARRIER_BRANCH', carrierId: ids.carrierA, currency: 'LAK', feeMinor: '27000', maxWeightGrams: 5000 }),
      201,
    )
    const backOn = await agents.admin!.patch(`/api/admin/shipping/rates/${ids.ownRate}`, { version: versions.ownRate, active: true })
    expect(errorCode(backOn)).toBe('rate_overlap')
    const widen = await agents.admin!.patch(`/api/admin/shipping/rates/${replacement.id}`, { version: replacement.version, maxWeightGrams: 6000 })
    expect(errorCode(widen)).toBe('rate_overlap')
    expect(errorCode(await agents.admin!.patch(`/api/admin/shipping/rates/${replacement.id}`, { version: 99, feeMinor: '1' }))).toBe('version_conflict')
    const fee = ok(await agents.admin!.patch(`/api/admin/shipping/rates/${replacement.id}`, { version: replacement.version, feeMinor: '26000' }))
    expect(fee).toMatchObject({ feeMinor: '26000', version: 2 })
    ids.replacementRate = replacement.id as string
  })

  it('the database refuses a delivery rate with a carrier and other invalid rows (CHECK constraints)', async () => {
    const insertRate = (method: string, carrier: string | null, fee: number, currency: string) =>
      h.prisma.$executeRawUnsafe(
        `INSERT INTO "shipping_rates" ("id", "zone_id", "method", "carrier_id", "fee_minor", "currency", "updated_at") VALUES ($1::uuid, $2::uuid, $3::"FulfilmentMethod", $4::uuid, $5, $6, now())`,
        randomUUID(),
        ids.remote,
        method,
        carrier,
        fee,
        currency,
      )
    await expect(insertRate('DELIVERY', ids.carrierA!, 1, 'LAK')).rejects.toThrow(/shipping_rates_delivery_no_carrier/)
    await expect(insertRate('PICKUP', null, 0, 'LAK')).rejects.toThrow(/shipping_rates_method_has_rate/)
    await expect(insertRate('DELIVERY', null, -1, 'LAK')).rejects.toThrow(/shipping_rates_fee_nonnegative/)
    await expect(insertRate('DELIVERY', null, 1, 'EUR')).rejects.toThrow(/shipping_rates_currency_supported/)
    await expect(
      h.prisma.$executeRawUnsafe(`INSERT INTO "shipping_zones" ("id", "code", "name_lo", "name_en", "updated_at") VALUES ($1::uuid, 'lower', 'x', 'x', now())`, randomUUID()),
    ).rejects.toThrow(/shipping_zones_code_format/)
    await expect(
      h.prisma.$executeRawUnsafe(`UPDATE "carriers" SET "tracking_url_template" = 'https://x.example.test/' WHERE "id" = $1::uuid`, ids.carrierA),
    ).rejects.toThrow(/carriers_tracking_url_template/)
    await expect(h.prisma.$executeRawUnsafe(`INSERT INTO "shipping_settings" ("id", "updated_at") VALUES (2, now())`)).rejects.toThrow(/shipping_settings_single_row/)
  })
})

describe('shipping admin: pickup points and settings', () => {
  it('creates a pickup point in a real district of its province; map links must be https', async () => {
    const point = ok(
      await agents.admin!.post('/api/admin/shipping/pickup-points', { code: `${TAG}-HQ`, nameLo: 'ສຳນັກງານ', nameEn: 'Office', addressLo: 'ບ້ານ 1', provinceCode: P1, districtCode: D11, mapUrl: 'https://maps.example.test/1' }),
      201,
    )
    expect(point).toMatchObject({ code: `${TAG}-HQ`, province: { code: P1 }, district: { code: D11 }, active: true })
    ids.pickup = point.id as string
    versions.pickup = point.version as number
    const wrong = await agents.admin!.post('/api/admin/shipping/pickup-points', { code: `${TAG}-X`, nameLo: 'x', nameEn: 'x', addressLo: 'x', provinceCode: P2, districtCode: D11 })
    expect(errorCode(wrong)).toBe('district_not_in_province')
    expect((await agents.admin!.post('/api/admin/shipping/pickup-points', { code: `${TAG}-Y`, nameLo: 'x', nameEn: 'x', addressLo: 'x', provinceCode: P1, districtCode: D11, mapUrl: 'http://x' })).statusCode).toBe(400)
  })

  it('changes settings with a version', async () => {
    const current = ok(await agents.admin!.get('/api/admin/shipping')).settings as { version: number }
    const changed = ok(await agents.admin!.patch('/api/admin/shipping/settings', { version: current.version, maxStandardWeightGrams: 30000 }))
    expect(changed).toMatchObject({ maxStandardWeightGrams: 30000, pickupEnabled: true, version: current.version + 1 })
    versions.settings = changed.version as number
    expect(errorCode(await agents.admin!.patch('/api/admin/shipping/settings', { version: current.version, pickupEnabled: false }))).toBe('version_conflict')
  })
})

describe('shipping: public options with data', () => {
  it('prices delivery and each carrier: own rate, then the general rate; pickup is free', async () => {
    const { body } = await options(`province=${P1}&district=${D11}&weightGrams=1000`)
    expect(body.zone).toEqual({ code: `${TAG}-CITY`, nameLo: 'ໃນເມືອງ', nameEn: 'City', nameTh: 'ในเมือง', isRemote: false })
    const summary = body.options.map(option => [option.method, (option.carrier as Json | undefined)?.code ?? null, option.status, (option.fee as Json | undefined)?.minor ?? null])
    expect(summary).toEqual([
      ['DELIVERY', null, 'priced', '20000'],
      ['CARRIER_BRANCH', `${TAG}-A`, 'priced', '26000'],
      ['CARRIER_BRANCH', `${TAG}-B`, 'priced', '5000'],
      ['PICKUP', null, 'free', null],
    ])
    expect(body.options[0]!.fee).toEqual({ minor: '20000', currency: 'LAK', decimals: 0 })
    expect(body.options[2]!.feeCollectedAtBranch).toBe(true)
    expect((body.options[3]!.pickupPoints as Json[])[0]).toMatchObject({ code: `${TAG}-HQ`, provinceCode: P1, districtCode: D11 })
    expect(JSON.stringify(body)).not.toMatch(/"id"|zoneId|carrierId/)
  })

  it('falls back to the general carrier rate above the own band, and gives free delivery from the threshold', async () => {
    const heavier = await options(`province=${P1}&district=${D11}&weightGrams=6000`)
    expect(heavier.body.options.find(option => (option.carrier as Json | undefined)?.code === `${TAG}-A`)).toMatchObject({ status: 'priced', fee: { minor: '45000' } })
    expect(heavier.body.options.find(option => (option.carrier as Json | undefined)?.code === `${TAG}-B`)).toMatchObject({ status: 'free', feeCollectedAtBranch: true })
    const free = await options(`province=${P1}&district=${D11}&weightGrams=1000&subtotalMinor=1000000&currency=LAK`)
    expect(free.body.options[0]).toEqual({ method: 'DELIVERY', status: 'free', fee: { minor: '0', currency: 'LAK', decimals: 0 } })
  })

  it('hides delivery in a zone where it is off (the remote zone), shows contact for carriers without rates', async () => {
    const { body } = await options(`province=${P1}&district=${D12}&weightGrams=1000`)
    expect(body.zone).toMatchObject({ code: `${TAG}-FAR`, isRemote: true })
    expect(body.options.map(option => [option.method, option.status])).toEqual([
      ['CARRIER_BRANCH', 'contact'],
      ['CARRIER_BRANCH', 'free'],
      ['PICKUP', 'free'],
    ])
  })

  it('heavy or flagged carts become "contact us" with an RFQ suggestion', async () => {
    for (const query of ['weightGrams=30001', 'weightGrams=10&quoteRequired=true']) {
      const { body } = await options(`province=${P1}&district=${D11}&${query}`)
      expect(body.quoteRequired, query).toBe(true)
      expect(body.options.filter(option => option.method !== 'PICKUP').every(option => option.status === 'contact' && option.rfqSuggested === true), query).toBe(true)
      expect(body.options.at(-1)).toMatchObject({ method: 'PICKUP', status: 'free' })
    }
  })

  it('a switched-off carrier or zone disappears at once', async () => {
    ok(await agents.admin!.patch(`/api/admin/shipping/carriers/${ids.carrierB}`, { version: versions.carrierB, active: false }))
    const carriers = ok(await h.app.inject({ method: 'GET', url: '/api/shipping/carriers' })) as { items: Json[] }
    expect(carriers.items.map(item => item.code)).toEqual([`${TAG}-A`])
    const zoneOff = ok(await agents.admin!.patch(`/api/admin/shipping/zones/${ids.city}`, { version: versions.city, active: false }))
    versions.city = zoneOff.version as number
    const { body } = await options(`province=${P1}&district=${D11}&weightGrams=1000`)
    expect(body.zone).toBeNull()
    expect(body.options.map(option => [option.method, option.status])).toEqual([
      ['DELIVERY', 'contact'],
      ['CARRIER_BRANCH', 'contact'],
      ['PICKUP', 'free'],
    ])
  })
})

describe('shipping: audit', () => {
  it('writes an operational event with the actor role for every change, with flat details', async () => {
    const events = await h.prisma.auditEvent.findMany({ where: { at: { gte: auditFrom }, type: { startsWith: 'shipping.' } }, orderBy: { at: 'asc' } })
    const types = new Set(events.map(event => event.type))
    for (const type of [
      'shipping.zone_created',
      'shipping.zone_changed',
      'shipping.zone_areas_changed',
      'shipping.rate_created',
      'shipping.rate_changed',
      'shipping.carrier_created',
      'shipping.carrier_changed',
      'shipping.pickup_point_created',
      'shipping.settings_changed',
    ]) {
      expect(types.has(type), type).toBe(true)
    }
    expect(events.every(event => event.category === 'OPERATIONAL' && event.outcome === 'success' && event.actorType === 'STAFF')).toBe(true)
    const zoneBySa = events.find(event => event.type === 'shipping.zone_created' && event.entityId === ids.city)
    expect(zoneBySa).toMatchObject({ actorId: staffIds.sa, actorRole: 'SUPER_ADMIN', entityType: 'shipping_zone' })
    expect(zoneBySa!.details).toMatchObject({ zone: `${TAG}-CITY`, deliveryEnabled: true })
    const feeChange = events.find(event => event.type === 'shipping.rate_changed' && event.entityId === ids.replacementRate)
    expect(feeChange).toMatchObject({ actorRole: 'ADMIN' })
    expect(feeChange!.details).toMatchObject({ changed: ['feeMinor'], feeMinor_old: '27000', feeMinor_new: '26000', carrier: `${TAG}-A` })
    const areas = events.find(event => event.type === 'shipping.zone_areas_changed' && event.entityId === ids.remote)
    expect(areas!.details).toMatchObject({ areaCountOld: 0, areaCountNew: 2, added: [`${P1}/${D12}`, `${P2}/${D21}`], removed: [] })
    // Refused requests change nothing and write nothing.
    expect(events.some(event => event.outcome !== 'success')).toBe(false)
    expect(events.filter(event => event.type === 'shipping.zone_created')).toHaveLength(2)
  })
})
