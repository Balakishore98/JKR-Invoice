/**
 * Proves backup and restore actually work, against a copy of the real database.
 *
 *   npm run verify:backup
 *
 * Takes a backup, destroys the database, restores from the backup, and checks
 * every table came back with the same row counts and the same spot-check
 * invoice. Untested backups are worthless — this is the test.
 */
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let failures = 0
function check(label: string, condition: boolean, detail = ''): void {
  if (condition) {
    console.log(`ok    ${label}`)
  } else {
    failures++
    console.log(`FAIL  ${label}${detail ? ' - ' + detail : ''}`)
  }
}

async function main(): Promise<void> {
  const Database = (await import('better-sqlite3')).default

  // Work on a copy of the live database so the real one is never at risk.
  const live = path.join(process.env.APPDATA ?? '', 'jkr-billing-software', 'jkr-billing.sqlite3')
  const source = fs.existsSync(live) ? live : path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  if (!fs.existsSync(source)) {
    console.log('No database found to test against.')
    app.exit(1)
    return
  }

  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'jkr-backup-test-'))
  const workingDb = path.join(sandbox, 'jkr-billing.sqlite3')
  const backupFolder = path.join(sandbox, 'backups')

  // VACUUM INTO gives a clean copy of the live data to experiment on.
  const original = new Database(source, { readonly: true })
  original.prepare('VACUUM INTO ?').run(workingDb)
  original.close()

  process.env.JKR_DB_PATH = workingDb
  const { getDb, closeDb } = await import('../src/main/db/client')
  const { createBackup, inspectBackup, restoreBackup, listBackups } = await import(
    '../src/main/services/backup'
  )

  const db = getDb()
  const before = {
    invoices: (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c,
    items: (db.prepare('SELECT COUNT(*) c FROM invoice_items').get() as { c: number }).c,
    customers: (db.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c,
    products: (db.prepare('SELECT COUNT(*) c FROM products').get() as { c: number }).c,
    nextNo: (db.prepare('SELECT next_invoice_no n FROM company_settings').get() as { n: number }).n,
    sig: (
      db.prepare('SELECT LENGTH(signature_image) l FROM company_settings').get() as {
        l: number | null
      }
    ).l,
    sample: db.prepare('SELECT * FROM invoices WHERE invoice_no = 6193').get() as
      | Record<string, unknown>
      | undefined
  }
  console.log(
    `Working copy: ${before.invoices} invoices, ${before.items} line items, ` +
      `${before.customers} customers, ${before.products} products\n`
  )

  // ---- Back up -----------------------------------------------------------
  const backup = createBackup(db, backupFolder)
  check('backup file written', fs.existsSync(backup.path), backup.path)
  check('backup reports invoice count', backup.invoiceCount === before.invoices,
    `${backup.invoiceCount} vs ${before.invoices}`)

  const inspected = inspectBackup(backup.path)
  check('backup validates', inspected.ok, inspected.message)
  check('validation counts match', inspected.invoiceCount === before.invoices)

  // A non-database file must be refused rather than silently restored.
  const junk = path.join(sandbox, 'not-a-backup.sqlite3')
  fs.writeFileSync(junk, 'this is not a database')
  check('junk file rejected', inspectBackup(junk).ok === false)

  // ---- Destroy the database ---------------------------------------------
  closeDb()
  fs.rmSync(workingDb, { force: true })
  fs.rmSync(`${workingDb}-wal`, { force: true })
  fs.rmSync(`${workingDb}-shm`, { force: true })
  check('database deleted', !fs.existsSync(workingDb))

  // ---- Restore -----------------------------------------------------------
  restoreBackup(backup.path)
  check('database restored to disk', fs.existsSync(workingDb))

  const restored = new Database(workingDb, { readonly: true })
  const after = {
    invoices: (restored.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c,
    items: (restored.prepare('SELECT COUNT(*) c FROM invoice_items').get() as { c: number }).c,
    customers: (restored.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c,
    products: (restored.prepare('SELECT COUNT(*) c FROM products').get() as { c: number }).c,
    nextNo: (
      restored.prepare('SELECT next_invoice_no n FROM company_settings').get() as { n: number }
    ).n,
    sig: (
      restored.prepare('SELECT LENGTH(signature_image) l FROM company_settings').get() as {
        l: number | null
      }
    ).l,
    sample: restored.prepare('SELECT * FROM invoices WHERE invoice_no = 6193').get() as
      | Record<string, unknown>
      | undefined
  }
  restored.close()

  check(`invoices restored (${after.invoices})`, after.invoices === before.invoices,
    `${after.invoices} vs ${before.invoices}`)
  check(`line items restored (${after.items})`, after.items === before.items)
  check(`customers restored (${after.customers})`, after.customers === before.customers)
  check(`products restored (${after.products})`, after.products === before.products)
  check('invoice counter preserved', after.nextNo === before.nextNo,
    `${after.nextNo} vs ${before.nextNo}`)
  check('signature image preserved', after.sig === before.sig, `${after.sig} vs ${before.sig}`)
  check(
    'spot-check invoice #6193 identical',
    JSON.stringify(after.sample) === JSON.stringify(before.sample)
  )
  check('older snapshots still listed', listBackups(backupFolder).length >= 1)

  try {
    fs.rmSync(sandbox, { recursive: true, force: true })
  } catch {
    // A temp folder that will not delete is not a test failure.
  }
  console.log(failures === 0 ? '\nBackup and restore verified.' : `\n${failures} check(s) FAILED.`)
}

main()
  .then(() => app.exit(failures === 0 ? 0 : 1))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
