import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { SCHEMA_SQL } from './schema'
import { runMigrations } from './migrations'

function isPackagedElectron(): boolean {
  try {
    // Requiring 'electron' from plain Node (e.g. the tsx migration script)
    // returns a path string, not the app API - only a real Electron main
    // process gets the object with `.app`.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron')
    return typeof electron !== 'string' && !!electron.app?.isPackaged
  } catch {
    return false
  }
}

/**
 * A database shipped inside the installer. On a machine that has never run the
 * app, it is copied into place so a fresh install opens with the company's
 * existing records rather than an empty ledger.
 *
 * Only the packaged app seeds, plus an explicit opt-in for the verification
 * script. Seeding whenever a `resources/seed.sqlite3` happened to be lying
 * around also filled the smoke test's throwaway database with 2,097 real
 * invoices, so its "fresh install" assertions failed — and any script that
 * points JKR_DB_PATH at a new file would have been silently pre-populated.
 */
function seedDatabasePath(): string | null {
  if (process.env.JKR_SEED_PATH) return process.env.JKR_SEED_PATH
  return isPackagedElectron() ? path.join(process.resourcesPath, 'seed.sqlite3') : null
}

export function resolveDbPath(): string {
  if (process.env.JKR_DB_PATH) return process.env.JKR_DB_PATH
  if (isPackagedElectron()) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { app } = require('electron')
    return path.join(app.getPath('userData'), 'jkr-billing.sqlite3')
  }
  // Dev mode and standalone scripts (tsx) both run with cwd = app/ project root.
  return path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
}

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (db) return db

  const dbPath = resolveDbPath()
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })

  // First run on this machine: lay down the bundled records. Guarded on the
  // file being absent, so it can never overwrite data already in use.
  if (!fs.existsSync(dbPath)) {
    const seed = seedDatabasePath()
    if (seed && fs.existsSync(seed)) {
      try {
        fs.copyFileSync(seed, dbPath)
      } catch {
        // A failed seed just means starting empty, which is recoverable via
        // Settings -> Restore. Failing to launch would not be.
      }
    }
  }

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA_SQL)
  // Bring an already-installed database up to the current shape before any
  // query runs against it.
  runMigrations(db)
  ensureDefaultCompanySettings(db)

  return db
}

function ensureDefaultCompanySettings(database: Database.Database): void {
  const row = database.prepare('SELECT id FROM company_settings WHERE id = 1').get()
  if (row) return

  database
    .prepare(
      `INSERT INTO company_settings (
        id, name, address_line1, address_line2, city, state, state_code, pincode,
        gstin, pan, email, phone, bank_name, bank_account_no, bank_ifsc, bank_branch,
        default_gst_rate, next_invoice_no, next_quotation_no, invoice_prefix, quotation_prefix
      ) VALUES (
        1, @name, @addressLine1, @addressLine2, @city, @state, @stateCode, @pincode,
        @gstin, @pan, @email, @phone, @bankName, @bankAccountNo, @bankIfsc, @bankBranch,
        @defaultGstRate, @nextInvoiceNo, @nextQuotationNo, @invoicePrefix, @quotationPrefix
      )`
    )
    .run({
      name: 'J.K.R. Engineering',
      addressLine1: 'No. 10, Second Street, Thillai Nagar',
      addressLine2: 'Korattur',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pincode: '600080',
      gstin: '33AGCPC0919L1ZR',
      pan: 'AGCPC0919L',
      email: 'jkrchidambaram@gmail.com',
      phone: '9092354314 / 9094056287',
      bankName: 'Canara Bank, Chennai SME Ambattur Branch',
      bankAccountNo: '2412201050702',
      bankIfsc: 'CNRB0002412',
      bankBranch: null,
      defaultGstRate: 18,
      nextInvoiceNo: 6194,
      nextQuotationNo: 1,
      invoicePrefix: '',
      quotationPrefix: 'QT-'
    })
}

export function closeDb(): void {
  db?.close()
  db = null
}
