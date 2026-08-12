/**
 * Command-line front end to the Excel importer the app itself uses.
 *
 *   npm run import:missing -- --dry-run
 *   npm run import:missing
 *   npm run import:missing -- --source "C:/path/to/jkr"
 *
 * The logic lives in src/main/services/excel/importInvoices.ts so this and the
 * in-app "Check Excel folder now" button cannot drift apart. Existing rows are
 * never touched, so it is safe to re-run: it exists because a parser fix can
 * recover invoices an earlier run dropped — #6173 was lost when a loose "P.O."
 * test matched the "PO" inside a customer's address ("OPP. TRAFFIC POLICE
 * STATION") and skipped the row holding the date.
 */
import fs from 'node:fs'
import path from 'node:path'
import { quit } from './quit'

const dryRun = process.argv.includes('--dry-run')

// The Dropbox folder is the one the staff actually work in, from whichever PC
// they happen to be at. Any copy of it on a local drive goes stale within days
// and silently hides new invoices, so it is never the default.
const sourceFlag = process.argv.indexOf('--source')
const SOURCE_DIR =
  sourceFlag >= 0 && process.argv[sourceFlag + 1]
    ? process.argv[sourceFlag + 1]!
    : path.join(process.env.USERPROFILE ?? 'C:\\Users\\Balakishore', 'Dropbox', 'jkr')

async function main(): Promise<void> {
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const { importInvoicesFromExcel } = await import('../src/main/services/excel/importInvoices')
  const db = getDb()

  console.log(`Database holds ${(db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c} invoices.`)
  console.log(`Source: ${SOURCE_DIR}`)
  console.log(dryRun ? 'Mode: DRY RUN\n' : 'Mode: IMPORTING\n')

  const result = await importInvoicesFromExcel(db, { folder: SOURCE_DIR, dryRun })

  if (!result.ok) {
    console.error(result.message)
    throw new Error(result.message)
  }

  console.log(`Scanned ${result.filesScanned} workbook(s).\n`)

  if (result.imported.length === 0) {
    console.log('Nothing missing — every invoice in the archive is already in the database.')
  } else {
    console.log(`${result.imported.length} invoice(s) present in the archive but missing:\n`)
    for (const row of result.imported) {
      console.log(
        `  #${row.invoiceNo}  ${row.date}  ${row.customerName.slice(0, 34).padEnd(34)} ` +
          `net ${row.netTotal.toLocaleString('en-IN').padStart(10)}   ${row.file} :: ${row.sheet}`
      )
    }
    console.log(dryRun ? '\n(dry run — nothing written)' : `\nImported ${result.imported.length}.`)
  }

  if (result.skipped.length > 0) {
    console.log(`\n${result.skipped.length} sheet(s) skipped:`)
    for (const row of result.skipped) {
      console.log(`  #${row.invoiceNo}  ${row.reason}  (${row.file} :: ${row.sheet})`)
    }
  }

  if (result.counterMovedTo) console.log(`\nInvoice counter moved to ${result.counterMovedTo}.`)

  console.log(
    `\nDatabase now holds ${(db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c} invoices.`
  )
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    quit(1)
  })
