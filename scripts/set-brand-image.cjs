/**
 * Loads a logo / signature / UPI QR into the database from the command line.
 * The same thing Settings does, for when a file is already on disk.
 *
 *   npm run db:set-image -- upiQr "data/upi-qr.png"
 *   npm run db:set-image -- signature "C:/path/to/signature.png"
 *   npm run db:set-image -- logo "resources/logo.png"
 */
const Database = require('better-sqlite3')
const fs = require('fs')
const path = require('path')

const COLUMN = { logo: 'logo_image', signature: 'signature_image', upiQr: 'upi_qr_image' }

const kind = process.argv[2]
const file = process.argv[3]

if (!COLUMN[kind] || !file) {
  console.error('usage: npm run db:set-image -- <logo|signature|upiQr> "<image path>"')
  process.exit(1)
}
if (!fs.existsSync(file)) {
  console.error(`Image not found: ${file}`)
  process.exit(1)
}

const installed = path.join(process.env.APPDATA, 'jkr-billing-software', 'jkr-billing.sqlite3')
const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
const target = fs.existsSync(installed) ? installed : dev

const db = new Database(target)
const image = fs.readFileSync(file)
db.prepare(
  `UPDATE company_settings SET ${COLUMN[kind]} = ?, updated_at = datetime('now') WHERE id = 1`
).run(image)

const row = db
  .prepare(
    `SELECT LENGTH(logo_image) logo, LENGTH(signature_image) sig,
            LENGTH(upi_qr_image) qr, upi_id, show_upi_on_invoice
     FROM company_settings WHERE id = 1`
  )
  .get()
db.close()

console.log(`Stored ${kind} (${image.length} bytes) in ${target}`)
console.log('now set —', JSON.stringify(row))
