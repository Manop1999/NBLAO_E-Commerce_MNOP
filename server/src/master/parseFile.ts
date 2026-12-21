/**
 * Master data files (P1-05): reads and checks one CSV file of provinces, districts, villages or units, without any
 * database access. The database part (matching existing rows, parents, writing) is in import.ts.
 *
 * File rules (also in server/README.md and prisma/master-data/SOURCES.md):
 * - CSV UTF-8, comma separated, first row = column names (any order). Unknown columns are refused so a typo in a
 *   column name is never silently ignored; optional columns may be left out.
 * - Cells are trimmed and normalised to Unicode NFC. Empty optional cells mean "no value".
 * - `active` is `yes` or `no` (empty = yes). Rows are never deleted: `no` hides a row.
 * - Row numbers in messages are spreadsheet rows (the header is row 1).
 */
import { CsvError, parseCsvBytes } from '../csv/parse.ts'

export const MASTER_KINDS = ['provinces', 'districts', 'villages', 'units'] as const
export type MasterKind = (typeof MASTER_KINDS)[number]

export const isMasterKind = (value: string): value is MasterKind => (MASTER_KINDS as readonly string[]).includes(value)

/** Largest accepted file and row count (about 8,000–13,000 villages are expected nationwide). */
export const MASTER_FILE_MAX_BYTES = 20 * 1024 * 1024
export const MASTER_FILE_MAX_ROWS = 50_000
export const NAME_MAX_LENGTH = 100

/** Place codes: official codes such as "01" or "0101"; unit codes: "PCS", "M" (same rules as the CHECK constraints). */
export const PLACE_CODE = /^[A-Z0-9]{1,16}$/
export const UNIT_CODE = /^[A-Z0-9]{1,10}$/

interface ColumnSpec {
  required: readonly string[]
  optional: readonly string[]
}

export const MASTER_COLUMNS: Record<MasterKind, ColumnSpec> = {
  provinces: { required: ['code', 'name_lo', 'name_en'], optional: ['name_th', 'sort_order', 'active'] },
  districts: { required: ['code', 'province_code', 'name_lo', 'name_en'], optional: ['name_th', 'sort_order', 'active'] },
  villages: { required: ['district_code', 'name_lo'], optional: ['code', 'name_en', 'name_th', 'sort_order', 'active'] },
  units: { required: ['code', 'name_lo', 'name_en', 'name_th', 'decimals'], optional: ['sort_order', 'active'] },
}

export interface RowError {
  /** Spreadsheet row (header = 1); 0 for problems with the whole file. */
  row: number
  message: string
}

interface BaseRow {
  row: number
  nameLo: string
  nameTh: string | null
  sortOrder: number
  active: boolean
}
export interface ProvinceRow extends BaseRow {
  code: string
  nameEn: string
}
export interface DistrictRow extends ProvinceRow {
  provinceCode: string
}
export interface VillageRow extends BaseRow {
  districtCode: string
  code: string | null
  nameEn: string | null
}
export interface UnitRow extends BaseRow {
  code: string
  nameEn: string
  nameTh: string
  decimals: number
}

/** Row type of each kind. */
export interface MasterRows {
  provinces: ProvinceRow
  districts: DistrictRow
  villages: VillageRow
  units: UnitRow
}
type AnyRow = MasterRows[MasterKind]

export type ParsedFile<K extends MasterKind> = { rows: MasterRows[K][]; errors: RowError[] }

/** One data row with named cells, and helpers that record a problem instead of throwing. */
class Cells {
  constructor(
    private readonly values: Map<string, string>,
    readonly row: number,
    private readonly errors: RowError[],
  ) {}

  private fail(message: string): void {
    this.errors.push({ row: this.row, message })
  }

  text(column: string): string {
    return (this.values.get(column) ?? '').normalize('NFC').trim()
  }

  name(column: string, required: boolean): string | null {
    const value = this.text(column)
    if (!value) {
      if (required) this.fail(`${column} is empty.`)
      return null
    }
    if (value.length > NAME_MAX_LENGTH) this.fail(`${column} is longer than ${NAME_MAX_LENGTH} characters.`)
    if (/[\u0000-\u001f\u007f]/.test(value)) this.fail(`${column} contains a line break or control character.`)
    return value
  }

  code(column: string, pattern: RegExp, required: boolean): string | null {
    const value = this.text(column).toUpperCase()
    if (!value) {
      if (required) this.fail(`${column} is empty.`)
      return null
    }
    if (!pattern.test(value)) this.fail(`${column} "${value}" may only contain capital letters A–Z and digits (at most ${pattern === UNIT_CODE ? 10 : 16}).`)
    return value
  }

  integer(column: string, min: number, max: number, fallback: number | null): number {
    const value = this.text(column)
    if (!value) {
      if (fallback === null) this.fail(`${column} is empty.`)
      return fallback ?? 0
    }
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
      this.fail(`${column} "${value}" must be a whole number from ${min} to ${max}.`)
      return fallback ?? 0
    }
    return Number(value)
  }

  active(): boolean {
    const value = this.text('active').toLowerCase()
    if (value === '' || value === 'yes') return true
    if (value === 'no') return false
    this.fail(`active "${value}" must be yes or no.`)
    return true
  }
}

const SORT_ORDER_MAX = 1_000_000

function readRow(kind: MasterKind, cells: Cells): AnyRow {
  const base = { row: cells.row, sortOrder: cells.integer('sort_order', 0, SORT_ORDER_MAX, 0), active: cells.active() }
  switch (kind) {
    case 'provinces':
    case 'districts': {
      const place = {
        ...base,
        code: cells.code('code', PLACE_CODE, true) ?? '',
        nameLo: cells.name('name_lo', true) ?? '',
        nameEn: cells.name('name_en', true) ?? '',
        nameTh: cells.name('name_th', false),
      }
      if (kind === 'provinces') return place
      return { ...place, provinceCode: cells.code('province_code', PLACE_CODE, true) ?? '' }
    }
    case 'villages':
      return {
        ...base,
        districtCode: cells.code('district_code', PLACE_CODE, true) ?? '',
        code: cells.code('code', PLACE_CODE, false),
        nameLo: cells.name('name_lo', true) ?? '',
        nameEn: cells.name('name_en', false),
        nameTh: cells.name('name_th', false),
      }
    case 'units':
      return {
        ...base,
        code: cells.code('code', UNIT_CODE, true) ?? '',
        nameLo: cells.name('name_lo', true) ?? '',
        nameEn: cells.name('name_en', true) ?? '',
        nameTh: cells.name('name_th', true) ?? '',
        decimals: cells.integer('decimals', 0, 3, null),
      }
  }
  throw new Error(`unknown master data kind ${String(kind)}`)
}

/** Reports the second and later rows that repeat a key, naming the first row. */
function findDuplicates<R extends { row: number }>(rows: readonly R[], keyOf: (row: R) => string | null, label: (row: R) => string, errors: RowError[]): void {
  const first = new Map<string, number>()
  for (const row of rows) {
    const key = keyOf(row)
    if (key === null) continue
    const seen = first.get(key)
    if (seen === undefined) first.set(key, row.row)
    else errors.push({ row: row.row, message: `${label(row)} is already on row ${seen}.` })
  }
}

/** Parses and checks a master data file. Never throws for bad content: every problem is returned in `errors`. */
export function parseMasterFile<K extends MasterKind>(kind: K, bytes: Uint8Array): ParsedFile<K> {
  const errors: RowError[] = []
  let records: string[][]
  try {
    records = parseCsvBytes(bytes, { maxBytes: MASTER_FILE_MAX_BYTES, maxRows: MASTER_FILE_MAX_ROWS }).records
  } catch (error) {
    if (error instanceof CsvError) return { rows: [], errors: [{ row: error.line ?? 0, message: error.message }] }
    throw error
  }

  const header = (records[0] ?? []).map(name => name.normalize('NFC').trim().toLowerCase())
  const spec = MASTER_COLUMNS[kind]
  const known = new Set([...spec.required, ...spec.optional])
  const unknown = header.filter(name => !known.has(name))
  const missing = spec.required.filter(name => !header.includes(name))
  const repeated = header.filter((name, index) => header.indexOf(name) !== index)
  if (unknown.length > 0) errors.push({ row: 1, message: `Unknown column(s): ${unknown.join(', ')}. Expected: ${[...spec.required, ...spec.optional].join(', ')}.` })
  if (missing.length > 0) errors.push({ row: 1, message: `Missing column(s): ${missing.join(', ')}.` })
  if (repeated.length > 0) errors.push({ row: 1, message: `Repeated column(s): ${[...new Set(repeated)].join(', ')}.` })
  if (errors.length > 0) return { rows: [], errors }

  const rows: AnyRow[] = []
  records.slice(1).forEach((record, index) => {
    const row = index + 2
    if (record.every(cell => cell.trim() === '')) return // blank line
    if (record.length !== header.length) {
      errors.push({ row, message: `The row has ${record.length} cells but the header has ${header.length}.` })
      return
    }
    rows.push(readRow(kind, new Cells(new Map(header.map((name, i) => [name, record[i] ?? ''])), row, errors)))
  })
  if (rows.length === 0 && errors.length === 0) errors.push({ row: 0, message: 'The file has no data rows.' })

  switch (kind) {
    case 'villages': {
      const villages = rows as VillageRow[]
      findDuplicates(villages, row => row.code, row => `Village code ${row.code}`, errors)
      findDuplicates(villages, row => `${row.districtCode}\u0000${row.nameLo}`, row => `Village "${row.nameLo}" in district ${row.districtCode}`, errors)
      break
    }
    default:
      findDuplicates(rows as { row: number; code: string }[], row => row.code || null, row => `Code ${row.code}`, errors)
  }
  errors.sort((a, b) => a.row - b.row)
  return { rows: rows as unknown as MasterRows[K][], errors }
}
