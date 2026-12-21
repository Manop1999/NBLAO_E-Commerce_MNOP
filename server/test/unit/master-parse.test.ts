import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMasterFile, type MasterKind } from '../../src/master/parseFile'

const csv = (...lines: string[]) => new TextEncoder().encode(lines.join('\r\n'))
const parse = (kind: MasterKind, ...lines: string[]) => parseMasterFile(kind, csv(...lines))
const messages = (kind: MasterKind, ...lines: string[]) => parse(kind, ...lines).errors.map(error => `${error.row}: ${error.message}`)

describe('master data files: columns', () => {
  it('accepts the documented columns in any order, with optional columns left out', () => {
    const result = parse('provinces', 'name_en,code,name_lo', 'Test Province,t1,ແຂວງທົດລອງ')
    expect(result.errors).toEqual([])
    expect(result.rows).toEqual([{ row: 2, code: 'T1', nameLo: 'ແຂວງທົດລອງ', nameEn: 'Test Province', nameTh: null, sortOrder: 0, active: true }])
  })

  it('refuses unknown, missing and repeated columns before reading any row', () => {
    expect(messages('provinces', 'code,name_lo,name_english', 'T1,ກ,A')).toEqual([
      '1: Unknown column(s): name_english. Expected: code, name_lo, name_en, name_th, sort_order, active.',
      '1: Missing column(s): name_en.',
    ])
    expect(messages('units', 'code,name_lo,name_en,name_th,decimals,code', 'A,ກ,A,ก,0,A')).toEqual(['1: Repeated column(s): code.'])
  })

  it('reports file-level problems from the CSV reader and empty files', () => {
    expect(messages('provinces', 'code;name_lo;name_en', 'T1;ກ;A')[0]).toMatch(/semicolons/)
    expect(messages('provinces', 'code,name_lo,name_en')).toEqual(['0: The file has no data rows.'])
    expect(parseMasterFile('provinces', new Uint8Array([0xff, 0xfe])).errors[0]!.message).toMatch(/UTF-8/)
  })
})

describe('master data files: rows', () => {
  it('reads every kind with its own required columns', () => {
    expect(parse('districts', 'code,province_code,name_lo,name_en,name_th,sort_order,active', 'T101,T1,ເມືອງ,District,อำเภอ,5,no').rows).toEqual([
      { row: 2, code: 'T101', provinceCode: 'T1', nameLo: 'ເມືອງ', nameEn: 'District', nameTh: 'อำเภอ', sortOrder: 5, active: false },
    ])
    expect(parse('villages', 'district_code,name_lo', 'T101,ບ້ານ ກ').rows).toEqual([
      { row: 2, districtCode: 'T101', code: null, nameLo: 'ບ້ານ ກ', nameEn: null, nameTh: null, sortOrder: 0, active: true },
    ])
    expect(parse('units', 'code,name_lo,name_en,name_th,decimals', 'M,ແມັດ,Metre,เมตร,2').rows[0]).toMatchObject({ code: 'M', decimals: 2 })
  })

  it('names every problem with its spreadsheet row and writes nothing usable from it', () => {
    expect(
      messages(
        'units',
        'code,name_lo,name_en,name_th,decimals,active',
        'PCS,ອັນ,Piece,ชิ้น,0,yes',
        'BAD-CODE,ກ,A,ก,0,',
        'KG,,Kilogram,กิโลกรัม,4,maybe',
        'L,ລິດ,Litre,ลิตร,,',
      ),
    ).toEqual([
      '3: code "BAD-CODE" may only contain capital letters A–Z and digits (at most 10).',
      '4: active "maybe" must be yes or no.',
      '4: name_lo is empty.',
      '4: decimals "4" must be a whole number from 0 to 3.',
      '5: decimals is empty.',
    ])
  })

  it('refuses repeated codes and repeated village names in one district', () => {
    expect(messages('provinces', 'code,name_lo,name_en', 'T1,ກ,A', 'T2,ຂ,B', 't1,ຄ,C')).toEqual(['4: Code T1 is already on row 2.'])
    expect(messages('villages', 'district_code,code,name_lo', 'T101,V1,ບ້ານ ກ', 'T101,,ບ້ານ ກ', 'T102,V1,ບ້ານ ຂ', 'T102,,ບ້ານ ກ')).toEqual([
      '3: Village "ບ້ານ ກ" in district T101 is already on row 2.',
      '4: Village code V1 is already on row 2.',
    ])
  })

  it('trims cells, normalises Unicode, skips blank lines and refuses short rows or control characters', () => {
    const decomposed = 'é' // é written as two code points
    const result = parse('provinces', 'code,name_lo,name_en', `  T1 , ແຂວງ ,Caf${decomposed}`, ',,', 'T2,ຂ', 'T3,"ກ\nຂ",C')
    expect(result.rows[0]).toMatchObject({ code: 'T1', nameLo: 'ແຂວງ', nameEn: 'Café' })
    expect(result.errors.map(error => `${error.row}: ${error.message}`)).toEqual([
      '4: The row has 2 cells but the header has 3.',
      '5: name_lo contains a line break or control character.',
    ])
  })

  it('limits name length and code length', () => {
    expect(messages('provinces', 'code,name_lo,name_en', `T1,${'ກ'.repeat(101)},A`)).toEqual(['2: name_lo is longer than 100 characters.'])
    expect(messages('provinces', 'code,name_lo,name_en', `${'1'.repeat(17)},ກ,A`)[0]).toMatch(/at most 16/)
  })
})

describe('committed master data files (prisma/master-data)', () => {
  const dir = path.resolve(import.meta.dirname, '../../prisma/master-data')
  const provinces = parseMasterFile('provinces', readFileSync(path.join(dir, 'provinces.csv')))
  const districts = parseMasterFile('districts', readFileSync(path.join(dir, 'districts.csv')))

  it('have no problems: 18 provinces (17 + Vientiane Capital) and 148 districts, Lao and English names', () => {
    expect(provinces.errors).toEqual([])
    expect(districts.errors).toEqual([])
    expect(provinces.rows).toHaveLength(18)
    expect(districts.rows).toHaveLength(148)
    expect(provinces.rows.find(row => row.code === '01')).toMatchObject({ nameLo: 'ນະຄອນຫຼວງວຽງຈັນ', nameEn: 'Vientiane Capital' })
  })

  it('put every district in an existing province, with a code that starts with the province code', () => {
    const codes = new Set(provinces.rows.map(row => row.code))
    expect(districts.rows.filter(row => !codes.has(row.provinceCode) || !row.code.startsWith(row.provinceCode))).toEqual([])
    expect(new Set(districts.rows.map(row => row.provinceCode)).size).toBe(18)
  })

  it('keep the source names: no "ມ." prefix left, no Thai names invented', () => {
    expect(districts.rows.filter(row => row.nameLo.startsWith('ມ.'))).toEqual([])
    expect([...provinces.rows, ...districts.rows].filter(row => row.nameTh !== null)).toEqual([])
  })
})