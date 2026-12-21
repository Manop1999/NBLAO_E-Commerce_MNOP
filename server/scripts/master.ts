/**
 * `pnpm master:import <provinces|districts|villages|units> <file.csv> [--apply]` (P1-05).
 *
 * Without --apply it only reports what would change (new / changed / unchanged / missing rows and every problem
 * with its spreadsheet row). With --apply it writes, all or nothing, and records `master_data.imported` in the
 * audit log. Rows are never deleted. Refuses anything but an allow-listed local database (assertLocalDatabase).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { UnsafeDatabaseTargetError } from '../src/db/assertLocalDatabase.ts'
import { createDatabaseClient } from '../src/db/client.ts'
import { importMasterData, type ImportReport } from '../src/master/import.ts'
import { isMasterKind, MASTER_KINDS } from '../src/master/parseFile.ts'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const [kind, file] = args.filter(arg => arg !== '--apply')
const USAGE = `Usage: pnpm master:import <${MASTER_KINDS.join('|')}> <file.csv> [--apply]`

function print(report: ImportReport): void {
  console.log(`${report.kind}: ${report.rows} row(s) in the file (sha256 ${report.sha256.slice(0, 12)}…)`)
  if (report.errors.length > 0) {
    console.log(`\n${report.errors.length} problem(s), nothing was written:`)
    for (const error of report.errors.slice(0, 200)) console.log(`  ${error.row ? `row ${error.row}: ` : ''}${error.message}`)
    if (report.errors.length > 200) console.log(`  … and ${report.errors.length - 200} more`)
    return
  }
  console.log(`  new: ${report.created}, changed: ${report.updated}, unchanged: ${report.unchanged}`)
  if (report.missing > 0) {
    console.log(`  in the database but not in the file (kept, not deleted): ${report.missing}`)
    console.log(`    ${report.missingSample.join(', ')}${report.missing > report.missingSample.length ? ', …' : ''}`)
  }
  console.log(report.applied ? '\nWritten. Recorded in the audit log as master_data.imported.' : '\nPreview only. Run again with --apply to write.')
}

async function main(): Promise<void> {
  if (!kind || !file || !isMasterKind(kind)) {
    console.error(USAGE)
    process.exitCode = 1
    return
  }
  const { prisma } = createDatabaseClient({ databaseUrl: process.env.DATABASE_URL ?? '', nodeEnv: process.env.NODE_ENV, allowedDatabases: process.env.ALLOWED_LOCAL_DATABASES })
  try {
    const report = await importMasterData(prisma, kind, readFileSync(file), { apply, now: new Date(), fileName: path.basename(file) })
    print(report)
    if (report.errors.length > 0) process.exitCode = 1
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof UnsafeDatabaseTargetError ? error.message : error)
  process.exitCode = 1
})
