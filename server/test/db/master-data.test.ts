import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../src/app'
import { seedMasterData } from '../../src/db/commands'
import { createDatabaseClient } from '../../src/db/client'
import { importMasterData } from '../../src/master/import'
import type { MasterKind } from '../../src/master/parseFile'
import { createPrismaMasterReader } from '../../src/master/routes'
import { testDbEnv } from './testEnv'

const env = testDbEnv()
const { prisma } = createDatabaseClient({ databaseUrl: env.DATABASE_URL, nodeEnv: env.NODE_ENV, allowedDatabases: env.ALLOWED_LOCAL_DATABASES })
const app = buildApp({ logLevel: 'silent', checkDatabase: () => Promise.resolve(), master: createPrismaMasterReader(prisma) })

// Every fixture code starts with RUN (capital letters and digits only), so runs never collide and cleanup is exact.
const RUN = `Z${Date.now().toString(36).toUpperCase()}`.slice(0, 9)
const P = (n: number) => `${RUN}P${n}`
const D = (n: number) => `${RUN}D${n}`

const csv = (...lines: string[]) => new TextEncoder().encode(lines.join('\r\n'))
const run = (kind: MasterKind, apply: boolean, ...lines: string[]) => importMasterData(prisma, kind, csv(...lines), { apply, now: new Date(), fileName: `${kind}.csv` })
const sha = (...lines: string[]) => createHash('sha256').update(csv(...lines)).digest('hex')
const get = async (url: string) => {
  const response = await app.inject({ method: 'GET', url })
  return { status: response.statusCode, body: response.json(), cache: response.headers['cache-control'] }
}
const auditFor = (hash: string) => prisma.auditEvent.findMany({ where: { type: 'master_data.imported', details: { path: ['sha256'], equals: hash } } })

const PROVINCES = ['code,name_lo,name_en,name_th,sort_order', `${P(1)},ແຂວງ ໜຶ່ງ,Province One,จังหวัดหนึ่ง,2`, `${P(2)},ແຂວງ ສອງ,Province Two,,1`]
const DISTRICTS = ['code,province_code,name_lo,name_en,sort_order', `${D(1)},${P(1)},ເມືອງ ໜຶ່ງ,District One,1`, `${D(2)},${P(1)},ເມືອງ ສອງ,District Two,2`]

afterAll(async () => {
  await prisma.village.deleteMany({ where: { district: { code: { startsWith: RUN } } } })
  await prisma.district.deleteMany({ where: { code: { startsWith: RUN } } })
  await prisma.province.deleteMany({ where: { code: { startsWith: RUN } } })
  await prisma.unitOfMeasure.deleteMany({ where: { code: { startsWith: RUN } } })
  await app.close()
  await prisma.$disconnect()
})

describe('master data import', () => {
  it('previews without writing, applies once, and a second apply changes nothing', async () => {
    const preview = await run('provinces', false, ...PROVINCES)
    expect(preview).toMatchObject({ rows: 2, created: 2, updated: 0, unchanged: 0, errors: [], applied: false })
    expect(await prisma.province.count({ where: { code: { startsWith: RUN } } })).toBe(0)
    expect(await auditFor(sha(...PROVINCES))).toEqual([])

    expect(await run('provinces', true, ...PROVINCES)).toMatchObject({ created: 2, applied: true })
    expect(await run('provinces', true, ...PROVINCES)).toMatchObject({ created: 0, updated: 0, unchanged: 2, applied: true })
    expect(await prisma.province.findMany({ where: { code: { startsWith: RUN } }, orderBy: { code: 'asc' } })).toMatchObject([
      { code: P(1), nameLo: 'ແຂວງ ໜຶ່ງ', nameEn: 'Province One', nameTh: 'จังหวัดหนึ่ง', sortOrder: 2, active: true },
      { code: P(2), nameTh: null, sortOrder: 1 },
    ])

    const audit = await auditFor(sha(...PROVINCES))
    expect(audit).toHaveLength(2)
    expect(audit[0]).toMatchObject({ category: 'OPERATIONAL', outcome: 'success', actorType: 'SYSTEM', actorId: null, actorRole: null })
    expect(audit.map(event => (event.details as { created: number }).created).sort()).toEqual([0, 2])
  })

  it('writes nothing when any row is wrong, and records the failed apply', async () => {
    const lines = ['code,province_code,name_lo,name_en', `${D(9)},${P(1)},ເມືອງ ເກົ້າ,District Nine`, `${D(8)},${RUN}NOPE,ເມືອງ ແປດ,District Eight`]
    const report = await run('districts', true, ...lines)
    expect(report.applied).toBe(false)
    expect(report.errors).toEqual([{ row: 3, message: `Province ${RUN}NOPE does not exist. Import provinces first.` }])
    expect(await prisma.district.count({ where: { code: { in: [D(9), D(8)] } } })).toBe(0)
    expect(await auditFor(sha(...lines))).toMatchObject([{ outcome: 'failure', actorType: 'SYSTEM', details: { kind: 'districts', problems: 1 } }])

    const badRow = ['code,province_code,name_lo,name_en', `${D(9)},${P(1)},ເມືອງ ເກົ້າ,District Nine`, `${D(8)},${P(1)},,District Eight`]
    expect((await run('districts', true, ...badRow)).errors).toEqual([{ row: 3, message: 'name_lo is empty.' }])
    expect(await prisma.district.count({ where: { code: { in: [D(9), D(8)] } } })).toBe(0)
  })

  it('updates changed rows, never deletes rows missing from the file, and hides rows marked active = no', async () => {
    await run('districts', true, ...DISTRICTS)
    const changed = ['code,province_code,name_lo,name_en,sort_order,active', `${D(1)},${P(1)},ເມືອງ ໜຶ່ງ (ໃໝ່),District One,1,no`]
    const report = await run('districts', true, ...changed)
    expect(report).toMatchObject({ created: 0, updated: 1, unchanged: 0, applied: true })
    // D(2) and the real districts seeded from prisma/master-data are not in this file: counted, never deleted.
    expect(report.missing).toBe(await prisma.district.count() - 1)
    expect(await prisma.district.findUniqueOrThrow({ where: { code: D(2) } })).toMatchObject({ active: true })
    expect(await prisma.district.findUniqueOrThrow({ where: { code: D(1) } })).toMatchObject({ nameLo: 'ເມືອງ ໜຶ່ງ (ໃໝ່)', active: false })
    await run('districts', true, ...DISTRICTS) // active again for the API tests
  })

  it('matches villages by code, or by district and Lao name, so adding a code later keeps one row', async () => {
    const first = await run('villages', true, 'district_code,name_lo', `${D(2)},ບ້ານ ກ`, `${D(2)},ບ້ານ ຂ`)
    expect(first).toMatchObject({ created: 2, applied: true })
    const withCode = await run('villages', true, 'district_code,code,name_lo,name_en', `${D(2)},${RUN}V1,ບ້ານ ກ,Ban Ko`)
    expect(withCode).toMatchObject({ created: 0, updated: 1, missing: 1, missingSample: ['ບ້ານ ຂ'] })
    expect(await prisma.village.findMany({ where: { district: { code: D(2) } }, orderBy: { nameLo: 'asc' } })).toMatchObject([
      { code: `${RUN}V1`, nameLo: 'ບ້ານ ກ', nameEn: 'Ban Ko' },
      { code: null, nameLo: 'ບ້ານ ຂ' },
    ])
    // Villages of other districts are outside the file's scope: not counted as missing.
    expect((await run('villages', false, 'district_code,name_lo', `${D(1)},ບ້ານ ຄ`)).missing).toBe(0)
  })

  it('imports units the same way (the 18 starting units come from the migration)', async () => {
    const before = await prisma.unitOfMeasure.count()
    const report = await run('units', true, 'code,name_lo,name_en,name_th,decimals', `${RUN}U,ທົດລອງ,Test unit,ทดลอง,2`)
    expect(report).toMatchObject({ created: 1, missing: before, applied: true })
    expect(await prisma.unitOfMeasure.count()).toBe(before + 1)
  })

  it('seeds committed files once and changes nothing on the next seed', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nblao-master-'))
    writeFileSync(path.join(dir, 'provinces.csv'), csv('code,name_lo,name_en', `${P(5)},ແຂວງ ຫ້າ,Province Five`))
    writeFileSync(path.join(dir, 'districts.csv'), csv('code,province_code,name_lo,name_en', `${D(5)},${P(5)},ເມືອງ ຫ້າ,District Five`))
    const imports = () => prisma.auditEvent.count({ where: { type: 'master_data.imported' } })
    const auditStart = await imports()
    expect(await seedMasterData(prisma, dir)).toEqual({ provinces: { rows: 1 }, districts: { rows: 1 } })
    expect(await prisma.district.findUniqueOrThrow({ where: { code: D(5) }, include: { province: true } })).toMatchObject({ province: { code: P(5) } })
    expect(await imports()).toBe(auditStart + 2)
    // Same files again: same summary, nothing written, nothing audited.
    expect(await seedMasterData(prisma, dir)).toEqual({ provinces: { rows: 1 }, districts: { rows: 1 } })
    expect(await imports()).toBe(auditStart + 2)

    writeFileSync(path.join(dir, 'villages.csv'), csv('district_code,name_lo', `${D(404)},ບ້ານ`))
    await expect(seedMasterData(prisma, dir)).rejects.toThrow(/villages\.csv has 1 problem/)
  })

  it('the command refuses a database that is not local before reading the file', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/master.ts', 'provinces', 'does-not-exist.csv'], {
      cwd: path.resolve(import.meta.dirname, '../..'),
      env: { ...process.env, DATABASE_URL: 'postgresql://user:secret@db.example.com:5432/nblao_dev', NODE_ENV: 'development', ALLOWED_LOCAL_DATABASES: '' },
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/db\.example\.com|local/i)
    expect(result.stderr).not.toContain('secret')
    expect(result.stderr).not.toMatch(/ENOENT/)
  })
})

describe('master data database rules', () => {
  it('refuses bad codes, blank names and decimals outside 0–3', async () => {
    const id = () => randomUUID()
    await expect(prisma.province.create({ data: { id: id(), code: `${RUN}p`, nameLo: 'ກ', nameEn: 'A' } })).rejects.toThrow()
    await expect(prisma.province.create({ data: { id: id(), code: `${RUN}X1`, nameLo: '  ', nameEn: 'A' } })).rejects.toThrow()
    await expect(prisma.province.create({ data: { id: id(), code: `${RUN}X2`, nameLo: 'ກ', nameEn: 'A', nameTh: '' } })).rejects.toThrow()
    await expect(prisma.unitOfMeasure.create({ data: { code: `${RUN}X`, nameLo: 'ກ', nameEn: 'A', nameTh: 'ก', decimals: 4 } })).rejects.toThrow()
    await expect(prisma.unitOfMeasure.create({ data: { code: 'TOOLONGCODE1', nameLo: 'ກ', nameEn: 'A', nameTh: 'ก', decimals: 0 } })).rejects.toThrow()
    const district = await prisma.district.findUniqueOrThrow({ where: { code: D(1) } })
    await expect(prisma.province.delete({ where: { id: district.provinceId } })).rejects.toThrow() // a province with districts cannot be deleted
  })
})

describe('master data API (public, read-only)', () => {
  it('lists active provinces in sort order without signing in, cacheable for an hour', async () => {
    const { status, body, cache } = await get('/api/master/provinces')
    expect(status).toBe(200)
    expect(cache).toBe('public, max-age=3600')
    const mine = (body.items as { code: string }[]).filter(item => item.code.startsWith(RUN))
    // sort_order first (an empty sort_order is 0), then code.
    expect(mine).toEqual([
      { code: P(5), nameLo: 'ແຂວງ ຫ້າ', nameEn: 'Province Five', nameTh: null },
      { code: P(2), nameLo: 'ແຂວງ ສອງ', nameEn: 'Province Two', nameTh: null },
      { code: P(1), nameLo: 'ແຂວງ ໜຶ່ງ', nameEn: 'Province One', nameTh: 'จังหวัดหนึ่ง' },
    ])
    expect(Object.keys(body.items[0]).sort()).toEqual(['code', 'nameEn', 'nameLo', 'nameTh'])
  })

  it('lists the districts of a province and the villages of a district; unknown or hidden codes give 404', async () => {
    const districts = await get(`/api/master/provinces/${P(1)}/districts`)
    expect(districts.status).toBe(200)
    expect(districts.body.province).toMatchObject({ code: P(1) })
    expect(districts.body.items.map((item: { code: string }) => item.code)).toEqual([D(1), D(2)])

    const villages = await get(`/api/master/districts/${D(2)}/villages`)
    expect(villages.body.items).toEqual([
      { code: `${RUN}V1`, nameLo: 'ບ້ານ ກ', nameEn: 'Ban Ko', nameTh: null },
      { code: null, nameLo: 'ບ້ານ ຂ', nameEn: null, nameTh: null },
    ])
    // No village list yet: an empty list, so the address form asks for the village as text (D-21).
    expect((await get(`/api/master/districts/${D(5)}/villages`)).body).toMatchObject({ district: { code: D(5) }, items: [] })

    await run('provinces', true, 'code,name_lo,name_en,active', `${P(5)},ແຂວງ ຫ້າ,Province Five,no`)
    for (const url of [`/api/master/provinces/${RUN}NOPE/districts`, `/api/master/provinces/${P(5)}/districts`, `/api/master/provinces/${P(1).toLowerCase()}/districts`]) {
      expect(await get(url), url).toMatchObject({ status: 404, body: { error: { code: 'province_not_found', message: 'This province was not found.' } } })
    }
    for (const url of [`/api/master/districts/${RUN}NOPE/villages`, `/api/master/districts/${D(5)}/villages`]) {
      expect(await get(url), url).toMatchObject({ status: 404, body: { error: { code: 'district_not_found', message: 'This district was not found.' } } })
    }
    expect(((await get('/api/master/provinces')).body.items as { code: string }[]).some(item => item.code === P(5))).toBe(false)
  })

  it('lists the 18 starting units with their decimals', async () => {
    const { status, body } = await get('/api/master/units')
    expect(status).toBe(200)
    // Test units of this or earlier runs start with Z; no starting unit does.
    const units = (body.items as { code: string; decimals: number }[]).filter(item => !item.code.startsWith('Z'))
    expect(units.map(item => item.code)).toEqual(['PCS', 'UNIT', 'SET', 'PAIR', 'BOX', 'PACK', 'CARTON', 'ROLL', 'M', 'LENGTH', 'SHEET', 'REAM', 'KG', 'L', 'BOTTLE', 'CAN', 'DRUM', 'LOT'])
    expect(Object.fromEntries(units.filter(item => item.decimals > 0).map(item => [item.code, item.decimals]))).toEqual({ M: 2, KG: 3, L: 3 })
    expect(units[0]).toEqual({ code: 'PCS', nameLo: 'ອັນ', nameEn: 'Piece', nameTh: 'ชิ้น', decimals: 0 })
  })

  it('offers no write routes, and other routes are still never cached', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      expect((await app.inject({ method, url: '/api/master/provinces' })).statusCode).toBe(404)
    }
    expect((await app.inject({ method: 'GET', url: '/api/health' })).headers['cache-control']).toBe('no-store')
    expect((await app.inject({ method: 'GET', url: `/api/master/provinces/${RUN}NOPE/districts` })).headers['cache-control']).toBe('no-store')
  })
})
