/**
 * P0-04 spike: Lao / English / Thai product search in PostgreSQL. Throw-away measurement script, not product code.
 *
 * Safety:
 * - Runs only against TEST_DATABASE_URL, and assertLocalDatabase() narrows the allow-list to nblao_test.
 * - Everything lives in the temporary schema `spike_p004` (including the pg_trgm extension); nothing in `public`
 *   (the Prisma-managed schema) is read or written. The schema is dropped at the end unless --keep is given.
 *
 * Run from server/:
 *   node --env-file-if-exists=.env --import tsx scripts/spikes/lao-search.ts [--keep] [--out file.json] [--threshold 0.5]
 * Results are documented in docs/design/spikes.md.
 */
import path from 'node:path'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import pg from 'pg'
import { assertLocalDatabase } from '../../src/db/assertLocalDatabase.ts'

const SCHEMA = 'spike_p004'
const ROWS = 10_000
const RUNS = 30
const WARMUP = 3
const TOP = 20

// ─── Normalisation (app side; the same function is applied to stored text and to queries) ─────────────────────
const INVISIBLE = /[​‌‍⁠﻿­]/g
/** Same rules as src/lib/productSearch.ts normalizeSearchText. NFKC also folds ໝ→ຫມ, ໜ→ຫນ and ຳ→ໍາ. */
export const norm = (s: string) => (s ?? '').normalize('NFKC').replace(INVISIBLE, '').toLowerCase().replace(/[ \t]+/g, ' ').trim()
/** Spaces removed: Lao and Thai are written without word breaks, so a query may or may not contain spaces. */
export const compact = (s: string) => norm(s).replace(/ /g, '')
/** Tone marks and Thai/Lao cancellation marks removed: the most frequent Lao/Thai typing slips. */
const TONES = /[່-໋໌่-๋์]/g
export const loose = (s: string) => compact(s).replace(TONES, '')

/** Approach E: character 2- and 3-grams of every line (fields are separated by \n so grams never span fields). */
export function ngrams(text: string, sizes: readonly number[] = [2, 3]): string[] {
  const out = new Set<string>()
  for (const line of text.split('\n')) {
    const chars = Array.from(line)
    for (const n of sizes) for (let i = 0; i + n <= chars.length; i++) out.add(chars.slice(i, i + n).join(''))
  }
  return [...out]
}

// ─── Deterministic PRNG ──────────────────────────────────────────────────────────────────────────────────────
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(20261209)
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!

// ─── Catalog source: the real demo catalog and its Lao/Thai translations ────────────────────────────────────
interface Family {
  key: string
  code: string
  en: string
  lo: string
  th: string
  catEn: string
  subEn: string
  suffixes: string[]
}

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const load = (file: string): Promise<Record<string, unknown>> => import(pathToFileURL(path.join(REPO_ROOT, file)).href)

async function loadFamilies() {
  const data = await load('src/data.ts')
  const lo = (await load('src/legacyTranslations.ts')).legacyLao as Record<string, string>
  const th = (await load('src/thTranslations.ts')).thDictionary as Record<string, string>
  const brands = ((await load('src/brands.ts')).DEFAULT_BRANDS as { name: string }[]).map(b => b.name)
  const products = data.PRODUCTS as {
    name: string; sku: string; category: string; subcategory: string; model: string
    options?: { values: string[] }[]
  }[]
  const subs = data.CATEGORY_SUBS as Record<string, string[]>
  const t = (dict: Record<string, string>, en: string) => dict[en] ?? en
  const families: Family[] = products.map(p => ({
    key: p.sku, code: p.sku, en: p.name, lo: t(lo, p.name), th: t(th, p.name),
    catEn: p.category, subEn: p.subcategory,
    suffixes: [p.model, ...(p.options ?? []).flatMap(o => o.values)],
  }))
  for (const [cat, list] of Object.entries(subs)) {
    for (const sub of list) {
      families.push({
        key: `sub:${sub}`, code: sub.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(),
        en: sub, lo: t(lo, sub), th: t(th, sub), catEn: cat, subEn: sub,
        suffixes: ['Type A', 'Type B', 'Series 100', 'Series 200', '3 Phase', '1 Phase', 'IP54', 'IP65', '24 V', '220 V'],
      })
    }
  }
  return { families, brands, lo, th, t }
}

interface Row {
  id: number
  family: string
  sku: string
  text: string
}

function buildRows(f: Awaited<ReturnType<typeof loadFamilies>>): Row[] {
  const products = f.families.filter(x => !x.key.startsWith('sub:'))
  const subs = f.families.filter(x => x.key.startsWith('sub:'))
  const rows: Row[] = []
  for (let i = 1; i <= ROWS; i++) {
    const fam = rand() < 0.5 ? pick(products) : pick(subs)
    const suffix = pick(fam.suffixes)
    const brand = pick(f.brands)
    const sku = `${fam.code}-${String(i).padStart(5, '0')}`
    const fields = [
      `${fam.en} ${suffix}`, `${fam.lo} ${suffix}`, `${fam.th} ${suffix}`, brand,
      fam.catEn, f.t(f.lo, fam.catEn), f.t(f.th, fam.catEn),
      fam.subEn, f.t(f.lo, fam.subEn), f.t(f.th, fam.subEn),
      sku, sku.replace(/[^A-Za-z0-9]/g, ''),
    ]
    rows.push({ id: i, family: fam.key, sku, text: fields.join('\n') })
  }
  return rows
}

// ─── Queries: real names, partials, Lao/Thai without spaces, and typos ──────────────────────────────────────
interface Q { q: string; expect: string; kind: string }
const QUERIES: Q[] = [
  // English
  { q: 'transformer', expect: 'EE-TRF-001', kind: 'EN exact word' },
  { q: 'power transformer', expect: 'EE-TRF-001', kind: 'EN two words' },
  { q: 'compressor', expect: 'IM-CMP-002', kind: 'EN exact word' },
  { q: 'clamp', expect: 'TE-CLM-007', kind: 'EN partial' },
  { q: 'transfomer', expect: 'EE-TRF-001', kind: 'EN typo' },
  { q: 'compresor', expect: 'IM-CMP-002', kind: 'EN typo' },
  { q: 'circiut breaker', expect: 'EE-MCB-008', kind: 'EN typo' },
  { q: 'generater', expect: 'PE-GEN-011', kind: 'EN typo' },
  // Identifiers
  { q: 'EE-TRF-001', expect: 'EE-TRF-001', kind: 'SKU' },
  { q: 'eetrf001', expect: 'EE-TRF-001', kind: 'SKU compact' },
  { q: 'ee trf 001', expect: 'EE-TRF-001', kind: 'SKU spaced' },
  // Lao
  { q: 'ໝໍ້ແປງໄຟຟ້າແຮງສູງ', expect: 'EE-TRF-001', kind: 'LO full name' },
  { q: 'ໝໍ້ແປງ', expect: 'EE-TRF-001', kind: 'LO partial (start)' },
  { q: 'ແປງໄຟຟ້າ', expect: 'EE-TRF-001', kind: 'LO partial (middle, no word break)' },
  { q: 'ໝໍ້ ແປງ ໄຟຟ້າ', expect: 'EE-TRF-001', kind: 'LO with extra spaces' },
  { q: 'ຫມໍ້ແປງ', expect: 'EE-TRF-001', kind: 'LO ຫມ instead of ໝ' },
  { q: 'ໝໍແປງ', expect: 'EE-TRF-001', kind: 'LO missing tone mark' },
  { q: 'ເຄື່ອງອັດອາກາດ', expect: 'IM-CMP-002', kind: 'LO partial' },
  { q: 'ເຄືອງອັດອາກາດ', expect: 'IM-CMP-002', kind: 'LO missing tone mark' },
  { q: 'ເຄື່ອງອັດອາກາສ', expect: 'IM-CMP-002', kind: 'LO wrong consonant' },
  { q: 'ສາຍໄຟກຳລັງ', expect: 'CA-PWR-006', kind: 'LO with ຳ' },
  { q: 'ສາຍໄຟກໍາລັງ', expect: 'CA-PWR-006', kind: 'LO ໍ+າ instead of ຳ' },
  { q: 'ເບຣກເກີ', expect: 'EE-MCB-008', kind: 'LO loanword' },
  { q: 'ເບກເກີ', expect: 'EE-MCB-008', kind: 'LO loanword misspelt' },
  { q: 'ຄລາມມິເຕີ', expect: 'TE-CLM-007', kind: 'LO loanword' },
  { q: 'ແຄລມມິເຕີ', expect: 'TE-CLM-007', kind: 'LO loanword misspelt' },
  { q: 'ເຄື່ອງປັ່ນໄຟ', expect: 'PE-GEN-011', kind: 'LO partial' },
  { q: 'ເຄືອງປັນໄຟ', expect: 'PE-GEN-011', kind: 'LO two tone marks missing' },
  { q: 'ດັບເພີງ', expect: 'SF-FIR-010', kind: 'LO partial' },
  { q: 'ໝວກນິລະໄພ', expect: 'SF-PPE-005', kind: 'LO partial' },
  { q: 'ໝວກນິລະໄພ PPE', expect: 'SF-PPE-005', kind: 'LO + EN mixed' },
  { q: 'ໝໍ້ແປງ 630 kVA', expect: 'EE-TRF-001', kind: 'LO + spec' },
  // Thai
  { q: 'หม้อแปลงไฟฟ้า', expect: 'EE-TRF-001', kind: 'TH partial' },
  { q: 'หมอแปลง', expect: 'EE-TRF-001', kind: 'TH missing tone mark' },
  { q: 'เครื่องอัดอากาศ', expect: 'IM-CMP-002', kind: 'TH partial' },
  { q: 'เบรกเกอร์', expect: 'EE-MCB-008', kind: 'TH loanword' },
  { q: 'เบรคเกอร์', expect: 'EE-MCB-008', kind: 'TH loanword misspelt' },
  { q: 'แคลมป์มิเตอร์', expect: 'TE-CLM-007', kind: 'TH loanword' },
  { q: 'แคลมมิเตอ', expect: 'TE-CLM-007', kind: 'TH loanword misspelt' },
  { q: 'สว่านเจาะ', expect: 'TE-DRL-012', kind: 'TH partial' },
]

// ─── Approaches ──────────────────────────────────────────────────────────────────────────────────────────────
const likeEscape = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`)
const patterns = (terms: string[]) => terms.filter(Boolean).map(t => `%${likeEscape(t)}%`)
const terms = (q: string) => norm(q).split(' ').filter(Boolean)

interface Answer { families: string[]; total: number; step?: string }
type Approach = (c: pg.ClientBase, q: string) => Promise<Answer>

const LIST = `select family, count(*) over () as total from ${SCHEMA}.products`
/** One `col ILIKE $n` per term: `ILIKE ALL(array)` cannot use a pg_trgm index, separate ANDed conditions can. */
const ilikeAll = (col: string, pats: string[], first = 1) =>
  pats.length ? pats.map((_, i) => `${col} ilike $${first + i}`).join(' and ') : 'true'
const toAnswer = (r: pg.QueryResult, step?: string): Answer => ({
  families: r.rows.map(x => x.family as string),
  total: r.rows.length ? Number(r.rows[0].total) : 0,
  ...(step ? { step } : {}),
})

/** A: ILIKE per term on the normalised text, no index (what the browser does today, server side). */
const A: Approach = async (c, q) => {
  await c.query('begin')
  await c.query('set local enable_bitmapscan = off')
  await c.query('set local enable_indexscan = off')
  const p = patterns(terms(q))
  const r = await c.query(`${LIST} where ${ilikeAll('search_text', p)} order by id limit ${TOP}`, p)
  await c.query('commit')
  return toAnswer(r)
}
/** B: the same ILIKE, accelerated by a pg_trgm GIN index. */
const B: Approach = async (c, q) => {
  const p = patterns(terms(q))
  return toAnswer(await c.query(`${LIST} where ${ilikeAll('search_text', p)} order by id limit ${TOP}`, p))
}
/** C: pg_trgm word similarity on the compact text (typo tolerant), ranked. */
const C: Approach = async (c, q) =>
  toAnswer(await c.query(
    `select family, count(*) over () as total from ${SCHEMA}.products
     where $1 <% search_compact order by word_similarity($1, search_compact) desc, id limit ${TOP}`, [compact(q)]))
/** D: normalised substring (spaces ignored) → tone-insensitive substring → pg_trgm similarity. */
const D: Approach = async (c, q) => {
  const t = terms(q)
  const p1 = patterns(t.map(compact))
  let r = await c.query(`${LIST} where ${ilikeAll('search_compact', p1)} order by id limit ${TOP}`, p1)
  if (r.rows.length) return toAnswer(r, 'D1 substring')
  const p2 = patterns(t.map(loose))
  r = await c.query(`${LIST} where ${ilikeAll('search_loose', p2)} order by id limit ${TOP}`, p2)
  if (r.rows.length) return toAnswer(r, 'D2 no tone marks')
  return { ...(await C(c, q)), step: 'D3 similarity' }
}
/** E: app-built 2/3-gram text[] + GIN. Containment for substrings, overlap ratio for typos. */
const E: Approach = async (c, q) => {
  const t = terms(q).map(compact)
  const grams = [...new Set(t.flatMap(x => ngrams(x, Array.from(x).length >= 3 ? [3] : [2])))]
  let r = await c.query(
    `${LIST} where grams @> $1 and ${ilikeAll('search_compact', patterns(t), 2)} order by id limit ${TOP}`,
    [grams, ...patterns(t)])
  if (r.rows.length) return toAnswer(r, 'E1 contains')
  const qGrams = [...new Set(t.flatMap(x => ngrams(x, [2])))]
  r = await c.query(
    `select family, count(*) over () as total from (
       select id, family, (select count(*) from unnest(grams) g where g = any($1)) as hit
       from ${SCHEMA}.products where grams && $1) s
     where hit >= ceil(cardinality($1) * 0.6) order by hit desc, id limit ${TOP}`, [qGrams])
  return toAnswer(r, 'E2 bigram overlap ≥ 60%')
}
const APPROACHES: Record<string, Approach> = { A, B, C, D, E }

// ─── Run ─────────────────────────────────────────────────────────────────────────────────────────────────────
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!
}
const ms = (x: number) => Math.round(x * 100) / 100

async function main() {
  const args = process.argv.slice(2)
  const keep = args.includes('--keep')
  const outIdx = args.indexOf('--out')
  const out = outIdx >= 0 ? args[outIdx + 1] : undefined

  const target = assertLocalDatabase({
    databaseUrl: process.env.TEST_DATABASE_URL, nodeEnv: process.env.NODE_ENV ?? 'test', allowedDatabases: 'nblao_test',
  })
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL })
  await client.connect()
  console.log(`Spike P0-04 on ${target.database}@${target.host}:${target.port}, schema ${SCHEMA}`)
  const report: Record<string, unknown> = {}
  try {
    const env = await client.query(`select version(), datcollate, datctype, datlocprovider
      from pg_database where datname = current_database()`)
    report.environment = env.rows[0]

    await client.query(`drop schema if exists ${SCHEMA} cascade`)
    await client.query(`create schema ${SCHEMA}`)
    await client.query(`create extension pg_trgm schema ${SCHEMA}`)
    await client.query(`set search_path = ${SCHEMA}`)
    await client.query(`create table ${SCHEMA}.products (
      id int primary key, family text not null, sku text not null,
      search_text text not null, search_compact text not null, search_loose text not null, grams text[] not null)`)

    const f = await loadFamilies()
    const rows = buildRows(f)
    let t0 = performance.now()
    for (let i = 0; i < rows.length; i += 500) {
      const batch = rows.slice(i, i + 500)
      const values: unknown[] = []
      const tuples = batch.map((r, j) => {
        const st = norm(r.text)
        values.push(r.id, r.family, r.sku, st, compact(r.text), loose(r.text), ngrams(compact(r.text)))
        const b = j * 7
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7})`
      })
      await client.query(`insert into ${SCHEMA}.products values ${tuples.join(',')}`, values)
    }
    const insertMs = performance.now() - t0

    const indexes: Record<string, string> = {
      idx_text_trgm: `create index idx_text_trgm on ${SCHEMA}.products using gin (search_text gin_trgm_ops)`,
      idx_compact_trgm: `create index idx_compact_trgm on ${SCHEMA}.products using gin (search_compact gin_trgm_ops)`,
      idx_loose_trgm: `create index idx_loose_trgm on ${SCHEMA}.products using gin (search_loose gin_trgm_ops)`,
      idx_grams: `create index idx_grams on ${SCHEMA}.products using gin (grams)`,
    }
    const indexStats: Record<string, { buildMs: number; size: string }> = {}
    for (const [name, sql] of Object.entries(indexes)) {
      t0 = performance.now()
      await client.query(sql)
      const buildMs = ms(performance.now() - t0)
      const size = await client.query(`select pg_size_pretty(pg_relation_size($1::regclass)) as s`, [`${SCHEMA}.${name}`])
      indexStats[name] = { buildMs, size: size.rows[0].s }
    }
    await client.query(`analyze ${SCHEMA}.products`)
    const tableSize = await client.query(`select pg_size_pretty(pg_total_relation_size('${SCHEMA}.products')) as s`)
    report.data = { rows: rows.length, families: f.families.length, insertMs: ms(insertMs), tableSize: tableSize.rows[0].s, indexes: indexStats }

    // pg_trgm view of Lao and Thai words in this database's locale.
    const probe = await client.query(`select
      cardinality(show_trgm('ໝໍ້ແປງໄຟຟ້າແຮງສູງ')) as lo_trgm, cardinality(show_trgm('หม้อแปลงไฟฟ้า')) as th_trgm,
      similarity('ໝໍ້ແປງໄຟຟ້າ', 'ໝໍແປງໄຟຟ້າ') as lo_sim_tone, word_similarity('ແປງໄຟ', 'ໝໍ້ແປງໄຟຟ້າແຮງສູງ') as lo_wsim_mid`)
    report.trgmProbe = probe.rows[0]

    const thIdx = args.indexOf('--threshold')
    const threshold = thIdx >= 0 ? Number(args[thIdx + 1]) : 0.5
    if (!(threshold > 0 && threshold < 1)) throw new Error('--threshold must be between 0 and 1')
    report.wordSimilarityThreshold = threshold
    await client.query(`set pg_trgm.word_similarity_threshold = ${threshold}`)

    const results: Record<string, unknown>[] = []
    const pooled: Record<string, number[]> = Object.fromEntries(Object.keys(APPROACHES).map(k => [k, []]))
    for (const query of QUERIES) {
      const row: Record<string, unknown> = { q: query.q, kind: query.kind, expect: query.expect }
      for (const [name, run] of Object.entries(APPROACHES)) {
        let answer: Answer = { families: [], total: 0 }
        for (let i = 0; i < WARMUP; i++) answer = await run(client, query.q)
        const times: number[] = []
        for (let i = 0; i < RUNS; i++) {
          const s = performance.now()
          await run(client, query.q)
          times.push(performance.now() - s)
        }
        pooled[name]!.push(...times)
        row[name] = {
          found: answer.families.includes(query.expect),
          firstIsExpected: answer.families[0] === query.expect,
          total: answer.total,
          step: answer.step,
          p50: ms(pct(times, 50)),
          p95: ms(pct(times, 95)),
        }
      }
      results.push(row)
    }
    report.queries = results
    report.summary = Object.fromEntries(Object.keys(APPROACHES).map(k => {
      const found = results.filter(r => (r[k] as { found: boolean }).found).length
      return [k, { found: `${found}/${results.length}`, p50: ms(pct(pooled[k]!, 50)), p95: ms(pct(pooled[k]!, 95)), max: ms(Math.max(...pooled[k]!)) }]
    }))

    // Index use (plans for one Lao query per approach).
    const lq = 'ແປງໄຟຟ້າ'
    const plan = async (sql: string, params: unknown[]) =>
      (await client.query(`explain ${sql}`, params)).rows.map(r => r['QUERY PLAN'] as string).join(' | ')
    report.plans = {
      B: await plan(`select id from ${SCHEMA}.products where search_text ilike $1`, patterns([norm(lq)])),
      C: await plan(`select id from ${SCHEMA}.products where $1 <% search_compact`, [compact(lq)]),
      D1: await plan(`select id from ${SCHEMA}.products where search_compact ilike $1`, patterns([compact(lq)])),
      D2: await plan(`select id from ${SCHEMA}.products where search_loose ilike $1`, patterns([loose('ໝໍແປງ')])),
      E1: await plan(`select id from ${SCHEMA}.products where grams @> $1`, [ngrams(compact(lq), [3])]),
    }

    console.log(JSON.stringify({ environment: report.environment, data: report.data, trgmProbe: report.trgmProbe, summary: report.summary }, null, 2))
    console.log('\n| Query | Kind | A | B | C | D | E |\n|---|---|---|---|---|---|---|')
    for (const r of results) {
      const cell = (k: string) => {
        const x = r[k] as { found: boolean; total: number; step?: string }
        return `${x.found ? '✓' : '✗'} ${x.total}${x.step ? ` (${x.step.split(' ')[0]})` : ''}`
      }
      console.log(`| ${r.q} | ${r.kind} | ${cell('A')} | ${cell('B')} | ${cell('C')} | ${cell('D')} | ${cell('E')} |`)
    }
    console.log('\nPlans:', JSON.stringify(report.plans, null, 2))
    if (out) writeFileSync(out, JSON.stringify(report, null, 2))
  } finally {
    if (!keep) await client.query(`drop schema if exists ${SCHEMA} cascade`)
    await client.end()
    console.log(keep ? `Schema ${SCHEMA} kept.` : `Schema ${SCHEMA} dropped.`)
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
})
