import type Database from 'better-sqlite3'

/**
 * The schema is applied with CREATE TABLE IF NOT EXISTS, which does nothing to
 * a table that already exists. Columns added after a release therefore need an
 * explicit ALTER, or an installed database keeps the old shape and every query
 * touching the new column fails.
 *
 * Each entry is additive and idempotent: adding a nullable column (or one with
 * a default) never rewrites existing rows, so this is safe to run on every
 * start against a database holding years of invoices.
 */
interface ColumnAddition {
  table: string
  column: string
  definition: string
}

const COLUMN_ADDITIONS: ColumnAddition[] = [
  { table: 'company_settings', column: 'logo_image', definition: 'BLOB' },
  { table: 'company_settings', column: 'signature_image', definition: 'BLOB' },
  { table: 'company_settings', column: 'upi_qr_image', definition: 'BLOB' },
  { table: 'company_settings', column: 'upi_id', definition: 'TEXT' },
  {
    table: 'company_settings',
    column: 'show_upi_on_invoice',
    definition: 'INTEGER NOT NULL DEFAULT 1'
  },
  { table: 'company_settings', column: 'backup_folder', definition: 'TEXT' },
  { table: 'company_settings', column: 'auto_backup', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { table: 'company_settings', column: 'last_backup_at', definition: 'TEXT' },
  { table: 'company_settings', column: 'excel_folder', definition: 'TEXT' },
  {
    table: 'company_settings',
    column: 'excel_auto_import',
    definition: 'INTEGER NOT NULL DEFAULT 1'
  },
  { table: 'company_settings', column: 'last_excel_import_at', definition: 'TEXT' },
  { table: 'invoices', column: 'discount_amount', definition: 'REAL NOT NULL DEFAULT 0' },
  { table: 'invoices', column: 'taxable_value', definition: 'REAL NOT NULL DEFAULT 0' },
  { table: 'quotations', column: 'discount_amount', definition: 'REAL NOT NULL DEFAULT 0' },
  { table: 'quotations', column: 'taxable_value', definition: 'REAL NOT NULL DEFAULT 0' }
]

function tableExists(db: Database.Database, table: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table)
  return !!row
}

function columnNames(db: Database.Database, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  return new Set(rows.map((row) => row.name))
}

export function runMigrations(db: Database.Database): void {
  for (const addition of COLUMN_ADDITIONS) {
    if (!tableExists(db, addition.table)) continue
    if (columnNames(db, addition.table).has(addition.column)) continue
    db.exec(`ALTER TABLE ${addition.table} ADD COLUMN ${addition.column} ${addition.definition}`)
  }

  // taxable_value was introduced after the first import; backfill any row that
  // predates it so GST reports do not read zero.
  if (tableExists(db, 'invoices')) {
    db.exec(
      `UPDATE invoices
         SET taxable_value = subtotal - discount_amount + freight_charges
       WHERE taxable_value = 0 AND subtotal <> 0`
    )
  }
}
