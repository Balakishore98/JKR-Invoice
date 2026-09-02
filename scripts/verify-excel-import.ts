/**
 * Proves the in-app Excel importer adds what it should and, more importantly,
 * refuses what it should.
 *
 *   npm run verify:excel
 *
 * Runs against a throwaway copy of the real database and the real Dropbox
 * archive, so it exercises the same workbooks the staff actually save. The
 * live database is never opened for writing.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { quit } from './quit'

const ARCHIVE = path.join(process.env.USERPROFILE ?? '', 'Dropbox', 'jkr')

let failures = 0
function check(label: string, condition: boolean, detail = ''): void {
  console.log(`${condition ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` - ${detail}` : ''}`)
  if (!condition) failures++
}

async function main(): Promise<void> {
  const live = path.join(process.env.APPDATA ?? '', 'jkr-billing-software', 'jkr-billing.sqlite3')
  if (!fs.existsSync(live)) throw new Error(`No installed database at ${live}`)
  if (!fs.existsSync(ARCHIVE)) throw new Error(`No Excel archive at ${ARCHIVE}`)

  const scratch = path.join(os.tmpdir(), `jkr-excel-test-${process.pid}.sqlite3`)
  fs.copyFileSync(live, scratch)
  process.env.JKR_DB_PATH = scratch

  const { getDb, closeDb } = await import('../src/main/db/client')
  const { importInvoicesFromExcel } = await import('../src/main/services/excel/importInvoices')
  const db = getDb()

  const before = (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c
  console.log(`Working copy holds ${before} invoices.`)
  console.log(`Archive: ${ARCHIVE}\n`)

  // 1. A full scan against an up-to-date database must be a no-op.
  const first = await importInvoicesFromExcel(db, { folder: ARCHIVE })
  check('scan succeeds', first.ok, first.message)
  check('scanned the archive', first.filesScanned > 100, `${first.filesScanned} workbooks`)
  check(
    'nothing added when already up to date',
    first.imported.length === 0,
    first.imported.map((i) => `#${i.invoiceNo}`).join(' ') || 'none'
  )
  check(
    'invoice count unchanged',
    (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c === before
  )

  // 3. Delete a recent invoice and confirm the scan brings back exactly it,
  //    with the figures the sheet carries.
  // Must be an invoice that genuinely exists in the archive. Picking the
  // highest number outright breaks as soon as one is raised in the app: #6197
  // was created here, not in Excel, so no scan could ever bring it back.
  const target = db
    .prepare(
      `SELECT invoice_no n, customer_name c, net_total v, invoice_date d
       FROM invoices
       WHERE source IN ('excel_import', 'legacy_import')
       ORDER BY invoice_no DESC LIMIT 1`
    )
    .get() as { n: number; c: string; v: number; d: string }
  const targetId = db.prepare('SELECT id FROM invoices WHERE invoice_no = ?').get(target.n) as {
    id: number
  }
  db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(targetId.id)
  db.prepare('DELETE FROM invoices WHERE invoice_no = ?').run(target.n)
  console.log(`\nRemoved #${target.n} (${target.c}) to simulate a bill typed in Excel.`)

  const second = await importInvoicesFromExcel(db, { folder: ARCHIVE })
  check('the missing invoice is found', second.imported.length === 1, `${second.imported.length} added`)
  const restored = second.imported[0]
  check('it is the right one', restored?.invoiceNo === target.n, `#${restored?.invoiceNo}`)
  check(
    'amount matches what the sheet says',
    !!restored && Math.abs(restored.netTotal - target.v) < 0.5,
    `${restored?.netTotal} vs ${target.v}`
  )
  check('date matches', restored?.date === target.d, `${restored?.date} vs ${target.d}`)
  check(
    'line items came with it',
    (
      db
        .prepare(
          'SELECT COUNT(*) c FROM invoice_items WHERE invoice_id = (SELECT id FROM invoices WHERE invoice_no = ?)'
        )
        .get(target.n) as { c: number }
    ).c > 0
  )
  check(
    'marked as an Excel import',
    (db.prepare('SELECT source s FROM invoices WHERE invoice_no = ?').get(target.n) as { s: string })
      .s === 'excel_import'
  )
  check(
    'total is back to where it started',
    (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c === before
  )

  // 4. Existing invoices must never be rewritten. Change one, rescan, confirm
  //    the edit survives — the importer only ever adds.
  db.prepare("UPDATE invoices SET customer_name = 'SENTINEL' WHERE invoice_no = ?").run(target.n)
  const third = await importInvoicesFromExcel(db, { folder: ARCHIVE })
  check('rescan adds nothing', third.imported.length === 0)
  check(
    'an invoice already present is never overwritten',
    (db.prepare('SELECT customer_name c FROM invoices WHERE invoice_no = ?').get(target.n) as {
      c: string
    }).c === 'SENTINEL'
  )

  // 5. A missing folder is a message, not a crash.
  const absent = await importInvoicesFromExcel(db, { folder: path.join(os.tmpdir(), 'no-such-jkr') })
  check('missing folder reports cleanly', !absent.ok && /not found/i.test(absent.message))

  // 6. Dry run must write nothing.
  db.prepare('DELETE FROM invoice_items WHERE invoice_id = (SELECT id FROM invoices WHERE invoice_no = ?)').run(target.n)
  db.prepare('DELETE FROM invoices WHERE invoice_no = ?').run(target.n)
  const dry = await importInvoicesFromExcel(db, { folder: ARCHIVE, dryRun: true })
  check('dry run reports what it would add', dry.imported.length === 1)
  check(
    'dry run writes nothing',
    (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c === before - 1
  )

  // 7. The plausibility guard. Run last, because proving it means wiping a
  //    stretch of history so that genuine archive invoices fall outside the
  //    range the importer is willing to believe.
  //
  //    This has to be constructed rather than taken from the archive: the
  //    fill-series typos that motivated the guard (6168 -> 6469 -> 6770,
  //    stepping by 301) live in the SALES register sheets, and a register does
  //    not parse as an invoice, so it never reaches this code at all.
  const CUTOFF = 6050
  db.prepare(
    'DELETE FROM invoice_items WHERE invoice_id IN (SELECT id FROM invoices WHERE invoice_no >= ?)'
  ).run(CUTOFF)
  db.prepare('DELETE FROM invoices WHERE invoice_no >= ?').run(CUTOFF)
  const counterBefore = (
    db.prepare('SELECT next_invoice_no n FROM company_settings WHERE id = 1').get() as { n: number }
  ).n
  const highest = (db.prepare('SELECT MAX(invoice_no) m FROM invoices').get() as { m: number }).m
  console.log(`
Wiped everything from #${CUTOFF}; highest known is now #${highest}.`)

  const guarded = await importInvoicesFromExcel(db, { folder: ARCHIVE })
  const ceiling = highest + 100
  const tooFar = guarded.skipped.filter((s) => /looks like a typo/.test(s.reason))
  check('numbers far beyond the latest are refused', tooFar.length > 0, `${tooFar.length} skipped`)
  check(
    'nothing above the ceiling was let in',
    guarded.imported.every((i) => i.invoiceNo <= ceiling),
    `ceiling ${ceiling}, highest imported ${Math.max(0, ...guarded.imported.map((i) => i.invoiceNo))}`
  )
  check(
    'invoices just inside the range are still imported',
    guarded.imported.some((i) => i.invoiceNo >= CUTOFF && i.invoiceNo <= ceiling),
    `${guarded.imported.length} imported`
  )
  check(
    'the counter is never dragged past what was imported',
    (db.prepare('SELECT next_invoice_no n FROM company_settings WHERE id = 1').get() as { n: number })
      .n <= Math.max(counterBefore, ceiling + 1)
  )

  closeDb()
  fs.rmSync(scratch, { force: true })
  for (const suffix of ['-wal', '-shm']) fs.rmSync(scratch + suffix, { force: true })

  console.log(failures ? `\n${failures} check(s) FAILED.` : '\nExcel import verified.')
  if (failures) throw new Error('excel import verification failed')
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    quit(1)
  })
