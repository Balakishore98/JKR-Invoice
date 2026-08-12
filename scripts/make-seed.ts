/**
 * Bakes the current records into `resources/seed.sqlite3`, which the installer
 * carries and lays down on a machine that has never run the app.
 *
 *   npm run seed:make
 *
 * Without this, installing on a second PC gives an empty ledger and the whole
 * history has to be moved by hand.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { quit } from './quit'

const SEED = path.join(process.cwd(), 'resources', 'seed.sqlite3')

async function main(): Promise<void> {
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  const sourceFlag = process.argv.indexOf('--from')
  const source =
    sourceFlag >= 0 && process.argv[sourceFlag + 1]
      ? process.argv[sourceFlag + 1]!
      : fs.existsSync(installed)
        ? installed
        : dev

  if (!fs.existsSync(source)) throw new Error(`No database at ${source}`)
  process.env.JKR_DB_PATH = source

  const { getDb } = await import('../src/main/db/client')
  const db = getDb()

  const counts = {
    invoices: (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c,
    items: (db.prepare('SELECT COUNT(*) c FROM invoice_items').get() as { c: number }).c,
    customers: (db.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c,
    products: (db.prepare('SELECT COUNT(*) c FROM products').get() as { c: number }).c,
    quotations: (db.prepare('SELECT COUNT(*) c FROM quotations').get() as { c: number }).c
  }
  console.log('Source :', source)
  console.log('Holding:', counts)

  fs.mkdirSync(path.dirname(SEED), { recursive: true })
  fs.rmSync(SEED, { force: true })
  // VACUUM INTO rather than a file copy: one checkpointed file, safe to take
  // even with the app running, and no -wal/-shm to ship alongside it.
  db.prepare('VACUUM INTO ?').run(SEED)

  // Strip everything tied to THIS machine before it goes into an installer.
  // The credential blobs are encrypted with this Windows account's DPAPI key,
  // so elsewhere they are undecryptable junk that also has no business being
  // distributed. The backup folder is a path that exists only here.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require('better-sqlite3')
  const seed = new Database(SEED)
  try {
    seed
      .prepare(
        `UPDATE company_settings SET
           gmail_app_password_enc = NULL,
           supabase_url           = NULL,
           supabase_anon_key_enc  = NULL,
           backup_folder          = NULL,
           last_backup_at         = NULL
         WHERE id = 1`
      )
      .run()
    seed.exec('DELETE FROM sync_outbox')
    seed.exec('VACUUM')
  } finally {
    seed.close()
  }

  const size = fs.statSync(SEED).size
  console.log('\nSeed written:', SEED)
  console.log('  size:', (size / 1024 / 1024).toFixed(1), 'MB')
  console.log('  machine-specific credentials and paths cleared')
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
