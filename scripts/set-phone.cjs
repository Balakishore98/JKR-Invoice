/**
 * One-off: updates the company phone number in both the installed and the
 * development database. Anything printed on invoices is editable in
 * Settings, but this saves doing it by hand in two places.
 *
 *   npm run db:set-phone -- "9092354314 / 9094056287"
 */
const Database = require('better-sqlite3')
const fs = require('fs')
const path = require('path')

const phone = process.argv[2]
if (!phone) {
  console.error('usage: npm run db:set-phone -- "<phone>"')
  process.exit(1)
}

const targets = [
  path.join(process.env.APPDATA ?? '', 'jkr-billing-software', 'jkr-billing.sqlite3'),
  path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
]

for (const target of targets) {
  if (!fs.existsSync(target)) {
    console.log('skipped (not found):', target)
    continue
  }
  const db = new Database(target)
  const before = db.prepare('SELECT phone FROM company_settings WHERE id = 1').get()
  db.prepare("UPDATE company_settings SET phone = ?, updated_at = datetime('now') WHERE id = 1").run(
    phone
  )
  const after = db.prepare('SELECT phone FROM company_settings WHERE id = 1').get()
  db.close()
  console.log(`${target}\n   ${before?.phone ?? '(none)'}  ->  ${after.phone}`)
}
