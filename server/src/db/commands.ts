/**
 * Database-writing commands. Each one calls assertLocalDatabase() before doing anything, and the Prisma CLI
 * child process receives exactly the DATABASE_URL that was checked.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { assertLocalDatabase, type LocalDatabaseTarget } from './assertLocalDatabase.ts'
import { createDatabaseClient } from './client.ts'
import { loadDemoCatalog, seedDemoCatalog, type SeedSummary } from './seed.ts'
import type { PrismaClient } from '../generated/prisma/client.ts'
import { importMasterData } from '../master/import.ts'

export interface CommandEnv {
  DATABASE_URL?: string | undefined
  NODE_ENV?: string | undefined
  ALLOWED_LOCAL_DATABASES?: string | undefined
}

const SERVER_DIR = path.resolve(import.meta.dirname, '../..')

export function guardTarget(env: CommandEnv): LocalDatabaseTarget {
  return assertLocalDatabase({ databaseUrl: env.DATABASE_URL, nodeEnv: env.NODE_ENV, allowedDatabases: env.ALLOWED_LOCAL_DATABASES })
}

function runPrisma(args: string[], env: CommandEnv): Promise<void> {
  const prismaCli = path.join(SERVER_DIR, 'node_modules', 'prisma', 'build', 'index.js')
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [prismaCli, ...args], {
      cwd: SERVER_DIR,
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: env.DATABASE_URL, NODE_ENV: env.NODE_ENV },
    })
    child.on('error', reject)
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`prisma ${args.join(' ')} exited with code ${code}`))))
  })
}

/** Applies committed migrations (never creates new ones). */
export async function migrate(env: CommandEnv): Promise<LocalDatabaseTarget> {
  const target = guardTarget(env)
  await runPrisma(['migrate', 'deploy'], env)
  return target
}

/** Reviewed master data files committed with the code (P1-05); see prisma/master-data/SOURCES.md. */
export const MASTER_DATA_DIR = path.join(SERVER_DIR, 'prisma', 'master-data')
const SEEDED_MASTER_KINDS = ['provinces', 'districts', 'villages'] as const

/** Rows per imported file: the same on every run, like the catalog summary (what changed is in the audit log). */
export type MasterSeedSummary = Partial<Record<(typeof SEEDED_MASTER_KINDS)[number], { rows: number }>>

/**
 * Imports the committed provinces/districts/villages files that exist, in parent-first order. Writes (and audits)
 * only when a file differs from the database, so seeding again changes nothing. A file with problems stops the seed.
 */
export async function seedMasterData(prisma: PrismaClient, dir: string = MASTER_DATA_DIR): Promise<MasterSeedSummary> {
  const summary: MasterSeedSummary = {}
  for (const kind of SEEDED_MASTER_KINDS) {
    const file = path.join(dir, `${kind}.csv`)
    if (!existsSync(file)) continue
    const bytes = readFileSync(file)
    const options = { now: new Date(), fileName: `${kind}.csv` }
    let report = await importMasterData(prisma, kind, bytes, { ...options, apply: false })
    if (report.errors.length === 0 && report.created + report.updated > 0) report = await importMasterData(prisma, kind, bytes, { ...options, apply: true })
    if (report.errors.length > 0) {
      throw new Error(`${kind}.csv has ${report.errors.length} problem(s); run pnpm master:import ${kind} prisma/master-data/${kind}.csv to see them.`)
    }
    summary[kind] = { rows: report.rows }
  }
  return summary
}

export async function seed(env: CommandEnv): Promise<SeedSummary & { masterData: MasterSeedSummary }> {
  guardTarget(env)
  const { prisma } = createDatabaseClient({ databaseUrl: env.DATABASE_URL ?? '', nodeEnv: env.NODE_ENV, allowedDatabases: env.ALLOWED_LOCAL_DATABASES })
  try {
    const catalog = await seedDemoCatalog(prisma, await loadDemoCatalog())
    return { ...catalog, masterData: await seedMasterData(prisma) }
  } finally {
    await prisma.$disconnect()
  }
}

/** Drops every table in the target database, re-applies all migrations and re-seeds the demo catalog and master data. */
export async function reset(env: CommandEnv): Promise<Awaited<ReturnType<typeof seed>>> {
  guardTarget(env)
  await runPrisma(['migrate', 'reset', '--force'], env)
  return seed(env)
}
