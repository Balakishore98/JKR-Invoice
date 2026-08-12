/**
 * Scans the Excel archive and imports only invoices whose number is not
 * already in the database.
 *
 *   npm run import:missing -- --dry-run
 *   npm run import:missing
 *
 * Existing rows are never touched, so this is safe to re-run. It exists
 * because a parser fix can recover invoices an earlier run dropped — #6173 was
 * lost when a loose "P.O." test matched the "PO" inside a customer's address
 * ("OPP. TRAFFIC POLICE STATION") and skipped the row holding the date.
 */
import fs from 'node:fs'
import path from 'node:path'
import { readWorkbook } from './legacy/readSheet'
import { parseInvoiceSheet } from './legacy/parseInvoiceSheet'
import { calculateTax, round2 } from '../src/shared/taxCalc'
import { amountToWords } from '../src/main/services/numberToWords'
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
const COMPANY_STATE_CODE = '33'
const GST_RATE = 18

function listExcelFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.toLowerCase().endsWith('.xlsx') && !entry.name.startsWith('~$')) {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found.sort()
}

function stateCodeFromGstin(gstin: string | null): string | null {
  if (!gstin || gstin.length < 2) return null
  const prefix = gstin.slice(0, 2)
  return /^\d{2}$/.test(prefix) ? prefix : null
}

function customerKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[.,'"()]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\b(PVT|PRIVATE)\b/g, 'PVT')
    .replace(/\b(LTD|LIMITED)\b/g, 'LTD')
    .trim()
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

  const existing = new Set(
    (db.prepare('SELECT invoice_no n FROM invoices').all() as { n: number }[]).map((r) => r.n)
  )
  console.log(`Database holds ${existing.size} invoices.`)
  console.log(dryRun ? 'Mode: DRY RUN\n' : 'Mode: IMPORTING\n')

  const customerIdByKey = new Map<string, number>()
  for (const row of db.prepare('SELECT id, name FROM customers').all() as {
    id: number
    name: string
  }[]) {
    customerIdByKey.set(customerKey(row.name), row.id)
  }

  const found: {
    invoiceNo: number
    date: string
    customer: string
    net: number
    file: string
    sheet: string
    insert: () => void
  }[] = []

  const insertInvoice = db.prepare(
    `INSERT INTO invoices (
       invoice_no, invoice_date, customer_id, customer_name, customer_address, customer_gstin,
       customer_state, customer_state_code, po_number, dc_number,
       subtotal, discount_amount, taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount,
       igst_rate, igst_amount, freight_charges, round_off, net_total, amount_in_words,
       status, source, notes
     ) VALUES (
       @invoiceNo, @invoiceDate, @customerId, @customerName, @customerAddress, @customerGstin,
       @customerState, @customerStateCode, @poNumber, @dcNumber,
       @subtotal, @discountAmount, @taxableValue, @cgstRate, @cgstAmount, @sgstRate, @sgstAmount,
       @igstRate, @igstAmount, @freightCharges, @roundOff, @netTotal, @amountInWords,
       'paid', 'legacy_import', @notes
     )`
  )
  const insertItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, si_no, description, hsn_code, qty, unit, rate, amount)
     VALUES (@invoiceId, @siNo, @description, @hsnCode, @qty, 'Nos', @rate, @amount)`
  )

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
      if (!parsed || existing.has(parsed.invoiceNo) || seen.has(parsed.invoiceNo)) continue
      if (!parsed.invoiceDate) continue
      // Guard against the fill-series typos in the June 2026 register.
      if (parsed.invoiceNo > 6200) continue

      seen.add(parsed.invoiceNo)

      const items = parsed.items.map((item) => ({
        siNo: item.siNo,
        description: item.description,
        hsnCode: item.hsnCode,
        qty: item.qty,
        unit: 'Nos',
        rate: item.rate,
        amount: item.amount
      }))
      const customerStateCode = stateCodeFromGstin(parsed.customerGstin)
      const computed = calculateTax({
        items,
        freightCharges: parsed.freightCharges,
        discountAmount: parsed.discountAmount,
        gstRate: GST_RATE,
        companyStateCode: COMPANY_STATE_CODE,
        customerStateCode
      })

      const taxable = parsed.subtotalCell ?? computed.taxableValue
      const cgst = parsed.cgstAmount || 0
      const sgst = parsed.sgstAmount || 0
      const igst = parsed.igstAmount || 0
      const net = parsed.netTotal ?? computed.netTotal
      const consistent =
        (cgst > 0 || sgst > 0 || igst > 0) &&
        taxable > 0 &&
        Math.abs(net - (taxable + cgst + sgst + igst)) <= 2

      const totals = consistent
        ? {
            subtotal: computed.subtotal,
            discountAmount: parsed.discountAmount,
            taxableValue: taxable,
            cgstRate: taxable > 0 ? round2((cgst / taxable) * 100) : 0,
            cgstAmount: cgst,
            sgstRate: taxable > 0 ? round2((sgst / taxable) * 100) : 0,
            sgstAmount: sgst,
            igstRate: taxable > 0 ? round2((igst / taxable) * 100) : 0,
            igstAmount: igst,
            freightCharges: parsed.freightCharges,
            roundOff: round2(net - (taxable + cgst + sgst + igst)),
            netTotal: net
          }
        : computed

      const relFile = path.relative(SOURCE_DIR, file)
      found.push({
        invoiceNo: parsed.invoiceNo,
        date: parsed.invoiceDate,
        customer: parsed.customerName,
        net: totals.netTotal,
        file: relFile,
        sheet: sheet.name,
        insert: () => {
          const result = insertInvoice.run({
            invoiceNo: parsed!.invoiceNo,
            invoiceDate: parsed!.invoiceDate,
            customerId: customerIdByKey.get(customerKey(parsed!.customerName)) ?? null,
            customerName: parsed!.customerName,
            customerAddress: parsed!.customerAddress,
            customerGstin: parsed!.customerGstin,
            customerState: customerStateCode === COMPANY_STATE_CODE ? 'Tamil Nadu' : null,
            customerStateCode,
            poNumber: parsed!.poNumber,
            dcNumber: parsed!.dcNumber,
            ...totals,
            amountInWords: amountToWords(totals.netTotal),
            notes: `Imported from ${relFile} :: ${sheet.name}`
          })
          const invoiceId = Number(result.lastInsertRowid)
          for (const item of items) insertItem.run({ invoiceId, ...item })
        }
      })
    }
  }

  found.sort((a, b) => a.invoiceNo - b.invoiceNo)

  if (found.length === 0) {
    console.log('Nothing missing — every invoice in the archive is already in the database.')
  } else {
    console.log(`${found.length} invoice(s) present in the archive but missing from the database:\n`)
    for (const f of found) {
      console.log(
        `  #${f.invoiceNo}  ${f.date}  ${f.customer.slice(0, 34).padEnd(34)} ` +
          `net ${f.net.toLocaleString('en-IN').padStart(10)}   ${f.file} :: ${f.sheet}`
      )
    }

    if (!dryRun) {
      db.transaction(() => {
        for (const f of found) f.insert()
      })()
      console.log(`\nImported ${found.length} invoice(s).`)

      const maxRow = db.prepare('SELECT MAX(invoice_no) m FROM invoices').get() as { m: number }
      const settings = db
        .prepare('SELECT next_invoice_no n FROM company_settings WHERE id = 1')
        .get() as { n: number }
      // Only ever move the counter forward - never back over numbers already used.
      if (maxRow.m + 1 > settings.n) {
        db.prepare('UPDATE company_settings SET next_invoice_no = ? WHERE id = 1').run(maxRow.m + 1)
        console.log(`Invoice counter moved to ${maxRow.m + 1}.`)
      } else {
        console.log(`Invoice counter left at ${settings.n}.`)
      }
    }
  }

  console.log(`\nDatabase now holds ${(db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c} invoices.`)
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
