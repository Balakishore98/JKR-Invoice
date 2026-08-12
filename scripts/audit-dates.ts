/**
 * Re-parses the Excel archive and reports invoices whose stored date disagrees
 * with the source sheet.
 *
 *   npm run audit:dates            # report only
 *   npm run audit:dates -- --fix   # correct the stored dates
 *
 * The import scripts only ever ADD missing invoices; they never revisit rows
 * already present. So a row written by an older, buggier parser keeps its bad
 * value forever — #6076 sat on 2026-09-27 when both its own sheet and the
 * register say 27.09.2025, which put a phantom month on the dashboard and
 * misfiled the invoice into the wrong financial year.
 *
 * Only the date is touched. Amounts are left exactly as filed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { readWorkbook } from '../src/main/services/excel/readSheet'
import { parseInvoiceSheet } from '../src/main/services/excel/parseInvoiceSheet'
import { quit } from './quit'

const fix = process.argv.includes('--fix')
const sourceFlag = process.argv.indexOf('--source')
const SOURCE_DIR =
  sourceFlag >= 0 && process.argv[sourceFlag + 1]
    ? process.argv[sourceFlag + 1]!
    : path.join(process.env.USERPROFILE ?? 'C:\\Users\\Balakishore', 'Dropbox', 'jkr')

/**
 * Excel autosave snapshots and cloud-sync conflict copies are mid-edit states,
 * not filed records. Trusting them here would have rewritten five correct dates
 * in December 2022 and May 2024 to whatever the sheet happened to hold at the
 * moment the autosave fired.
 */
const NOT_AUTHORITATIVE = /\(autosaved\)|conflicted copy|autorecovered|\bcopy\b/i

function listExcelFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (
        entry.name.toLowerCase().endsWith('.xlsx') &&
        !entry.name.startsWith('~$') &&
        !NOT_AUTHORITATIVE.test(entry.name)
      ) {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found.sort()
}

/**
 * A sheet named for its invoice number is the invoice's own copy; anything else
 * claiming that number is a loose duplicate elsewhere in the archive. Only the
 * named sheet is trusted, so a stray copy cannot rewrite a good date.
 */
function sheetOwnsInvoice(sheetName: string, invoiceNo: number): boolean {
  return new RegExp(`\\b${invoiceNo}\\b`).test(sheetName)
}

async function main(): Promise<void> {
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const db = getDb()

  const stored = new Map<number, string>()
  for (const row of db.prepare('SELECT invoice_no n, invoice_date d FROM invoices').all() as {
    n: number
    d: string
  }[]) {
    stored.set(row.n, row.d)
  }
  console.log(`Database holds ${stored.size} invoices.`)
  console.log(fix ? 'Mode: FIXING\n' : 'Mode: REPORT ONLY\n')

  const mismatches: {
    invoiceNo: number
    stored: string
    source: string
    file: string
    sheet: string
  }[] = []
  const seen = new Set<number>()

  for (const file of listExcelFiles(SOURCE_DIR)) {
    let sheets
    try {
      sheets = await readWorkbook(file)
    } catch {
      continue
    }
    for (const sheet of sheets) {
      let parsed
      try {
        parsed = parseInvoiceSheet(sheet.grid)
      } catch {
        continue
      }
      if (!parsed?.invoiceDate) continue
      if (!sheetOwnsInvoice(sheet.name, parsed.invoiceNo)) continue
      if (seen.has(parsed.invoiceNo)) continue
      seen.add(parsed.invoiceNo)

      const current = stored.get(parsed.invoiceNo)
      if (current && current !== parsed.invoiceDate) {
        mismatches.push({
          invoiceNo: parsed.invoiceNo,
          stored: current,
          source: parsed.invoiceDate,
          file: path.relative(SOURCE_DIR, file),
          sheet: sheet.name
        })
      }
    }
  }

  mismatches.sort((a, b) => a.invoiceNo - b.invoiceNo)
  console.log(`Checked ${seen.size} invoice sheets against the database.\n`)

  if (mismatches.length === 0) {
    console.log('Every stored date matches its source sheet.')
  } else {
    console.log(`${mismatches.length} date mismatch(es):\n`)
    for (const m of mismatches) {
      const flag = m.stored.slice(0, 4) !== m.source.slice(0, 4) ? '  <-- WRONG YEAR' : ''
      console.log(
        `  #${m.invoiceNo}  stored ${m.stored}  source ${m.source}${flag}\n` +
          `          ${m.file} :: ${m.sheet}`
      )
    }

    if (fix) {
      const update = db.prepare('UPDATE invoices SET invoice_date = ? WHERE invoice_no = ?')
      db.transaction(() => {
        for (const m of mismatches) update.run(m.source, m.invoiceNo)
      })()
      console.log(`\nCorrected ${mismatches.length} date(s).`)
    } else {
      console.log('\nRe-run with --fix to correct them.')
    }
  }
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
