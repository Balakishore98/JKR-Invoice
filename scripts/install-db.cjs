/**
 * Copies a database into the installed app's data folder.
 *
 *   npm run db:install -- "data/jkr-billing.sqlite3"
 *
 * Used to load the migrated Excel history into the installed application, and
 * to restore a backup. Uses SQLite's VACUUM INTO so the result is a single
 * clean, fully-checkpointed file with no leftover WAL/SHM sidecars that could
 * make the copy inconsistent.
 *
 * CLOSE THE APP FIRST - a running instance holds the database open and will
 * overwrite whatever is copied in.
 *
 * Plain CommonJS (not TypeScript) so it can run directly under Electron's
 * bundled Node, which is the runtime better-sqlite3's native binary is built
 * against.
 */
const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

const source = process.argv[2]
if (!source) {
  console.error('usage: npm run db:install -- "<path to source .sqlite3>"')
  process.exit(1)
}
if (!fs.existsSync(source)) {
  console.error(`Source database not found: ${source}`)
  process.exit(1)
}

const target = path.join(process.env.APPDATA, 'jkr-billing-software', 'jkr-billing.sqlite3')

fs.mkdirSync(path.dirname(target), { recursive: true })
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(target + suffix, { force: true })
}

const db = new Database(source, { readonly: true })
db.prepare('VACUUM INTO ?').run(target)
db.close()

const out = new Database(target, { readonly: true })
const one = (sql) => out.prepare(sql).get()
console.log('invoices      :', one('SELECT COUNT(*) c FROM invoices').c)
console.log('invoice_items :', one('SELECT COUNT(*) c FROM invoice_items').c)
console.log('customers     :', one('SELECT COUNT(*) c FROM customers').c)
console.log('products      :', one('SELECT COUNT(*) c FROM products').c)
console.log('next invoice# :', one('SELECT next_invoice_no n FROM company_settings').n)
console.log(
  'date range    :',
  JSON.stringify(one('SELECT MIN(invoice_date) a, MAX(invoice_date) b FROM invoices'))
)
out.close()

console.log('\ninstalled to:', target)
