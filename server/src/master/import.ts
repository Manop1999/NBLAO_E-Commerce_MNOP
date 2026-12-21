/**
 * Imports one master data file (P1-05) into the database: preview by default, `apply: true` to write.
 *
 * - Nothing is written when any row has a problem (file errors from parseFile.ts, or a parent code that does not
 *   exist). With `apply`, matching, checks and writes run in ONE transaction, so a concurrent change cannot slip
 *   between the check and the write.
 * - Rows are matched by code; a village without a code is matched by district + Lao name.
 * - Rows that are in the database but not in the file are never deleted, only counted (`missing`): a row is hidden
 *   with `active = no` in the file. For villages, only districts that appear in the file are compared, so a file
 *   can carry one province at a time.
 * - Every apply records `master_data.imported` (OPERATIONAL, SYSTEM actor): success with counts, or failure with
 *   the number of problems. Previews are not audited (they change nothing).
 *
 * Callers check the database target with assertLocalDatabase() first (scripts/master.ts, commands.ts).
 */
import { createHash } from 'node:crypto'
import type { PrismaClient } from '../generated/prisma/client.ts'
import { recordAudit } from '../auth/audit.ts'
import type { Db } from '../auth/context.ts'
import { parseMasterFile, type MasterKind, type MasterRows, type RowError } from './parseFile.ts'

export interface ImportReport {
  kind: MasterKind
  sha256: string
  rows: number
  created: number
  updated: number
  unchanged: number
  /** In the database (and in scope) but not in the file: kept as they are. */
  missing: number
  /** Up to 20 codes (or Lao names) of missing rows, for the report. */
  missingSample: string[]
  errors: RowError[]
  applied: boolean
}

export interface ImportOptions {
  apply: boolean
  now: Date
  /** File name for the audit details and report (never a full path). */
  fileName?: string
}

/** Fields compared and written for each kind (database column names in Prisma form). */
type PlaceData = { code: string; nameLo: string; nameEn: string; nameTh: string | null; sortOrder: number; active: boolean }
type VillageData = { districtId: string; code: string | null; nameLo: string; nameEn: string | null; nameTh: string | null; sortOrder: number; active: boolean }
type UnitData = { code: string; nameLo: string; nameEn: string; nameTh: string; decimals: number; sortOrder: number; active: boolean }

interface Planned<T> {
  create: T[]
  update: { id: string; data: T }[]
  unchanged: number
  missingKeys: string[]
}

const sameFields = (current: Record<string, unknown>, next: Record<string, unknown>): boolean =>
  Object.entries(next).every(([key, value]) => current[key] === value)

function plan<T extends Record<string, unknown>>(
  wanted: { key: string; data: T }[],
  existing: { id: string; key: string; altKey?: string | undefined; current: Record<string, unknown> }[],
  inScope: (row: { current: Record<string, unknown> }) => boolean,
  altKeyOf?: (data: T) => string,
): Planned<T> {
  const byKey = new Map(existing.map(row => [row.key, row]))
  const byAlt = new Map(existing.filter(row => row.altKey).map(row => [row.altKey!, row]))
  const used = new Set<string>()
  const result: Planned<T> = { create: [], update: [], unchanged: 0, missingKeys: [] }
  for (const { key, data } of wanted) {
    const match = byKey.get(key) ?? (altKeyOf ? byAlt.get(altKeyOf(data)) : undefined)
    if (!match) {
      result.create.push(data)
      continue
    }
    used.add(match.id)
    if (sameFields(match.current, data)) result.unchanged += 1
    else result.update.push({ id: match.id, data })
  }
  result.missingKeys = existing.filter(row => !used.has(row.id) && inScope(row)).map(row => row.key)
  return result
}

async function planKind(db: Db, kind: MasterKind, rows: readonly MasterRows[MasterKind][], errors: RowError[]) {
  switch (kind) {
    case 'provinces': {
      const existing = await db.province.findMany()
      return {
        planned: plan(
          (rows as MasterRows['provinces'][]).map(row => ({ key: row.code, data: placeData(row) })),
          existing.map(row => ({ id: row.id, key: row.code, current: row })),
          () => true,
        ),
        write: async (tx: Db, p: Planned<PlaceData>) => {
          if (p.create.length) await tx.province.createMany({ data: p.create })
          for (const { id, data } of p.update) await tx.province.update({ where: { id }, data })
        },
      }
    }
    case 'districts': {
      const provinces = new Map((await db.province.findMany({ select: { id: true, code: true } })).map(row => [row.code, row.id]))
      const wanted: { key: string; data: PlaceData & { provinceId: string } }[] = []
      for (const row of rows as MasterRows['districts'][]) {
        const provinceId = provinces.get(row.provinceCode)
        if (!provinceId) errors.push({ row: row.row, message: `Province ${row.provinceCode} does not exist. Import provinces first.` })
        else wanted.push({ key: row.code, data: { ...placeData(row), provinceId } })
      }
      const existing = await db.district.findMany()
      return {
        planned: plan(wanted, existing.map(row => ({ id: row.id, key: row.code, current: row })), () => true),
        write: async (tx: Db, p: Planned<PlaceData & { provinceId: string }>) => {
          if (p.create.length) await tx.district.createMany({ data: p.create })
          for (const { id, data } of p.update) await tx.district.update({ where: { id }, data })
        },
      }
    }
    case 'villages': {
      const districts = new Map((await db.district.findMany({ select: { id: true, code: true } })).map(row => [row.code, row.id]))
      const wanted: { key: string; data: VillageData }[] = []
      for (const row of rows as MasterRows['villages'][]) {
        const districtId = districts.get(row.districtCode)
        if (!districtId) {
          errors.push({ row: row.row, message: `District ${row.districtCode} does not exist. Import districts first.` })
          continue
        }
        const data: VillageData = { districtId, code: row.code, nameLo: row.nameLo, nameEn: row.nameEn, nameTh: row.nameTh, sortOrder: row.sortOrder, active: row.active }
        wanted.push({ key: row.code ?? nameKey(districtId, row.nameLo), data })
      }
      const scope = new Set(wanted.map(row => row.data.districtId))
      const existing = await db.village.findMany({ where: { districtId: { in: [...scope] } } })
      return {
        planned: plan(
          wanted,
          existing.map(row => ({ id: row.id, key: row.code ?? nameKey(row.districtId, row.nameLo), altKey: nameKey(row.districtId, row.nameLo), current: row })),
          row => scope.has(row.current.districtId as string),
          data => nameKey(data.districtId, data.nameLo),
        ),
        write: async (tx: Db, p: Planned<VillageData>) => {
          if (p.create.length) await tx.village.createMany({ data: p.create })
          for (const { id, data } of p.update) await tx.village.update({ where: { id }, data })
        },
      }
    }
    case 'units': {
      const existing = await db.unitOfMeasure.findMany()
      return {
        planned: plan(
          (rows as MasterRows['units'][]).map(row => ({
            key: row.code,
            data: { code: row.code, nameLo: row.nameLo, nameEn: row.nameEn, nameTh: row.nameTh, decimals: row.decimals, sortOrder: row.sortOrder, active: row.active } satisfies UnitData,
          })),
          existing.map(row => ({ id: row.id, key: row.code, current: row })),
          () => true,
        ),
        write: async (tx: Db, p: Planned<UnitData>) => {
          if (p.create.length) await tx.unitOfMeasure.createMany({ data: p.create })
          for (const { id, data } of p.update) await tx.unitOfMeasure.update({ where: { id }, data })
        },
      }
    }
  }
}

const placeData = (row: MasterRows['provinces']): PlaceData => ({
  code: row.code,
  nameLo: row.nameLo,
  nameEn: row.nameEn,
  nameTh: row.nameTh,
  sortOrder: row.sortOrder,
  active: row.active,
})

const nameKey = (districtId: string, nameLo: string) => `${districtId}\u0000${nameLo}`

/** Shows a village key without the internal district id. */
const displayKey = (key: string) => (key.includes('\u0000') ? key.split('\u0000')[1]! : key)

export async function importMasterData(prisma: PrismaClient, kind: MasterKind, bytes: Uint8Array, options: ImportOptions): Promise<ImportReport> {
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const parsed = parseMasterFile(kind, bytes)
  const report: ImportReport = { kind, sha256, rows: parsed.rows.length, created: 0, updated: 0, unchanged: 0, missing: 0, missingSample: [], errors: [...parsed.errors], applied: false }

  const run = async (db: Db): Promise<ImportReport> => {
    if (report.errors.length > 0) return report
    const { planned, write } = await planKind(db, kind, parsed.rows, report.errors)
    report.errors.sort((a, b) => a.row - b.row)
    report.created = planned.create.length
    report.updated = planned.update.length
    report.unchanged = planned.unchanged
    report.missing = planned.missingKeys.length
    report.missingSample = planned.missingKeys.slice(0, 20).map(displayKey)
    if (report.errors.length > 0 || !options.apply) return report
    await (write as (tx: Db, p: typeof planned) => Promise<void>)(db, planned)
    await recordAudit(db, {
      at: options.now,
      category: 'OPERATIONAL',
      type: 'master_data.imported',
      outcome: 'success',
      actor: { type: 'SYSTEM' },
      details: { kind, file: options.fileName, sha256, rows: report.rows, created: report.created, updated: report.updated, unchanged: report.unchanged, missing: report.missing },
    })
    report.applied = true
    return report
  }

  const result = options.apply ? await prisma.$transaction(tx => run(tx), { timeout: 120_000, maxWait: 10_000 }) : await run(prisma)
  if (options.apply && !result.applied) {
    await recordAudit(prisma, {
      at: options.now,
      category: 'OPERATIONAL',
      type: 'master_data.imported',
      outcome: 'failure',
      actor: { type: 'SYSTEM' },
      details: { kind, file: options.fileName, sha256, rows: report.rows, problems: report.errors.length },
    })
  }
  return result
}
